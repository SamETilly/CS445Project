const app = document.querySelector('#app')
const dialog = document.querySelector('#dialog')
const notifications = document.querySelector('#notifications')
const roles = { parent: 'Parent / leader', counselor: 'Counselor', admin: 'Administrator' }
const icons = {
  mountain: '<path d="m2 19 7-12 4 6 2-3 7 9H2Z"/><path d="m6.5 11.5 2.5 2 2-2"/>',
  home: '<path d="m3 10 9-7 9 7v10H3z"/><path d="M9 20v-6h6v6"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v2m19 0v-2a4 4 0 0 0-3-4"/><circle cx="9.5" cy="7" r="4"/><path d="M17 3a4 4 0 0 1 0 8"/>',
  badge: '<circle cx="12" cy="9" r="6"/><path d="m8 14-2 7 6-3 6 3-2-7m-7-5 2 2 4-4"/>',
  book: '<path d="M12 6a6 6 0 0 0-6-3H3v16h4a5 5 0 0 1 5 2 5 5 0 0 1 5-2h4V3h-3a6 6 0 0 0-6 3v15"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9 9a3 3 0 1 1 4 3c-1 .5-1 1-1 2m0 3h.01"/>',
  pin: '<path d="M20 10c0 6-8 11-8 11S4 16 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.5"/>',
  arrow: '<path d="M4 12h15m-6-6 6 6-6 6"/>',
  chevron: '<path d="m9 18 6-6-6-6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  exit: '<path d="M10 4H4v16h6m4-4 4-4-4-4m-6 4h10"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'
}
const icon = (key, size = 19) => `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">${icons[key]}</svg>`
const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char])
const date = value => new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(value))
const time = value => new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(new Date(value))
const span = item => `${date(item.start)}${date(item.end) === date(item.start) ? '' : ' – ' + date(item.end)}`
const local = value => {
  if (!value) return ''
  const when = new Date(value)
  return new Date(when.getTime() - when.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
}
const initials = name => name.split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase()
const byId = (list, id) => list.find(item => item.id === id)
const sorted = list => [...list].sort((a, b) => a.start.localeCompare(b.start))
let model
let demo = false
let page = 'overview'
let currentId
let scoutFilter = ''
let eventFilter = 'upcoming'
let eventSearch = ''
let authMode = 'login'
let attendanceDate = ''
let pending = false
let refreshing = false
let noticeTimer
let formHandler
let classAutosaveTimer

function notify(message, error = false) {
  clearTimeout(noticeTimer)
  const container = dialog.open ? dialog : document.body
  if (dialog.open) container.prepend(notifications)
  else container.append(notifications)
  notifications.innerHTML = `<div role="${error ? 'alert' : 'status'}" class="banner ${error ? 'error' : ''}"><span>${esc(message)}</span><button type="button" data-do="dismiss" aria-label="Dismiss message">×</button></div>`
  if (!error) noticeTimer = setTimeout(() => { notifications.innerHTML = '' }, 5500)
}

async function api(path, input) {
  const response = await fetch('/api/' + path, input === undefined ? {} : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input)
  })
  const data = await response.json()
  if (!response.ok) throw Object.assign(new Error(data.error), { status: response.status })
  return data
}

async function change(action, input, after) {
  if (pending) return false
  pending = true
  try {
    const result = await api('action', { action, ...input })
    model = result.dashboard
    if (after) after(result)
    render()
    notify(result.message)
    return true
  } catch (error) {
    notify(error.message, true)
    return false
  } finally { pending = false }
}

const button = (label, action, id = '', style = 'secondary', symbol = '') =>
  `<button type="button" class="button ${style}" data-do="${action}" data-id="${esc(id)}">${symbol ? icon(symbol, 17) : ''}${esc(label)}</button>`
const empty = (title, text, action = '') => `<div class="empty"><div class="tile-icon">${icon('book')}</div><h3>${title}</h3><p>${text}</p>${action}</div>`
const pill = (text, style = '') => `<span class="pill ${style}">${esc(text)}</span>`
const roleNav = () => {
  const common = [['overview', 'Overview', 'home'], ['events', 'Events', 'calendar']]
  if (model.user.role === 'parent') return [...common, ['scouts', 'My Scouts', 'users'], ['progress', 'Advancement', 'badge']]
  if (model.user.role === 'counselor') return [...common, ['classes', 'My Classes', 'book']]
  return [...common, ['classes', 'Classes', 'book'], ['catalog', 'Badge Catalog', 'badge'], ['counselors', 'Counselors', 'users']]
}

function header(title, subtitle, actions = '') {
  return `<div class="page-heading"><div><h1>${title}</h1><p>${subtitle}</p></div>${actions}</div>`
}

function auth() {
  const signup = authMode === 'signup'
  return `<main id="content" class="auth"><section class="auth-picture"><a class="brand" href="/">${icon('mountain', 29)} Trailhead</a><div><h1>Good things<br>start outdoors.</h1><p>Manage Scouting events, merit badge classes, and advancement in one place.</p></div></section>
    <section class="auth-content"><div><div class="auth-brand">${icon('mountain', 25)} Trailhead</div><h2>${signup ? 'Create an account' : 'Welcome to Trailhead'}</h2>
    <p>${signup ? 'Counselor accounts are created by an administrator under Counselors.' : 'Sign in to manage your Scouting activities.'}</p>
    <form id="auth-form">
    ${signup ? '<label>Full name<input name="name" autocomplete="name" required maxlength="250"></label>' : ''}
    ${signup ? '<label>Email address<input name="email" type="email" autocomplete="email" required></label>' :
      '<label>Email or username<input name="login" autocomplete="username" required></label>'}
    <label>Password<input name="password" type="password" autocomplete="${signup ? 'new-password' : 'current-password'}" ${signup ? 'minlength="12"' : ''} required></label>
    ${signup ? '<label>Account type<select name="role" id="signup-role"><option value="parent">Parent / adult leader</option><option value="admin">Administrator</option></select></label><label id="invite-label" hidden>Administrator invitation code<input name="code" type="password" disabled></label>' : ''}
    <button class="button primary" type="submit">${signup ? '<span id="signup-label">Create parent / leader account</span>' : 'Sign in'} ${icon('arrow', 16)}</button>
    </form>
    <p>${signup ? 'Already registered?' : 'New to Trailhead?'} <button class="text-button" data-do="auth-toggle">${signup ? 'Sign in' : 'Create an account'}</button></p>
    ${demo ? `<div class="demo-links"><strong>Try the demo</strong><div>${Object.entries(roles).map(([role, name]) => button(name, 'demo', role)).join('')}</div></div>` : ''}
    <button class="text-button" data-do="help">Help &amp; support</button></div></section></main>`
}

