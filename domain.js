import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { eventPhase, registrationError, validCapacity, overlaps } from './rules.js'

export function requireRule(condition, message, status = 400) {
  if (!condition) throw Object.assign(new Error(message), { status })
}

export function field(value, label, max = 250, optional = false) {
  const clean = typeof value === 'string' ? value.trim() : ''
  requireRule((optional || clean) && clean.length <= max, `${label} must contain ${optional ? 'at most' : '1 to'} ${max} characters.`)
  return clean
}

function timeRange(input) {
  const start = Date.parse(input.start)
  const end = Date.parse(input.end)
  requireRule(Number.isFinite(start) && Number.isFinite(end) && start < end, 'Enter an end time after the start time.')
  return { start: new Date(start).toISOString(), end: new Date(end).toISOString() }
}

const find = (list, id) => list.find(item => item.id === id)
const eventAdmin = (user, event) => user.role === 'admin' && event.owner === user.id
const classStaff = (user, event, session) => eventAdmin(user, event) || (user.role === 'counselor' && session.counselor === user.id)
const pair = (row, scout, id, key) => row.scout === scout && row[key] === id
const ownsScout = (user, scout) => user.role === 'parent' && scout?.owner === user.id
const hashScoutCode = code => createHash('sha256').update(code).digest('hex')

function scoutAccessCode(state, user, input) {
  const scout = find(state.scouts, input.scout)
  requireRule(scout, 'Scout not found.', 404)
  if (!ownsScout(user, scout)) {
    const event = eventFor(state, input.event)
    adminOnly(user, event)
    requireRule(!scout.owner && state.registrations.some(row => pair(row, scout.id, event.id, 'event')),
      'Only unlinked Scouts on this event roster can receive a parent link code.', 403)
  }
  const code = randomBytes(16).toString('hex')
  scout.access = { hash: hashScoutCode(code), expires: Date.now() + 86400_000 }
  return { message: 'One-time code created.', code }
}

function scoutByCode(state, input) {
  const code = typeof input.code === 'string' ? input.code.trim().toLowerCase() : ''
  requireRule(/^[a-f0-9]{32}$/.test(code), 'Enter the 32-character Scout code.')
  const hash = hashScoutCode(code)
  const scout = state.scouts.find(item => item.access?.hash === hash && item.access.expires > Date.now())
  requireRule(scout, 'This Scout code is invalid, expired, or already used.', 404)
  return scout
}

function eventFor(state, id) {
  const event = find(state.events, id)
  requireRule(event, 'Event not found.', 404)
  return event
}

function capacityCheck(state, session, scout, omit) {
  const existing = state.enrollments.filter(row => row.scout === scout && row.classId !== omit)
    .map(row => find(state.classes, row.classId))
  const error = registrationError(session, existing, state.enrollments.filter(row => row.classId === session.id).length)
  requireRule(!error, error, 409)
}

function adminOnly(user, event) {
  requireRule(eventAdmin(user, event), 'Only this event’s administrator can make that change.', 403)
}

