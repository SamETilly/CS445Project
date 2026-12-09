import { createServer } from 'node:http'
import { createServer as createSecureServer } from 'node:https'
import { randomBytes, randomUUID, scryptSync, timingSafeEqual, createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { openStore } from './store.js'
import { dashboard, field, mutate, requireRule } from './domain.js'
import { seedDemo } from './demo.js'

const demo = process.env.DEMO_MODE === '1'
const store = openStore(process.env.DATA_DIR || fileURLToPath(new URL(demo ? '.data/demo/' : '.data/live/', import.meta.url)))
const secure = Boolean(process.env.TLS_CERT && process.env.TLS_KEY)
if (Boolean(process.env.TLS_CERT) !== Boolean(process.env.TLS_KEY)) throw new Error('Set both TLS_CERT and TLS_KEY.')
const secureCookies = secure || process.env.SECURE_COOKIES === '1'
const tokenHash = token => createHash('sha256').update(token).digest('hex')
const passwordHash = (password, salt) => scryptSync(password, salt, 64)
const files = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/styles.css', ['styles.css', 'text/css; charset=utf-8']],
  ['/app.js', ['app.js', 'text/javascript; charset=utf-8']],
  ['/camp.webp', ['camp.webp', 'image/webp']],
  ['/login-sunset.jpg', ['login-sunset.jpg', 'image/jpeg']]
].map(([path, [file, type]]) => [path, { type, data: readFileSync(new URL('public/' + file, import.meta.url)) }]))

function passwordCredentials(password) {
  const salt = randomBytes(16).toString('hex')
  return { salt, hash: passwordHash(password, salt).toString('hex') }
}

function makeUser(name, email, password, role) {
  return { id: randomUUID(), name, email, role, ...passwordCredentials(password) }
}

function manageCounselor(state, admin, action, input) {
  requireRule(admin.role === 'admin', 'Only administrators can manage counselor accounts.', 403)
  const creating = action === 'counselor-create'
  const account = creating ? { id: randomUUID(), role: 'counselor' } :
    state.users.find(user => user.id === input.id && user.role === 'counselor')
  requireRule(account, 'Counselor account not found.', 404)
  requireRule(!account.demo || account.demoManaged, 'The sample counselor account is reserved for switching demo roles.', 403)
  if (action === 'counselor-delete') {
    state.sessions = state.sessions.filter(session => session.user !== account.id)
    state.users = state.users.filter(user => user.id !== account.id)
    for (const session of state.classes) {
      if (session.counselor === account.id) session.counselor = null
    }
    return 'Counselor account deleted. Class records were kept.'
  }
  const username = field(input.username, 'Username', 40).toLowerCase()
  requireRule(/^[a-z0-9][a-z0-9._-]{2,39}$/.test(username), 'Use a username of 3–40 characters with letters, numbers, periods, underscores, or hyphens.')
  requireRule(!state.users.some(user => user.username === username && user.id !== account.id), 'This username is already in use.', 409)
  const name = field(input.name, 'Counselor name')
  const password = input.password ?? ''
  requireRule(typeof password === 'string' && ((password === '' && !creating) || (password.length >= 12 && password.length <= 256)),
    'Use a password of 12–256 characters.')
  Object.assign(account, { name, username })
  delete account.email
  if (password) Object.assign(account, passwordCredentials(password))
  if (creating) {
    if (demo) Object.assign(account, { demo: true, demoManaged: true })
    state.users.push(account)
  } else if (password) {
    state.sessions = state.sessions.filter(session => session.user !== account.id)
  }
  return creating ? 'Counselor account created.' : 'Counselor account updated.'
}

const existingUsers = store.load().users
if (demo && existingUsers.some(user => !user.demo)) throw new Error('Use a separate DATA_DIR for demo mode.')
if (!demo && existingUsers.some(user => user.demo)) throw new Error('Use a separate DATA_DIR for live mode.')
if (demo && !existingUsers.length) store.update(state => seedDemo(state, makeUser))

function json(response, status, value) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
  response.end(JSON.stringify(value))
}

async function body(request) {
  requireRule(request.headers['content-type']?.split(';')[0] === 'application/json', 'JSON content is required.', 415)
  const chunks = []
  let size = 0
  for await (const chunk of request) {
    size += chunk.length
    requireRule(size <= 100_000, 'Request is too large.', 413)
    chunks.push(chunk)
  }
  try {
    const parsed = JSON.parse(Buffer.concat(chunks))
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed
  } catch {}
  requireRule(false, 'Enter valid form data.')
}

const sessionCookie = (token, age) => `trailhead=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${age}${secureCookies ? '; Secure' : ''}`
const lifetime = 60 * 60 * 12
const loginAttempts = new Map()