function eventCard(event) {
  const when = new Date(event.start)
  return `<button class="event-row" type="button" data-do="event-detail" data-id="${esc(event.id)}">
    <span class="date-box"><small>${when.toLocaleDateString(undefined, { month: 'short' })}</small><strong>${when.getDate()}</strong></span>
    <span class="event-row-name"><strong>${esc(event.name)}</strong><span>${icon('pin', 14)} ${esc(event.location)}</span></span>
    <span class="event-date">${span(event)}</span>
    ${pill(!event.published ? 'Draft' : { upcoming: 'Upcoming', active: 'In progress', ended: 'Ended' }[event.phase], event.published && event.phase !== 'ended' ? 'green' : '')}
    ${icon('chevron', 17)}
  </button>`
}

function overview() {
  const { user, events, scouts, enrollments, registrations, classes } = model
  const upcoming = sorted(events.filter(event => event.phase === 'upcoming' && event.published))
  const featured = upcoming[0]
  const parent = user.role === 'parent'
  const scopedClasses = parent ? enrollments.length : classes.filter(session => session.staff).length
  const stats = [
    ['calendar', 'Upcoming events', upcoming.length, 'events', 'green'],
    [parent ? 'users' : 'book', parent ? 'My Scouts' : user.role === 'admin' ? 'Managed events' : 'Assigned classes',
      parent ? scouts.length : user.role === 'admin' ? events.filter(event => event.manage).length : scopedClasses,
      parent ? 'scouts' : user.role === 'admin' ? 'events' : 'classes', 'amber'],
    [parent ? 'badge' : 'users', parent ? 'Class enrollments' : 'Event registrations',
      parent ? scopedClasses : registrations.length, parent ? 'progress' : 'events', 'blue']
  ]
  return header(`Welcome back, ${esc(user.name.split(/\s+/)[0])}.`, 'Here’s what’s happening with your Scouting activities.') +
    (featured ? `<section class="hero"><div><div class="hero-label"><i></i> NEXT UP</div><h2>${esc(featured.name)}</h2>
      <div class="hero-meta"><span>${icon('calendar', 16)} ${span(featured)}</span><span>${icon('pin', 16)} ${esc(featured.location)}</span></div>
      ${button('View event', 'event-detail', featured.id, 'light', 'arrow')}</div></section>` : '') +
    `<section class="stats" aria-label="Activity summary">${stats.map(([symbol, label, count, target, tone]) => `<button class="stat" data-do="nav" data-id="${target}"><span class="tile-icon ${tone}">${icon(symbol, 21)}</span><span><strong>${count}</strong><span>${label}</span></span>${icon('chevron', 17)}</button>`).join('')}</section>
    <section class="home-events"><div class="section-heading"><div><h2>Upcoming events</h2><p>Find your next Scouting activity.</p></div>${button('All events', 'nav', 'events', 'secondary', 'arrow')}</div>
    <div class="list">${upcoming.length ? upcoming.slice(0, 4).map(eventCard).join('') : empty('No upcoming events', user.role === 'admin' ? 'Publish an event to make it available for registration.' : 'Published events will appear here.')}</div></section>`
}

function eventResults() {
  const search = eventSearch.trim().toLowerCase()
  const items = sorted(model.events.filter(item =>
    (eventFilter === 'all' || item.phase === eventFilter) &&
    (item.name.toLowerCase().includes(search) || item.location.toLowerCase().includes(search))))
  return items.length ? items.map(eventCard).join('') :
    empty('No matching events', 'Try another search or choose another filter.')
}

function eventsPage() {
  const choices = [['upcoming', 'Upcoming'], ['active', 'In progress'], ['ended', 'Past'], ['all', 'All events']]
  return header('Events', 'Find activities and see what’s on the schedule.', model.user.role === 'admin' ? button('New event', 'edit-event', '', 'primary', 'plus') : '') +
    `<div class="event-tools"><div class="segments" aria-label="Filter events">${choices.map(([id, label]) => `<button type="button" aria-pressed="${id === eventFilter}" data-do="filter-events" data-id="${id}">${label}</button>`).join('')}</div>
    <label class="search">Search events<input id="event-search" type="search" value="${esc(eventSearch)}" placeholder="Name or location"></label></div>
    <div class="list" id="event-results">${eventResults()}</div>`
}

const badgeFor = session => byId(model.badges, session.badge)
const requirementsFor = session => badgeFor(session).requirements.filter(item => session.requirements.includes(item.id))
const scoutName = id => byId(model.scouts, id)?.name ?? 'Scout'
const selectedScout = () => byId(model.scouts, scoutFilter) ?? model.scouts[0]
const scoutSelect = () => model.scouts.length > 1 ? `<label class="inline-field">Scout<select id="scout-filter">${model.scouts.map(scout => `<option value="${esc(scout.id)}" ${scout.id === selectedScout()?.id ? 'selected' : ''}>${esc(scout.name)}</option>`).join('')}</select></label>` : ''
const back = (label, action, id = '') => `<div class="back">${button('‹ ' + label, action, id, 'plain')}</div>`

