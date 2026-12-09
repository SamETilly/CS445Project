import assert from 'node:assert/strict'
import { test } from 'node:test'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { overlaps, registrationError, validCapacity, eventPhase } from '../rules.js'

test('capacity, publication, duplicate registration and schedule boundaries', () => {
  const first = { id: 'first', start: '2027-06-15T14:30Z', end: '2027-06-15T15:30Z' }
  const next = { id: 'next', start: first.end, end: '2027-06-15T16:30Z', cap: 10, published: true }
  assert.equal(overlaps(first, next), false)
  assert.equal(overlaps(first, { ...next, start: '2027-06-15T15:00Z' }), true)
  assert.equal(validCapacity(9), false)
  assert.equal(validCapacity(null), false)
  assert.equal(validCapacity(10), true)
  assert.equal(registrationError(next, [first], 9), undefined)
  assert.match(registrationError(next, [first], 10), /full/)
  assert.match(registrationError(next, [next], 9), /already/)
  assert.match(registrationError({ ...next, published: false }, [], 0), /published/)
  assert.equal(eventPhase(first, Date.parse(first.start) - 1), 'upcoming')
  assert.equal(eventPhase(first, Date.parse(first.start)), 'active')
  assert.equal(eventPhase(first, Date.parse(first.end)), 'ended')
})