async function handle(request, response) {
  response.setHeader('X-Content-Type-Options', 'nosniff')
  response.setHeader('Referrer-Policy', 'same-origin')
  response.setHeader('Content-Security-Policy', "default-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'")
  const path = new URL(request.url, 'http://localhost').pathname
  const method = request.method
  try {
    const file = files.get(path)
    if (method === 'GET' && file) {
      response.writeHead(200, { 'Content-Type': file.type, 'Cache-Control': 'no-cache, max-age=0, must-revalidate' })
      return response.end(file.data)
    }
    if (method === 'GET' && path === '/api/health') return json(response, 200, { ok: true })
    if (method === 'GET' && path === '/api/config') return json(response, 200, { demo })
    const token = request.headers.cookie?.match(/(?:^|;\s*)trailhead=([a-f0-9]{64})(?:;|$)/)?.[1]
    const hash = token && tokenHash(token)
    const state = store.load()
    const active = hash && (state.sessions ?? []).find(session => session.hash === hash && session.until > Date.now())
    const user = active && state.users.find(item => item.id === active.user)
    if (method === 'POST') requireRule(request.headers['sec-fetch-site'] !== 'cross-site', 'Cross-site changes are forbidden.', 403)
    if (method === 'POST' && ['/api/signup', '/api/login', '/api/demo'].includes(path)) {
      const input = await body(request)
      const source = request.socket.remoteAddress
      const now = Date.now()
      for (const [key, attempt] of loginAttempts) if (attempt.until <= now) loginAttempts.delete(key)
      const attempt = loginAttempts.get(source) ?? { count: 0, until: now + 60_000 }
      requireRule(attempt.count < 20, 'Too many attempts. Try again in a minute.', 429)
      attempt.count++
      loginAttempts.set(source, attempt)
      const fresh = randomBytes(32).toString('hex')
      const profile = store.update(current => {
        let account
        if (path === '/api/demo') {
          requireRule(demo, 'Demo access is disabled.', 403)
          account = current.users.find(item => item.demo && !item.demoManaged && item.role === input.role)
          requireRule(account, 'Choose a demo role.')
        } else {
          const password = input.password
          requireRule(typeof password === 'string' && password.length > 0 && password.length <= 256, 'Enter a password of up to 256 characters.')
          if (path === '/api/signup') {
            const email = field(input.email, 'Email').toLowerCase()
            requireRule(!demo, 'Create personal accounts in a live Trailhead instance.', 403)
            requireRule(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email), 'Enter a valid email address.')
            requireRule(password.length >= 12, 'Use a password with at least 12 characters.')
            requireRule(!current.users.some(item => item.email === email), 'This email is already in use.', 409)
            const role = input.role ?? 'parent'
            requireRule(role !== 'counselor', 'Ask an administrator to create your counselor account.', 403)
            requireRule(['parent', 'admin'].includes(role), 'Choose an account type.')
            if (role === 'parent') requireRule(!input.code, 'Select Administrator to use an administrator invitation code.')
            if (role === 'admin') {
              const code = process.env.ADMIN_SIGNUP_CODE
              requireRule(code && typeof input.code === 'string' &&
                timingSafeEqual(Buffer.from(tokenHash(input.code), 'hex'), Buffer.from(tokenHash(code), 'hex')), 'A valid staff invitation code is required.', 403)
            }
            account = makeUser(field(input.name, 'Name'), email, password, role)
            current.users.push(account)
          } else {
            const login = field(input.login ?? input.email, 'Email or username').toLowerCase()
            account = current.users.find(item => (!item.demo || item.demoManaged) &&
              (item.role === 'counselor' ? item.username === login : item.email === login))
            const calculated = passwordHash(password, account?.salt ?? 'absent')
            requireRule(account && timingSafeEqual(calculated, Buffer.from(account.hash, 'hex')), 'Email, username, or password is incorrect.', 401)
          }
        }
        current.sessions = (current.sessions ?? []).filter(item => item.until > now && item.hash !== hash)
        current.sessions.push({ hash: tokenHash(fresh), user: account.id, until: now + lifetime * 1000 })
        return dashboard(current, account)
      })
      response.setHeader('Set-Cookie', sessionCookie(fresh, lifetime))
      return json(response, 200, profile)
    }
    if (method === 'GET' && path === '/api/dashboard') {
      requireRule(user, 'Sign in to continue.', 401)
      return json(response, 200, dashboard(state, user))
    }
    if (method === 'POST' && path === '/api/logout') {
      await body(request)
      if (active) store.update(current => { current.sessions = current.sessions.filter(item => item.hash !== hash) })
      response.setHeader('Set-Cookie', sessionCookie('', 0))
      return json(response, 200, { ok: true })
    }
    if (method === 'POST' && path === '/api/action') {
      requireRule(user, 'Sign in to continue.', 401)
      const { action, ...input } = await body(request)
      const result = store.update(current => {
        requireRule(current.sessions.some(item => item.hash === hash && item.until > Date.now()), 'Sign in to continue.', 401)
        if (['counselor-create', 'counselor-update', 'counselor-delete'].includes(action)) {
          return manageCounselor(current, user, action, input)
        }
        return mutate(current, user, action, input)
      })
      const outcome = typeof result === 'string' ? { message: result } : result
      return json(response, 200, { ...outcome, dashboard: dashboard(store.load(), user) })
    }
    return json(response, 404, { error: 'Page not found.' })
  } catch (error) {
    if (!error.status) console.error(error)
    if (!response.headersSent) json(response, error.status || 500, { error: error.status ? error.message : 'The server could not complete the request.' })
  }
}
const server = secure
  ? createSecureServer({ cert: readFileSync(process.env.TLS_CERT), key: readFileSync(process.env.TLS_KEY) }, handle)
  : createServer(handle)
server.listen(Number(process.env.PORT || 3000), process.env.HOST || '127.0.0.1', () => {
  console.log(`Trailhead listening on ${secure ? 'HTTPS' : 'HTTP'} port ${server.address().port}`)
})