function classCard(session, event) {
  const badge = badgeFor(session)
  const scout = selectedScout()
  const signed = model.enrollments.some(row => row.scout === scout?.id && row.classId === session.id)
  return `<article class="class-card"><div class="class-heading"><div class="tile-icon amber">${icon('badge')}</div>${pill(!session.published ? 'Draft' : signed && model.user.role === 'parent' ? 'Enrolled' : session.count >= session.cap ? 'Full' : 'Open', session.published ? 'green' : '')}</div>
    <h3>${esc(badge.name)}</h3><p>${esc(event.name)}</p>
    <p class="detail-line">${icon('clock', 16)} ${date(session.start)} · ${time(session.start)} – ${time(session.end)}</p>
    <p class="detail-line">${icon('users', 16)} ${session.count} / ${session.cap ?? '—'} enrolled</p>
    ${button(session.staff ? 'Manage class' : 'View class', 'class-detail', session.id, 'secondary', 'arrow')}
  </article>`
}

function eventDetail() {
  const event = byId(model.events, currentId)
  if (!event) return eventsPage()
  const scout = selectedScout()
  const parent = model.user.role === 'parent'
  const rows = model.registrations.filter(row => row.event === event.id)
  const registration = rows.find(row => row.scout === scout?.id)
  const classes = sorted(model.classes.filter(session => session.event === event.id))
  return back('Events', 'nav', 'events') + header(esc(event.name), esc(event.location), event.manage ? button('Edit event', 'edit-event', event.id, 'secondary') : '') +
    `<section class="panel event-summary"><div class="section-heading"><div><div class="detail-line">${icon('calendar')} ${span(event)}</div><p>${esc(event.description)}</p></div>
    ${pill(event.published ? event.phase === 'upcoming' ? 'Upcoming' : event.phase === 'active' ? 'In progress' : 'Ended' : 'Draft', event.published ? 'green' : '')}</div>
    ${parent ? `<div class="action-bar">${scoutSelect()}${scout ? `<strong>${esc(scout.name)}</strong>
    ${registration ? pill('Registered', 'green') : ''}
    ${event.phase === 'upcoming' ? button(registration ? 'Cancel event registration' : 'Register Scout', registration ? 'event-remove' : 'event-register', event.id, registration ? 'secondary' : 'primary') : '<span>Contact the event administrator for registration changes.</span>'}` : button('Add a Scout', 'add-scout', '', 'primary', 'plus')}</div>` : ''}
    </section>
    <section><div class="section-heading"><div><h2>Class schedule</h2><p>Times are shown in your device’s time zone.</p></div>${event.manage ? button('Add class', 'new-class', event.id, 'primary', 'plus') : ''}</div>
    ${classes.length ? `<div class="cards">${classes.map(session => classCard(session, event)).join('')}</div>` : empty('No classes scheduled', 'Classes will appear here when available.')}</section>
    ${event.manage ? `<section><div class="section-heading"><div><h2>Event roster</h2><p>Manage event registrations and attendance.</p></div><div class="row-actions">${button('Register with code', 'event-participant-code', event.id)}${button('Add participant', 'event-participant', event.id, 'secondary', 'plus')}</div></div>
    ${rows.length ? `<div class="list">${rows.map(row => `<div class="roster-row"><strong>${esc(scoutName(row.scout))}</strong><label><input type="checkbox" data-record="event-attendance" data-id="${esc(row.scout)}" ${row.present ? 'checked' : ''}> Present</label><div class="row-actions">${byId(model.scouts, row.scout)?.linked ? '' : button('Parent link code', 'parent-link-code', row.scout, 'secondary')}${button('Remove', 'remove-event-scout', row.scout, 'plain')}</div></div>`).join('')}</div>` : empty('No participants yet', 'Registered Scouts will appear here.')}</section>` : ''}`
}

function classesPage() {
  const sessions = sorted(model.classes.filter(session => session.staff))
  return header(model.user.role === 'admin' ? 'Classes' : 'My Classes', 'Manage assigned schedules, rosters, and lesson plans.') +
    (sessions.length ? `<div class="cards">${sessions.map(session => classCard(session, byId(model.events, session.event))).join('')}</div>` : empty('No classes assigned', 'Classes appear here when scheduled and assigned.'))
}

function classDetail() {
  const session = byId(model.classes, currentId)
  if (!session) return classesPage()
  const event = byId(model.events, session.event)
  const badge = badgeFor(session)
  const requirements = requirementsFor(session)
  const scout = selectedScout()
  const enrolled = model.enrollments.filter(row => row.classId === session.id)
  const own = enrolled.find(row => row.scout === scout?.id)
  const registered = model.registrations.some(row => row.scout === scout?.id && row.event === event.id)
  const switchOptions = model.classes.filter(item => item.id !== session.id && item.event === event.id && item.published && model.enrollments.some(row => row.classId === item.id && row.scout === scout?.id))
  return back(event.name, 'event-detail', event.id) +
    header(esc(badge.name), esc(event.name), event.manage ? button('Edit class', 'edit-class', session.id) : '') +
    `<section class="panel"><div class="section-heading"><div><h2>Class details</h2><p>${date(session.start)} · ${time(session.start)} – ${time(session.end)}</p></div>${pill(`${session.count} / ${session.cap ?? '—'} enrolled`, 'green')}</div>
    ${model.user.role === 'parent' ? `<div class="action-bar">${scoutSelect()}${scout ? `<strong>${esc(scout.name)}</strong>` : ''}${own ? pill('Enrolled', 'green') : ''}
    ${event.phase === 'upcoming' ? (registered ? (own ? button('Cancel enrollment', 'class-remove', session.id) : button('Enroll in class', 'class-register', session.id, 'primary') + (switchOptions.length ? button('Switch into this class', 'switch-class', session.id) : '')) : '<span>Register your Scout for the event first.</span>') : '<span>Contact the event administrator for enrollment changes.</span>'}</div>` : ''}
    </section>
    <section><div class="section-heading"><div><h2>Badge requirements</h2><p>${badge.demo ? 'Illustrative demo requirements.' : 'Requirements selected from the badge catalog.'}</p></div><a href="${esc(badge.source)}" target="_blank" rel="noopener noreferrer">Official requirements ↗</a></div>
    <div class="list">${requirements.map(item => `<div class="requirement"><span>${esc(item.number)}</span><p>${esc(item.text)}</p>${own?.progress[item.id] ? pill('Complete', 'green') : ''}</div>`).join('') || empty('No requirements selected', 'The event administrator can select badge requirements.')}</div></section>
    ${session.staff ? staffPanel(session, requirements, enrolled) : ''}
    ${own?.comment ? `<section class="panel"><h2>Counselor comment</h2><p>${esc(own.comment)}</p></section>` : ''}`
}