export function dashboard(state, user) {
  const events = state.events.filter(event => event.published || eventAdmin(user, event)
    || state.classes.some(session => session.event === event.id && session.counselor === user.id))
  const classes = state.classes.filter(session => {
    const event = find(events, session.event)
    return event && (classStaff(user, event, session) || (event.published && session.published))
  })
  const registrations = state.registrations.filter(row => {
    const event = find(events, row.event)
    const scout = find(state.scouts, row.scout)
    return event && (eventAdmin(user, event) || ownsScout(user, scout) || classes.some(session =>
      session.event === event.id && classStaff(user, event, session)))
  })
  const enrollments = state.enrollments.filter(row => {
    const session = find(classes, row.classId)
    return session && (ownsScout(user, find(state.scouts, row.scout)) || classStaff(user, find(events, session.event), session))
  })
  const scouts = state.scouts.filter(scout => ownsScout(user, scout) || registrations.some(row => row.scout === scout.id))
  return {
    user: { id: user.id, name: user.name, role: user.role }, revision: state.revision,
    badges: state.badges,
    events: events.map(event => ({ ...event, owner: undefined, manage: eventAdmin(user, event), phase: eventPhase(event) })),
    classes: classes.map(session => ({
      ...session, staff: classStaff(user, find(events, session.event), session),
      plan: classStaff(user, find(events, session.event), session) ? session.plan : undefined,
      count: state.enrollments.filter(row => row.classId === session.id).length
    })),
    scouts: scouts.map(({ id, name, owner }) => ({ id, name, ...(user.role === 'admin' ? { linked: Boolean(owner) } : {}) })), registrations, enrollments,
    counselors: user.role === 'admin' ? state.users.filter(item => item.role === 'counselor').map(({ id, name, username, demo, demoManaged }) => ({ id, name, username, reserved: Boolean(demo && !demoManaged) })) : []
  }
}