test('live accounts, scoped access, class changes, attendance, progress and persistence', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'trailhead-tests-'))
  let server
  t.after(async () => {
    if (server && server.exitCode === null && server.signalCode === null) {
      server.kill()
      await once(server, 'exit')
    }
    await rm(dir, { recursive: true, force: true })
  })
  async function start() {
    server = spawn(process.execPath, ['server.js'], {
      env: { ...process.env, PORT: '0', HOST: '127.0.0.1', DEMO_MODE: '0', DATA_DIR: dir,
        ADMIN_SIGNUP_CODE: 'test-admin' }
    })
    const port = await new Promise((resolve, reject) => {
      server.stdout.on('data', data => {
        const port = String(data).match(/port (\d+)/)?.[1]
        if (port) resolve(port)
      })
      server.once('error', reject)
      server.once('exit', code => reject(new Error('Server exited before listening: ' + code)))
    })
    return 'http://127.0.0.1:' + port
  }
  let base = await start()
  function client() {
    let cookie
    return async (path, data, status = 200) => {
      const headers = { ...(cookie ? { Cookie: cookie } : {}) }
      if (data) headers['Content-Type'] = 'application/json'
      const response = await fetch(base + '/api/' + path, { headers, method: data ? 'POST' : 'GET', body: JSON.stringify(data) })
      const result = await response.json()
      assert.equal(response.status, status, JSON.stringify(result))
      if (response.headers.has('Set-Cookie')) cookie = response.headers.get('Set-Cookie').split(';')[0]
      return result
    }
  }
  const admin = client()
  const counselor = client()
  const outsider = client()
  const parent = client()
  const secondAdmin = client()
  const signup = (name, role, code) => ({ name, role, code, password: 'test-password-for-trailhead', email: name.toLowerCase().replaceAll(' ', '.') + '@example.test' })
  const action = (who, action, fields, status) => who('action', { action, ...fields }, status)
  await parent('dashboard', undefined, 401)
  await parent('demo', { role: 'admin' }, 403)
  await admin('signup', signup('Event Admin', 'admin', 'wrong'), 403)
  await admin('signup', signup('Event Admin', 'admin', 'test-admin'))
  await secondAdmin('signup', signup('Other Admin', 'admin', 'test-admin'))
  await counselor('signup', signup('Staff Counselor', 'counselor', 'test-admin'), 403)
  const credentials = { name: 'Staff Counselor', username: 'staff.counselor', password: 'test-password-for-trailhead' }
  const { dashboard: { counselors: [staff] } } = await action(admin, 'counselor-create', credentials)
  await action(admin, 'counselor-create', { ...credentials, username: 'STAFF.COUNSELOR' }, 409)
  await counselor('login', { login: 'staff.counselor@example.test', password: credentials.password }, 401)
  const signedIn = await counselor('login', { login: 'STAFF.COUNSELOR', password: credentials.password })
  assert.equal(signedIn.user.id, staff.id)
  await action(counselor, 'counselor-delete', { id: staff.id }, 403)
  await parent('signup', signup('Parent One', 'parent'))
  await outsider('signup', signup('Parent Two', 'parent'))
  await parent('logout', {})
  await parent('login', { email: 'parent.one@example.test', password: 'wrong' }, 401)
  await parent('login', { email: 'parent.one@example.test', password: 'test-password-for-trailhead' })
  const day = offset => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10)
  const date = (offset, hour) => day(offset) + 'T' + hour + ':00:00Z'
  const eventData = { name: 'Weekend Camp', location: 'Test Reservation', start: date(4, '10'), end: date(4, '22'), published: true }
  await action(parent, 'event', eventData, 403)
  const { dashboard: { events: [event] } } = await action(admin, 'event', eventData)
  await action(secondAdmin, 'event', { ...eventData, id: event.id }, 403)
  const { dashboard: { badges: [badge] } } = await action(admin, 'badge', {
    name: 'Camping', source: 'https://www.scouting.org/merit-badges/camping/', requirements: '1a | Sample one\n1b | Sample two'
  })
  const setup = { event: event.id, badge: badge.id, counselor: staff.id, cap: 10, published: true, requirements: badge.requirements.map(item => item.id) }
  const slot = (start, end) => ({ ...setup, start: date(4, start), end: date(4, end) })
  await action(admin, 'class', { ...slot('11', '13'), cap: null }, 400)
  const { dashboard: { classes: [draft] } } = await action(admin, 'class', { ...slot('11', '13'), cap: null, published: false })
  assert.equal((await parent('dashboard')).classes.length, 0)
  const classId = draft.id
  await action(admin, 'class', { ...slot('11', '13'), classId })
  const { dashboard: { classes: [, adjacent] } } = await action(admin, 'class', slot('13', '14'))
  const { dashboard: { classes: [, , conflict] } } = await action(admin, 'class', slot('12', '14'))
  const { dashboard: { scouts: [scout] } } = await action(parent, 'scout', { name: 'Private Scout Name' })
  assert.equal((await admin('dashboard')).scouts.length, 0)
  assert.equal((await counselor('dashboard')).scouts.length, 0)
  await action(outsider, 'scout-access-code', { scout: scout.id, event: event.id }, 403)
  await action(outsider, 'event-register', { event: event.id, scout: scout.id }, 403)
  await action(parent, 'class-register', { classId, scout: scout.id }, 409)
  const { code: registrationCode } = await action(parent, 'scout-access-code', { scout: scout.id })
  await action(secondAdmin, 'event-register-with-code', { event: event.id, code: registrationCode }, 403)
  await action(admin, 'event-register-with-code', { event: event.id, code: registrationCode })
  await action(admin, 'event-register-with-code', { event: event.id, code: registrationCode }, 404)
  assert.equal((await admin('dashboard')).scouts[0].name, scout.name)
  await action(parent, 'class-register', { classId, scout: scout.id })
  const staffView = await counselor('dashboard')
  assert.equal(staffView.scouts[0].name, scout.name)
  assert.equal(staffView.enrollments[0].scout, scout.id)
  const publicView = await outsider('dashboard')
  assert.equal(publicView.classes.find(item => item.id === classId).count, 1)
  assert.equal(publicView.classes.find(item => item.id === classId).cap, 10)
  assert.equal(publicView.scouts.length, 0)
  assert.equal(publicView.enrollments.length, 0)
  await action(parent, 'class-register', { classId, scout: scout.id }, 409)
  await action(parent, 'class-register', { classId: adjacent.id, scout: scout.id })
  const switched = await action(parent, 'class-switch', { classId: conflict.id, from: adjacent.id, scout: scout.id }, 409)
  assert.match(switched.error, /overlap/)
  assert.equal((await parent('dashboard')).enrollments.length, 2)
  await action(parent, 'class-remove', { classId: adjacent.id, scout: scout.id })
  await action(parent, 'class-switch', { classId: conflict.id, from: classId, scout: scout.id })
  await action(parent, 'class-remove', { classId: conflict.id, scout: scout.id })
  await action(parent, 'class-register', { classId, scout: scout.id })
  const id = badge.requirements[0].id
  const record = { classId, kind: 'requirement', scouts: [scout.id], value: true, requirement: id }
  await action(parent, 'class-records', record, 403)
  await action(secondAdmin, 'class-records', record, 403)
  await action(counselor, 'plan', { classId, plan: 'Private lesson plan' })
  await action(counselor, 'class-records', { ...record, kind: 'attendance', all: true, date: day(4) , requirement: undefined })
  assert.equal((await parent('dashboard')).enrollments[0].progress[id], undefined)
  await action(counselor, 'class-records', { ...record, presentOnly: true, date: day(4) })
  await action(counselor, 'class-records', { ...record, kind: 'comment', comment: 'Completed the exercise.' })
  const view = await parent('dashboard')
  assert.ok(view.enrollments[0].progress[id])
  assert.equal(view.enrollments[0].comment, 'Completed the exercise.')
  assert.equal(view.classes.find(item => item.id === classId).plan, undefined)
  assert.equal((await outsider('dashboard')).scouts.length, 0)
  assert.equal((await outsider('dashboard')).enrollments.length, 0)

  const liveData = { ...eventData, name: 'Active Camp', start: date(-1, '10'), end: date(1, '22') }
  const { dashboard: { events } } = await action(admin, 'event', liveData)
  const live = events.find(item => item.name === liveData.name)
  const active = await action(admin, 'class', { ...setup, event: live.id, start: date(0, '11'), end: date(0, '13') })
  const activeClass = active.dashboard.classes.find(item => item.event === live.id)
  const { dashboard: added } = await action(admin, 'event-new-participant', { event: live.id, name: 'On-site Scout' })
  const onSite = added.scouts.find(item => item.name === 'On-site Scout')
  await action(admin, 'class-register', { classId: activeClass.id, scout: onSite.id })
  await action(admin, 'event-attendance', { event: live.id, scout: onSite.id, present: true })
  await action(counselor, 'class-records', { ...record, classId: activeClass.id, scouts: [onSite.id] })
  assert.equal((await parent('dashboard')).scouts.some(item => item.id === onSite.id), false)
  const { code: linkCode } = await action(admin, 'scout-access-code', { event: live.id, scout: onSite.id })
  const { dashboard: linked } = await action(parent, 'scout-link', { code: linkCode })
  assert.ok(linked.scouts.some(item => item.id === onSite.id))
  assert.ok(linked.enrollments.find(item => item.scout === onSite.id).progress[id])
  await action(outsider, 'scout-link', { code: linkCode }, 404)
  await action(admin, 'event-register', { event: live.id, scout: scout.id })
  await action(admin, 'class-register', { classId: activeClass.id, scout: scout.id })
  const { error } = await action(parent, 'class-remove', { classId: activeClass.id, scout: scout.id }, 409)
  assert.match(error, /administrator/)
  await action(admin, 'class-remove', { classId: activeClass.id, scout: scout.id })

  assert.equal((await readFile(join(dir, 'trailhead.sqlite'))).includes('Private Scout Name'), false)
  server.kill()
  await once(server, 'exit')
  base = await start()
  assert.ok((await parent('dashboard')).enrollments[0].progress[id])

  const password = 'updated-counselor-password'
  await action(admin, 'counselor-update', { id: staff.id, name: 'Updated Counselor', username: 'camp.counselor', password })
  await counselor('dashboard', undefined, 401)
  await counselor('login', { login: 'staff.counselor', password: credentials.password }, 401)
  const updated = await counselor('login', { login: 'camp.counselor', password })
  assert.equal(updated.user.name, 'Updated Counselor')
  await action(parent, 'counselor-create', credentials, 403)
  await action(admin, 'counselor-delete', { id: staff.id })
  await counselor('dashboard', undefined, 401)
  await counselor('login', { login: 'camp.counselor', password }, 401)
  const adminView = await admin('dashboard')
  assert.equal(adminView.counselors.length, 0)
  assert.equal(adminView.classes.find(item => item.id === classId).counselor, null)
  assert.equal(adminView.classes.find(item => item.id === classId).plan, 'Private lesson plan')
  assert.ok((await parent('dashboard')).enrollments[0].progress[id])
})