function staffPanel(session, requirements, enrolled) {
  const day = attendanceDate || session.start.slice(0, 10)
  return `<section class="panel"><div class="section-heading"><div><h2>Lesson plan</h2><p>Notes for staff running this class.</p></div>${button('Edit plan', 'lesson-plan', session.id)}</div>
    <p class="multiline">${esc(session.plan || 'No lesson plan yet.')}</p></section>
    <section><div class="section-heading"><div><h2>Attendance &amp; advancement</h2><p>Record attendance separately from requirement completion.</p></div>${button('Add Scout', 'class-participant', session.id, 'secondary', 'plus')}</div>
    ${enrolled.length ? `<div class="panel records"><div class="action-bar"><label>Attendance date (UTC) <input type="date" id="attendance-date" value="${day}" min="${session.start.slice(0, 10)}" max="${session.end.slice(0, 10)}"></label>
    ${button('Mark all present', 'all-present', session.id)}
    ${button('Complete for present Scouts', 'complete-present', session.id)}</div>
    <div class="table-wrap"><table><thead><tr><th scope="col">Scout</th><th scope="col">Present</th>${requirements.map(item => `<th scope="col" title="${esc(item.text)}">${esc(item.number)}</th>`).join('')}<th scope="col">Actions</th></tr></thead>
    <tbody>${enrolled.map(row => `<tr><th scope="row">${esc(scoutName(row.scout))}</th>
      <td><input type="checkbox" aria-label="${esc(scoutName(row.scout))} present" data-record="attendance" data-id="${esc(row.scout)}" ${row.attendance[day] ? 'checked' : ''}></td>
      ${requirements.map(item => `<td><input type="checkbox" aria-label="${esc(scoutName(row.scout))}, requirement ${esc(item.number)}" data-record="requirement" data-id="${esc(row.scout)}" data-requirement="${esc(item.id)}" ${row.progress[item.id] ? 'checked' : ''}></td>`).join('')}
      <td><div class="row-actions">${button('Comment', 'comment', row.scout, 'plain')}${button('Remove', 'remove-class-scout', row.scout, 'plain')}</div></td></tr>`).join('')}</tbody></table></div></div>` : empty('No Scouts enrolled', 'Add a Scout from the event roster or wait for registration.')}</section>`
}

function scoutsPage() {
  return header('My Scouts', 'Register your Scouts through Events to share them with event staff.', `<div class="row-actions">${button('Link a Scout', 'link-scout')}${button('Add Scout', 'add-scout', '', 'primary', 'plus')}</div>`) +
    (model.scouts.length ? `<div class="cards">${model.scouts.map(scout => `<article class="class-card"><div class="avatar">${esc(initials(scout.name))}</div><h3>${esc(scout.name)}</h3><p>${model.registrations.filter(row => row.scout === scout.id).length} event registrations</p><div class="row-actions">${button('View advancement', 'scout-progress', scout.id, 'secondary', 'arrow')}${button('Share registration code', 'scout-registration-code', scout.id, 'plain')}</div></article>`).join('')}</div>` : empty('No Scouts added', 'Add a Scout to register for events and view their progress.'))
}

function progressPage() {
  const scout = selectedScout()
  const entries = model.enrollments.filter(row => row.scout === scout?.id)
  return header('Advancement', 'See completed requirements and comments from counselors.', scoutSelect()) +
    (entries.length ? `<div class="stack">${entries.map(row => {
      const session = byId(model.classes, row.classId)
      const event = byId(model.events, session.event)
      const requirements = requirementsFor(session)
      const done = requirements.filter(item => row.progress[item.id]).length
      return `<article class="panel progress-card"><div class="section-heading"><div><h2>${esc(badgeFor(session).name)}</h2><p>${esc(scout.name)} · ${esc(event.name)}</p></div>${pill(`${done} of ${requirements.length} complete`, 'green')}</div>
      <progress value="${done}" max="${requirements.length || 1}" aria-label="Requirements completed"></progress>
      <ul>${requirements.map(item => `<li>${pill(row.progress[item.id] ? 'Complete' : 'Pending', row.progress[item.id] ? 'green' : '')}<span>${esc(item.number)}. ${esc(item.text)}</span></li>`).join('')}</ul>
      ${row.comment ? `<div class="comment"><strong>Counselor comment</strong><p>${esc(row.comment)}</p></div>` : ''}</article>`
    }).join('')}</div>` : empty('No advancement to show', 'Progress appears here after your Scout enrolls in a class.'))
}

function catalog() {
  return header('Badge Catalog', 'Add requirements from the official Scouting America merit badge pages.', button('Import requirements', 'add-badge', '', 'primary', 'plus')) +
    (model.badges.length ? `<div class="stack">${model.badges.map(badge => `<article class="panel"><div class="section-heading"><div><h2>${esc(badge.name)}</h2><p>${badge.requirements.length} requirements${badge.demo ? ' · Demo sample' : ' · Imported ' + date(badge.importedAt)}</p></div><a href="${esc(badge.source)}" target="_blank" rel="noopener noreferrer">Official source ↗</a></div>
      <details><summary>View requirements</summary><ol>${badge.requirements.map(item => `<li>${esc(item.number)}. ${esc(item.text)}</li>`).join('')}</ol></details></article>`).join('')}</div>` : empty('Your badge catalog is empty', 'Import a badge before adding it to a class schedule.'))
}