export function mutate(state, user, action, input) {
  if (action === 'scout-access-code') return scoutAccessCode(state, user, input)
  if (action === 'scout-link') {
    requireRule(user.role === 'parent', 'A parent or leader account is required.', 403)
    const scout = scoutByCode(state, input)
    requireRule(!scout.owner, 'Use a link code issued by the event administrator.', 403)
    scout.owner = user.id
    delete scout.access
    return `${scout.name} is now linked to your account.`
  }
  if (action === 'event-register-with-code') {
    const event = eventFor(state, input.event)
    adminOnly(user, event)
    const scout = scoutByCode(state, input)
    requireRule(scout.owner, 'Use a registration code issued by the Scout’s parent or leader.', 403)
    const message = mutate(state, user, 'event-register', { event: event.id, scout: scout.id })
    delete scout.access
    return message
  }
  if (action === 'scout') {
    requireRule(user.role === 'parent', 'A parent or leader account is required.', 403)
    state.scouts.push({ id: randomUUID(), owner: user.id, name: field(input.name, 'Scout name') })
    return 'Scout added.'
  }
  if (action === 'badge') {
    requireRule(user.role === 'admin', 'An administrator account is required.', 403)
    const name = field(input.name, 'Badge name')
    const source = field(input.source, 'Official source URL')
    let url
    try { url = new URL(source) } catch {}
    requireRule(url?.protocol === 'https:' && ['www.scouting.org', 'scouting.org'].includes(url.hostname) && !url.username && !url.password,
      'Use an official https://www.scouting.org source.')
    const requirements = field(input.requirements, 'Official requirements', 15000).split('\n').map(line => line.trim()).filter(Boolean)
    requireRule(requirements.length <= 60, 'Enter at most 60 requirements.')
    requireRule(requirements.every(line => line.includes('|') && line.split('|')[0].trim() && line.split('|').slice(1).join('|').trim()),
      'Use one requirement per line in the form Number | Requirement.')
    const parsed = requirements.map(line => {
      const [number, ...description] = line.split('|')
      return { id: randomUUID(), number: number.trim(), text: description.join('|').trim() }
    })
    requireRule(new Set(parsed.map(item => item.number)).size === parsed.length, 'Requirement numbers must be unique.')
    state.badges.push({ id: randomUUID(), name, source, requirements: parsed, importedAt: new Date().toISOString() })
    return 'Badge added to the catalog.'
  }
  if (action === 'event') {
    requireRule(user.role === 'admin', 'An administrator account is required.', 403)
    const existing = input.id ? eventFor(state, input.id) : null
    if (existing) adminOnly(user, existing)
    const event = {
      id: existing?.id ?? randomUUID(), owner: user.id, name: field(input.name, 'Event name'),
      location: field(input.location, 'Location'), description: field(input.description, 'Description', 2500, true),
      published: input.published === true, ...timeRange(input)
    }
    requireRule(state.classes.filter(session => session.event === event.id).every(session => session.start >= event.start && session.end <= event.end),
      'The event dates must contain all its scheduled classes.')
    requireRule(event.published || !state.registrations.some(row => row.event === event.id),
      'An event with registrations must stay published.')
    if (existing) Object.assign(existing, event)
    else state.events.push(event)
    return 'Event saved.'
  }
  const session = input.classId ? find(state.classes, input.classId) : null
  if (input.classId) requireRule(session, 'Class not found.', 404)
  const event = eventFor(state, session?.event ?? input.event)
  if (action === 'class') {
    adminOnly(user, event)
    const badge = find(state.badges, input.badge)
    requireRule(badge, 'Choose a badge from the catalog.')
    requireRule(!session || session.badge === badge.id, 'Create a new class to use a different badge.')
    const counselor = input.counselor || null
    requireRule(!counselor || find(state.users, counselor)?.role === 'counselor', 'Choose a valid counselor.')
    const published = input.published === true
    const cap = input.cap === null ? null : input.cap
    requireRule((cap === null && !published) || validCapacity(cap), 'Enter a participant cap of at least 10 before publishing.')
    const dates = timeRange(input)
    requireRule(dates.start >= event.start && dates.end <= event.end, 'Class times must fall within the event schedule.')
    const enrollments = state.enrollments.filter(row => row.classId === session?.id)
    requireRule(!enrollments.length || (published && cap >= enrollments.length), 'Keep registered classes published with capacity for all enrolled Scouts.')
    for (const row of enrollments) {
      const otherClasses = state.enrollments.filter(other => other.scout === row.scout && other.classId !== session.id)
      requireRule(!otherClasses.some(other => overlaps(dates, find(state.classes, other.classId))), 'This schedule would create a conflict for an enrolled Scout.')
    }
    const requirements = input.requirements
    requireRule(Array.isArray(requirements) && requirements.every(id => badge.requirements.some(item => item.id === id)), 'Choose valid badge requirements.')
    requireRule(!published || requirements.length, 'Choose at least one requirement to publish a class.')
    const record = { badge: badge.id, event: event.id, counselor, published, cap, ...dates, requirements: [...new Set(requirements)] }
    if (session) Object.assign(session, record)
    else state.classes.push({ id: randomUUID(), plan: '', ...record })
    return published ? 'Class published.' : 'Class draft saved.'
  }
  if (action === 'plan') {
    requireRule(session && classStaff(user, event, session), 'Only assigned class staff can edit the lesson plan.', 403)
    session.plan = field(input.plan, 'Lesson plan', 8000, true)
    return 'Lesson plan saved.'
  }
  if (action === 'class-records') {
    requireRule(session && classStaff(user, event, session), 'Only assigned class staff can record progress.', 403)
    if (input.kind === 'attendance' || input.presentOnly === true) {
      const date = field(input.date, 'Attendance date')
      requireRule(/^\d{4}-\d{2}-\d{2}$/.test(date) && date >= session.start.slice(0, 10) && date <= session.end.slice(0, 10),
        'Choose a UTC date within the class schedule.')
    }
    const roster = state.enrollments.filter(row => row.classId === session.id)
    let rows
    if (input.kind === 'requirement' && input.presentOnly === true) rows = roster.filter(row => row.attendance[input.date] === true)
    else if (input.kind === 'attendance' && input.all === true) rows = roster
    else {
      requireRule(Array.isArray(input.scouts), 'Select at least one Scout.')
      rows = input.scouts.map(id => roster.find(row => row.scout === id))
    }
    requireRule(rows.length && rows.every(Boolean), 'Select one or more enrolled Scouts for this record.')
    requireRule(typeof input.value === 'boolean', 'Choose a valid status.')
    if (input.kind === 'attendance') {
      for (const row of rows) row.attendance[input.date] = input.value
    }
    if (input.kind === 'requirement' || (input.kind === 'attendance' && input.value && input.requirement)) {
      requireRule(session.requirements.includes(input.requirement), 'Choose a requirement offered in this class.')
      for (const row of rows) {
        if (input.value) row.progress[input.requirement] = new Date().toISOString()
        else delete row.progress[input.requirement]
      }
    }
    if (input.kind === 'comment') {
      const comment = field(input.comment, 'Comment', 1500, true)
      for (const row of rows) row.comment = comment
    }
    requireRule(['attendance', 'requirement', 'comment'].includes(input.kind), 'Choose a valid class record.')
    return 'Class records updated.'
  }
  if (action === 'event-new-participant') {
    adminOnly(user, event)
    const scout = { id: randomUUID(), owner: null, name: field(input.name, 'Scout name') }
    state.scouts.push(scout)
    state.registrations.push({ event: event.id, scout: scout.id, present: false })
    return `${scout.name} is registered for ${event.name}.`
  }
  const scout = find(state.scouts, input.scout)
  requireRule(scout, 'Scout not found.', 404)
  const parent = ownsScout(user, scout)
  const admin = eventAdmin(user, event)
  const staff = session && classStaff(user, event, session)
  const phase = eventPhase(event)
  const eventEntry = state.registrations.find(row => pair(row, scout.id, event.id, 'event'))
  if (['event-register', 'event-remove', 'event-attendance'].includes(action)) {
    requireRule(admin || (parent && action !== 'event-attendance'), 'You do not have access to this registration.', 403)
    if (!admin) {
      requireRule(event.published, 'This event is not open for registration.', 403)
      requireRule(phase === 'upcoming', 'Contact the event administrator for registration changes after the event starts.', 409)
    }
    if (action === 'event-register') {
      requireRule(!eventEntry, 'This Scout is already registered for the event.', 409)
      state.registrations.push({ event: event.id, scout: scout.id, present: false })
      return `${scout.name} is registered for ${event.name}.`
    }
    requireRule(eventEntry, 'This Scout is not registered for the event.', 404)
    if (action === 'event-attendance') {
      eventEntry.present = input.present === true
      return 'Event attendance updated.'
    }
    state.registrations = state.registrations.filter(row => row !== eventEntry)
    state.enrollments = state.enrollments.filter(row => row.scout !== scout.id || find(state.classes, row.classId).event !== event.id)
    return 'Event registration cancelled.'
  }
  requireRule(session, 'Choose a class.')
  requireRule(staff || parent, 'You do not have access to this class registration.', 403)
  if (!staff) {
    requireRule(event.published && session.published, 'This class is not available for registration.', 403)
    requireRule(phase === 'upcoming', 'Contact the event administrator to change classes after the event starts.', 409)
  }
  requireRule(eventEntry, 'Register this Scout for the event first.', 409)
  const enrollment = state.enrollments.find(row => pair(row, scout.id, session.id, 'classId'))
  if (action === 'class-remove') {
    requireRule(enrollment, 'This Scout is not enrolled in the class.', 404)
    state.enrollments = state.enrollments.filter(row => row !== enrollment)
    return 'Class enrollment cancelled.'
  }
  requireRule(['class-register', 'class-switch'].includes(action), 'Action not found.', 404)
  let previous
  if (action === 'class-switch') {
    const prior = find(state.classes, input.from)
    requireRule(prior && prior.event === event.id && prior.id !== session.id, 'Choose a different class from the same event.')
    requireRule(parent || admin || classStaff(user, event, prior), 'You cannot change enrollment in the original class.', 403)
    previous = state.enrollments.find(row => pair(row, scout.id, prior.id, 'classId'))
    requireRule(previous, 'The Scout is not enrolled in the original class.', 404)
  }
  capacityCheck(state, session, scout.id, previous?.classId)
  if (previous) state.enrollments = state.enrollments.filter(row => row !== previous)
  state.enrollments.push({ classId: session.id, scout: scout.id, attendance: {}, progress: {}, comment: '' })
  return `${scout.name} is enrolled in ${find(state.badges, session.badge).name}.`
}