function counselorsPage() {
  return header('Counselors', 'Create and manage counselor accounts.', button('New counselor', 'new-counselor', '', 'primary', 'plus')) +
    (model.counselors.length ? `<div class="list">${model.counselors.map(account => `<div class="roster-row counselor-row"><div><strong>${esc(account.name)}</strong>
      <p>${esc(account.username ?? (account.reserved ? 'Demo account' : 'Username required'))}</p></div>
      ${account.reserved ? '' : `<div class="row-actions">${button('Edit', 'edit-counselor', account.id)}${button('Delete', 'delete-counselor', account.id, 'plain')}</div>`}</div>`).join('')}</div>` :
      empty('No counselors yet', 'Create a counselor account before assigning them to a class.'))
}

function editCounselor(id) {
  const account = byId(model.counselors, id)
  openForm(account ? 'Edit counselor' : 'New counselor',
    input('Name', 'name', account?.name) +
    input('Username', 'username', account?.username, 'text', 'required minlength="3" maxlength="40" autocomplete="off"') +
    input(account ? 'New password (optional)' : 'Password', 'password', '', 'password',
      `minlength="12" maxlength="256" autocomplete="new-password" ${account ? '' : 'required'}`) +
    `<p>${account ? 'Changing the password signs the counselor out of all devices.' : 'Share the username and password privately with the counselor.'}</p>`,
    data => save(account ? 'counselor-update' : 'counselor-create', { id, ...Object.fromEntries(data) }),
    account ? 'Save changes' : 'Create counselor')
}

const pageRenderers = { overview, events: eventsPage, event: eventDetail, classes: classesPage, class: classDetail, scouts: scoutsPage, progress: progressPage, catalog, counselors: counselorsPage, help: helpPage }
function render() {
  if (!model) {
    app.innerHTML = auth()
    return
  }
  const section = { event: 'events', class: model.user.role === 'parent' ? 'events' : 'classes' }[page] ?? page
  const nav = roleNav()
  app.innerHTML = `<div class="layout"><aside class="sidebar"><button class="brand" data-do="nav" data-id="overview"><span>${icon('mountain', 25)}</span>Trailhead</button>
    <p class="sidebar-label">WORKSPACE</p><nav aria-label="Main">${nav.map(([id, label, symbol]) =>
      `<button type="button" data-do="nav" data-id="${id}" ${section === id ? 'aria-current="page"' : ''}>${icon(symbol)}<span>${label}</span></button>`).join('')}</nav>
    <div class="sidebar-bottom"><button type="button" data-do="help">${icon('help')}<span>Help &amp; support</span></button>
    <div class="sidebar-account"><span class="avatar">${esc(initials(model.user.name))}</span><div><strong>${esc(model.user.name)}</strong><small>${roles[model.user.role]}</small></div><button class="icon-button" type="button" data-do="logout" aria-label="Sign out">${icon('exit', 18)}</button></div></div>
    </aside><div class="workspace"><header class="topbar"><div>${esc(nav.find(([id]) => id === section)?.[1] ?? 'Help & support')}</div><div>
    ${demo ? button('Switch demo role', 'demo-menu', '', 'plain') : ''}<button class="icon-button" type="button" data-do="help" aria-label="Help">${icon('help', 20)}</button></div></header>
    <main id="content" tabindex="-1">${pageRenderers[page]()}</main><footer>Trailhead <span>Scouting events &amp; advancement</span></footer></div></div>`
}

function navigate(next, id) {
  page = next
  currentId = id
  attendanceDate = ''
  render()
  document.querySelector('#content').focus({ preventScroll: true })
  window.scrollTo(0, 0)
}

function openForm(title, contents, submit, submitText = 'Save') {
  formHandler = submit
  dialog.innerHTML = `<div class="dialog-heading"><h2 id="dialog-title">${esc(title)}</h2><button class="icon-button" type="button" data-do="close" aria-label="Close">×</button></div>
    ${submit ? `<form id="dialog-form">${contents}<div class="dialog-actions">${button('Cancel', 'close')}<button type="submit" class="button primary">${esc(submitText)}</button></div></form>` : contents}`
  if (!dialog.open) dialog.showModal()
  dialog.prepend(notifications)
}

dialog.addEventListener('close', () => {
  if (dialog.open) return
  clearTimeout(classAutosaveTimer)
  if (notifications.parentNode === dialog) document.body.append(notifications)
  dialog.replaceChildren()
  formHandler = undefined
})

const input = (label, name, value = '', type = 'text', settings = 'required') =>
  `<label>${label}<input name="${name}" value="${esc(value)}" type="${type}" ${settings}></label>`
const textarea = (label, name, value = '', settings = '') =>
  `<label>${label}<textarea name="${name}" rows="5" ${settings}>${esc(value)}</textarea></label>`
const check = (label, name, checked = false) =>
  `<label class="check"><input type="checkbox" name="${name}" ${checked ? 'checked' : ''}>${label}</label>`
const select = (label, name, options, value = '', settings = 'required') =>
  `<label>${label}<select name="${name}" ${settings}>${options.map(([id, text]) => `<option value="${esc(id)}" ${value === id ? 'selected' : ''}>${esc(text)}</option>`).join('')}</select></label>`
const fieldPairs = (data, from = 'start', to = 'end') => ({ [from]: new Date(data.get(from)).toISOString(), [to]: new Date(data.get(to)).toISOString() })
const save = (action, payload, after) => change(action, payload, () => { dialog.close(); after?.() })
const confirm = (title, message, action, payload, label = 'Confirm') =>
  openForm(title, `<p>${esc(message)}</p>`, () => save(action, payload), label)

function editEvent(id) {
  const event = byId(model.events, id)
  openForm(event ? 'Edit event' : 'Create event',
    input('Event name', 'name', event?.name, 'text', 'required maxlength="250"') + input('Location', 'location', event?.location) +
    `<div class="form-grid">${input('Starts', 'start', local(event?.start), 'datetime-local')}${input('Ends', 'end', local(event?.end), 'datetime-local')}</div>` +
    textarea('Description', 'description', event?.description, 'maxlength="2500"') + check('Publish for registration', 'published', event?.published),
    data => save('event', { id, name: data.get('name'), location: data.get('location'), description: data.get('description'), published: data.has('published'), ...fieldPairs(data) }))
}

function requirementInputs(badge, selected) {
  return badge ? badge.requirements.map(item => `<label class="check"><input type="checkbox" name="requirements" value="${esc(item.id)}" ${selected.includes(item.id) ? 'checked' : ''}>${esc(item.number)}. ${esc(item.text)}</label>`).join('') : ''
}

function classPayload(data, event, classId) {
  return {
    event, classId, badge: data.get('badge'), counselor: data.get('counselor'),
    cap: data.get('cap') === '' ? null : Number(data.get('cap')), published: data.has('published'),
    requirements: data.getAll('requirements'), ...fieldPairs(data)
  }
}

function editClass(eventId, id) {
  const event = byId(model.events, eventId)
  const session = byId(model.classes, id)
  const badge = session ? badgeFor(session) : model.badges[0]
  if (!badge) {
    openForm('Add class', '<p>Import a badge into the catalog before scheduling its class.</p>' + button('Go to Badge Catalog', 'nav', 'catalog', 'primary'))
    return
  }
  openForm(session ? 'Edit class' : 'Add class',
    select('Merit badge', 'badge', (session ? [badge] : model.badges).map(item => [item.id, item.name]), badge.id) +
    select('Assigned counselor', 'counselor', [['', 'Unassigned'], ...model.counselors.map(item => [item.id, item.name])], session?.counselor ?? '', '') +
    `<div class="form-grid">${input('Starts', 'start', local(session?.start ?? event.start), 'datetime-local')}${input('Ends', 'end', local(session?.end), 'datetime-local')}</div>` +
    input('Participant cap', 'cap', session?.cap ?? '', 'number', 'min="10" step="1" aria-describedby="cap-hint"') +
    '<small id="cap-hint">A cap of at least 10 is required to publish.</small>' +
    `<fieldset><legend>Displayed requirements</legend><div id="class-requirements">${requirementInputs(badge, session?.requirements ?? badge.requirements.map(item => item.id))}</div></fieldset>` +
    check('Publish for enrollment', 'published', session?.published) +
    (session && !session.published ? check('Autosave draft changes', 'autosave') + '<small id="autosave-state" aria-live="polite"></small>' : ''),
    data => save('class', classPayload(data, eventId, id)))
  const form = dialog.querySelector('form')
  form.addEventListener('change', event => {
    if (event.target.name === 'badge') {
      const next = byId(model.badges, event.target.value)
      form.querySelector('#class-requirements').innerHTML = requirementInputs(next, next.requirements.map(item => item.id))
    }
    clearTimeout(classAutosaveTimer)
    if (!form.elements.autosave?.checked || form.elements.published.checked || !form.checkValidity()) return
    classAutosaveTimer = setTimeout(async () => {
      const success = await change('class', classPayload(new FormData(form), eventId, id))
      if (form.isConnected && dialog.open && success) form.querySelector('#autosave-state').textContent = 'Draft saved.'
    }, 500)
  })
}

function help() {
  const role = model?.user.role
  const topics = {
    parent: [['Register a Scout', 'In My Scouts, add a Scout. In Events, open an event and select Register Scout. Then open a class to enroll or switch. Contact the administrator for changes once the event starts.'],
      ['Follow advancement', 'Open Advancement to see the completed requirements and counselor comments for your Scout.']],
    counselor: [['Manage a class', 'Open My Classes and choose an assigned class. Add registered Scouts from the event roster and edit the lesson plan.'],
      ['Record attendance and progress', 'Choose the attendance date. Mark Scouts individually or use Mark all present. Requirement checkboxes record completion separately. Complete for present Scouts applies one selected requirement to the Scouts marked present on that date.']],
    admin: [['Create an event and its classes', 'Use Events to create and publish an event. Import badge requirements into Badge Catalog, then add classes from the event. Set a capacity of at least ten, select requirements, and assign a counselor.'],
      ['Manage counselor accounts', 'Open Counselors to create accounts, set usernames, reset passwords, or delete an account.'],
      ['Manage event rosters', 'Open an event roster to add or remove Scouts and record event attendance. Open a class to make on-site enrollment changes.']],
    guest: [['Get an account', 'Create a parent or adult leader account to register Scouts. Administrators need an invitation code. Counselors receive a username and password from an administrator.']]
  }
  const relevant = { overview: '', events: 'Events', event: 'Event registration', classes: 'Class schedules', class: 'Class roster and requirements', scouts: 'Scout profiles', progress: 'Advancement', catalog: 'Badge catalog' }
  openForm('Help & support', `<div class="help-body">${model && relevant[page] ? `<p class="muted">Current screen · ${relevant[page]}</p>` : ''}
    ${topics[role ?? 'guest'].map(([title, text]) => `<section><h3>${title}</h3><p>${text}</p></section>`).join('')}
    ${model ? button('All help topics', 'help-page') : ''}</div>`)
}
function helpPage() {
  const guides = {
    parent: ['My Scouts lets you add Scout profiles.', 'Events lets you register Scouts, enroll in classes, or change enrollment before the event starts.', 'Advancement shows completed requirements and counselor comments.'],
    counselor: ['My Classes lists the sessions assigned to you.', 'Manage class opens the roster, daily attendance, advancement checklist, and lesson plan.', 'Add Scout lets you enroll a Scout who is already on the event roster.'],
    admin: ['Events lets you create events, publish registrations, and manage event rosters.', 'Badge Catalog lets you record current official requirements.', 'Classes lets you set capacities, assign counselors, edit schedules, and manage rosters.']
  }
  return header('Help &amp; support', roles[model.user.role] + ' guide') +
    `<section class="panel"><h2>What you can do</h2><ol class="help-body">${guides[model.user.role].map(text => `<li>${text}</li>`).join('')}</ol></section>`
}

async function signInDemo(role) {
  try {
    model = await api('demo', { role })
    sessionStorage.removeItem('trailhead-demo-signed-out')
    dialog.close()
    navigate('overview')
  } catch (error) { notify(error.message, true) }
}

document.addEventListener('click', async event => {
  const control = event.target.closest('[data-do]')
  if (!control) return
  const { do: action, id } = control.dataset
  if (action === 'dismiss') { notifications.innerHTML = ''; return }
  if (action === 'close') { dialog.close(); return }
  if (action === 'help') { help(); return }
  if (action === 'help-page') { dialog.close(); navigate('help'); return }
  if (action === 'auth-toggle') { authMode = authMode === 'login' ? 'signup' : 'login'; render(); return }
  if (action === 'demo') { await signInDemo(id); return }
  if (action === 'demo-menu') {
    openForm('Switch demo role', `<div class="demo-links"><p>Explore Trailhead with a different sample account.</p><div>${Object.entries(roles).map(([role, name]) => button(name, 'demo', role)).join('')}</div></div>`)
    return
  }
  if (!model) return
  if (action === 'logout') {
    try {
      await api('logout', {})
      sessionStorage.setItem('trailhead-demo-signed-out', '1')
      model = null
      render()
    } catch (error) { notify(error.message, true) }
    return
  }
  const scout = selectedScout()
  const session = byId(model.classes, currentId)
  const roster = model.enrollments.filter(row => row.classId === session?.id)
  switch (action) {
    case 'nav': dialog.close(); navigate(id); break
    case 'event-detail': navigate('event', id); break
    case 'class-detail': navigate('class', id); break
    case 'filter-events': eventFilter = id; render(); break
    case 'scout-progress': scoutFilter = id; navigate('progress'); break
    case 'new-counselor':
    case 'edit-counselor': editCounselor(id); break
    case 'delete-counselor': {
      const account = byId(model.counselors, id)
      confirm('Delete counselor account', `Delete ${account.name}’s account and unassign their classes? Scout records and lesson plans will be kept.`,
        'counselor-delete', { id }, 'Delete account')
      break
    }
    case 'link-scout':
      openForm('Link a Scout', '<p>Enter the one-time parent link code from the event administrator.</p>' + input('Scout code', 'code'),
        data => save('scout-link', { code: data.get('code') }), 'Link Scout')
      break
    case 'event-participant-code':
      openForm('Register with code', '<p>Enter the one-time registration code from the Scout’s parent or leader.</p>' + input('Scout code', 'code'),
        data => save('event-register-with-code', { event: id, code: data.get('code') }), 'Register Scout')
      break
    case 'parent-link-code':
    case 'scout-registration-code': {
      const forParent = action === 'parent-link-code'
      const recipient = forParent ? 'the Scout’s parent or leader' : 'the event administrator'
      openForm('Create a one-time Scout code', `<p>Share this code privately with ${recipient}. It expires after 24 hours.</p>`,
        () => change('scout-access-code', { scout: id, ...(forParent ? { event: currentId } : {}) }, result => {
          openForm(forParent ? 'Parent link code' : 'Registration code',
            `<p>Share this one-time code privately with ${recipient}.</p><p><code>${esc(result.code)}</code></p>`)
        }), 'Create code')
      break
    }
    case 'add-scout':
      openForm('Add a Scout', '<p>After adding a Scout, register them under Events to share their name with event staff.</p>' +
        input('Scout name', 'name'), data => save('scout', { name: data.get('name') }), 'Add Scout')
      break
    case 'add-badge':
      openForm('Import badge requirements', '<p>Copy the current requirements from the official merit badge page. Use one line per requirement or subrequirement.</p>' +
        input('Badge name', 'name') + input('Official Scouting America URL', 'source', '', 'url') +
        '<label>Requirements<textarea name="requirements" rows="7" placeholder="1a | Requirement text" maxlength="15000" required></textarea></label>',
        data => save('badge', Object.fromEntries(data)), 'Import badge')
      break
    case 'edit-event': editEvent(id); break
    case 'new-class': editClass(id); break
    case 'edit-class': editClass(byId(model.classes, id).event, id); break
    case 'event-participant':
      openForm('Add event participant',
        '<p>Add an on-site Scout to this event roster.</p>' + input('Scout name', 'name'),
        data => save('event-new-participant', { event: id, name: data.get('name') }), 'Add participant')
      break
    case 'event-register':
      confirm('Register Scout', `Register ${scout.name} for this event?`, 'event-register', { event: id, scout: scout.id }, 'Confirm registration')
      break
    case 'event-remove':
    case 'remove-event-scout':
      confirm('Cancel event registration', 'This also removes the Scout from all classes at the event.', 'event-remove',
        { event: action === 'event-remove' ? id : currentId, scout: action === 'event-remove' ? scout.id : id }, 'Cancel registration')
      break
    case 'class-register':
      openForm('Confirm class enrollment', `<p>Enroll ${esc(scout.name)} in ${esc(badgeFor(session).name)}?</p>`,
        async () => {
          await change('class-register', { classId: id, scout: scout.id }, () => {
            openForm('Enrollment confirmed', `<p>${esc(scout.name)} is enrolled in ${esc(badgeFor(session).name)}.</p>` + button('Done', 'close', '', 'primary'))
          })
        }, 'Confirm enrollment')
      break
    case 'class-remove':
    case 'remove-class-scout':
      confirm('Cancel class enrollment', 'Remove this Scout from the class?', 'class-remove',
        { classId: session.id, scout: action === 'class-remove' ? scout.id : id }, 'Remove enrollment')
      break
    case 'switch-class': {
      const options = model.classes.filter(item => item.event === session.event && item.id !== session.id &&
        model.enrollments.some(row => row.classId === item.id && row.scout === scout.id))
      openForm('Switch class', select('Leave this class', 'from', options.map(item => [item.id, badgeFor(item).name])),
        data => save('class-switch', { classId: id, from: data.get('from'), scout: scout.id }), 'Switch enrollment')
      break
    }
    case 'class-participant': {
      const available = model.registrations.filter(row => row.event === session.event && !roster.some(item => item.scout === row.scout))
      if (!available.length) { notify('No additional Scouts are registered for this event.', true); break }
      openForm('Enroll Scout', select('Scout', 'scout', available.map(row => [row.scout, scoutName(row.scout)])),
        data => save('class-register', { classId: id, scout: data.get('scout') }), 'Enroll Scout')
      break
    }
    case 'lesson-plan':
      openForm('Edit lesson plan', textarea('Lesson plan', 'plan', session.plan, 'maxlength="8000"'),
        data => save('plan', { classId: id, plan: data.get('plan') }))
      break
    case 'comment':
      openForm(`Comment for ${scoutName(id)}`, textarea('Parent-visible comment', 'comment', roster.find(row => row.scout === id)?.comment, 'maxlength="1500"'),
        data => save('class-records', { classId: session.id, kind: 'comment', scouts: [id], value: true, comment: data.get('comment') }))
      break
    case 'all-present': {
      const day = attendanceDate || session.start.slice(0, 10)
      openForm('Mark all Scouts present', select('Also mark a requirement complete', 'requirement',
        [['', 'Attendance only'], ...requirementsFor(session).map(item => [item.id, item.number + '. ' + item.text])], '', ''),
        data => save('class-records', { classId: id, kind: 'attendance', all: true, date: day, value: true, requirement: data.get('requirement') }),
        'Mark present')
      break
    }
    case 'complete-present': {
      const day = attendanceDate || session.start.slice(0, 10)
      const present = roster.filter(row => row.attendance[day])
      const requirements = requirementsFor(session)
      if (!present.length || !requirements.length) { notify('Select a date with present Scouts and a class with requirements.', true); break }
      openForm('Complete a requirement for present Scouts', select('Requirement', 'requirement', requirements.map(item => [item.id, item.number + '. ' + item.text])),
        data => save('class-records', { classId: id, kind: 'requirement', presentOnly: true, date: day, value: true, requirement: data.get('requirement') }),
        'Mark complete')
      break
    }
  }
})

document.addEventListener('input', event => {
  if (event.target.id !== 'event-search') return
  eventSearch = event.target.value
  document.querySelector('#event-results').innerHTML = eventResults()
})

document.addEventListener('change', async event => {
  const target = event.target
  if (target.id === 'signup-role') {
    const admin = target.value === 'admin'
    const invitation = document.querySelector('#invite-label')
    invitation.hidden = !admin
    invitation.querySelector('input').disabled = !admin
    invitation.querySelector('input').required = admin
    document.querySelector('#signup-label').textContent = admin ? 'Create administrator account' : 'Create parent / leader account'
    return
  }
  if (target.id === 'scout-filter') { scoutFilter = target.value; render(); return }
  if (target.id === 'attendance-date' && target.value && target.validity.valid) { attendanceDate = target.value; render(); return }
  const { record, id, requirement } = target.dataset
  if (!record) return
  const value = target.checked
  const session = byId(model.classes, currentId)
  const saved = record === 'event-attendance'
    ? await change(record, { event: currentId, scout: id, present: value })
    : await change('class-records', { classId: currentId, kind: record, scouts: [id], value, requirement, date: attendanceDate || session.start.slice(0, 10) })
  if (!saved) target.checked = !value
  else Array.from(document.querySelectorAll('[data-record]')).find(item =>
    item.dataset.record === record && item.dataset.id === id && item.dataset.requirement === requirement)?.focus()
})

document.addEventListener('submit', async event => {
  const form = event.target
  if (!['dialog-form', 'auth-form'].includes(form.id)) return
  event.preventDefault()
  const submit = form.querySelector('button[type="submit"]')
  if (submit.disabled) return
  submit.disabled = true
  try {
    if (form.id === 'dialog-form') {
      clearTimeout(classAutosaveTimer)
      await formHandler(new FormData(form))
      return
    }
    model = await api(authMode, Object.fromEntries(new FormData(form)))
    navigate('overview')
  } catch (error) { notify(error.message, true) }
  finally { submit.disabled = false }
})

async function refresh() {
  if (!model || pending || refreshing || dialog.open || document.hidden) return
  refreshing = true
  const activeRole = model.user.id
  try {
    const updated = await api('dashboard')
    if (pending || dialog.open || model?.user.id !== activeRole || updated.revision < model.revision) return
    if (updated.revision !== model.revision || updated.events.some(event => byId(model.events, event.id)?.phase !== event.phase)) {
      const focus = document.activeElement
      if (focus?.matches('input, select, button')) {
        model = updated
        const identity = { id: focus.id, ...focus.dataset }
        render()
        const candidates = app.querySelectorAll('input, select, button')
        if (Object.values(identity).some(Boolean)) Array.from(candidates).find(item =>
          Object.entries(identity).every(([key, value]) => (key === 'id' ? (item.id || item.dataset.id || '') : item.dataset[key]) === value))?.focus()
      } else {
        model = updated
        render()
      }
    }
  } catch (error) {
    if (error.status === 401) { model = null; render(); notify('Your session expired. Sign in again.', true) }
  } finally { refreshing = false }
}

async function boot() {
  try {
    demo = (await api('config')).demo
    try { model = await api('dashboard') }
    catch (error) {
      if (error.status !== 401) throw error
      if (demo && !sessionStorage.getItem('trailhead-demo-signed-out')) {
        await signInDemo('parent')
      }
    }
  } catch (error) { notify(error.message, true) }
  render()
}
boot()
setInterval(refresh, 1200)
