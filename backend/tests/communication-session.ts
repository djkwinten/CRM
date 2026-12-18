import assert from 'node:assert/strict'
import Database from 'better-sqlite3'
import { communicationRoutes } from '../src/routes/communication'

class Statement {
  constructor(private db: Database.Database, private sql: string, private args: unknown[] = []) {}
  bind(...args: unknown[]) { return new Statement(this.db, this.sql, args) }
  syncRun() { const meta = this.db.prepare(this.sql).run(...this.args); return { success: true, meta } }
  async run() { return this.syncRun() }
  async first<T>() { return (this.db.prepare(this.sql).get(...this.args) as T | undefined) || null }
}
class MockD1 {
  constructor(private db: Database.Database) {}
  prepare(sql: string) { return new Statement(this.db, sql) }
  async batch(statements: Statement[]) { return this.db.transaction(() => statements.map(s => s.syncRun()))() }
}

const sqlite = new Database(':memory:')
const password = 'testing-long-password-1234567890'
const env = {
  DB: new MockD1(sqlite) as unknown as D1Database,
  GMAIL_COMMUNICATION_PASSWORD: password,
  GMAIL_CLIENT_ID: 'test',
  GMAIL_CLIENT_SECRET: 'test',
  GMAIL_COMMUNICATION_REFRESH_TOKEN: 'test',
}
const origin = 'https://crm.test'
type Jar = Map<string, string>
const jar: Jar = new Map()
const cookieString = (cookies: Jar) => [...cookies].map(([key, value]) => key + '=' + value).join('; ')
function readCookies(response: Response, cookies: Jar) {
  for (const header of response.headers.getSetCookie()) {
    const pair = header.split(';')[0]
    const eq = pair.indexOf('=')
    const key = pair.slice(0, eq), value = pair.slice(eq + 1)
    if (!value || /max-age=0/i.test(header)) cookies.delete(key); else cookies.set(key, value)
  }
}
async function request(path: string, cookies: Jar, body?: unknown, overrides?: Record<string, string>, bindings = env) {
  const response = await communicationRoutes.request(origin + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { Cookie: cookieString(cookies), ...(body === undefined ? {} : { 'Content-Type': 'application/json', Origin: origin, 'X-CRM-Communication': '1' }), ...overrides },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  }, bindings)
  readCookies(response, cookies)
  return response
}
const register = (cookies: Jar) => request('/session/register', cookies, { password, pin: '0123' })
const status = async (cookies: Jar, bindings = env) => (await request('/session/status', cookies, undefined, undefined, bindings)).json()

assert.deepEqual(await status(jar), { trusted: false, unlocked: false })
assert.equal((await request('/0/messages', jar)).status, 401)
assert.equal((await request('/session/unlock', jar, { pin: '0123' })).status, 401)
assert.equal((await request('/session/register', jar, { password: 'wrong', pin: '0123' })).status, 401)
assert.equal((await request('/session/register', jar, { password, pin: '0123' }, { Origin: 'https://other.invalid' })).status, 403)
assert.equal((await request('/session/register', jar, { password, pin: '0123' }, { 'X-CRM-Communication': '' })).status, 403)

const response = await register(jar)
assert.equal(response.status, 200)
assert.equal(jar.size, 2)
for (const header of response.headers.getSetCookie()) {
  assert.match(header, /HttpOnly/i)
  assert.match(header, /Secure/i)
  assert.match(header, /SameSite=Strict/i)
  assert.match(header, /Path=\//i)
}
assert.deepEqual(await status(jar), { trusted: true, unlocked: true })
assert.equal((await request('/0/messages', jar)).status, 404) // valid session past auth, invalid booking
assert.equal((await request('/0/send', jar, {}, { Origin: 'https://other.invalid' })).status, 403)
const saved = new Map(jar)
assert.equal((await request('/session/lock', jar, {})).status, 200)
assert.deepEqual(await status(jar), { trusted: true, unlocked: false })
assert.equal((await request('/0/messages', saved)).status, 401) // stolen previous session is revoked
assert.equal((await request('/session/unlock', jar, { pin: '0123' })).status, 200)
assert.deepEqual(await status(jar), { trusted: true, unlocked: true })

// Closing a browser drops its session cookie; PIN unlock works on remaining device cookie.
jar.delete('__Host-crm-communication-session')
assert.deepEqual(await status(jar), { trusted: true, unlocked: false })
assert.equal((await request('/session/unlock', jar, { pin: '0123' })).status, 200)
await request('/session/lock', jar, {})
const stolenDevice = new Map(jar)
for (let i = 1; i <= 5; i++) {
  const failed = await request('/session/unlock', jar, { pin: '9999' })
  assert.equal(failed.status, 401)
  const data = await failed.json() as { trusted: boolean }
  assert.equal(data.trusted, i < 5)
}
assert.deepEqual(await status(jar), { trusted: false, unlocked: false })
assert.equal((await request('/session/unlock', stolenDevice, { pin: '0123' })).status, 401)
assert.equal((await register(jar)).status, 200)
const second = new Map<string,string>()
assert.equal((await register(second)).status, 200)
await request('/session/forget', jar, {})
assert.deepEqual(await status(jar), { trusted: false, unlocked: false })
assert.deepEqual(await status(second), { trusted: true, unlocked: true })

// Expiry is server-side; cookie lifetime alone is not trusted.
sqlite.prepare('UPDATE gmail_communication_devices SET session_expires = 0').run()
assert.deepEqual(await status(second), { trusted: true, unlocked: false })
assert.equal((await request('/session/unlock', second, { pin: '0123' })).status, 200)
const rotated = { ...env, GMAIL_COMMUNICATION_PASSWORD: 'rotated-testing-password-1234567890' }
assert.deepEqual(await status(new Map(second), rotated), { trusted: false, unlocked: false })
sqlite.prepare('UPDATE gmail_communication_devices SET device_expires = 0').run()
assert.deepEqual(await status(second), { trusted: false, unlocked: false })
sqlite.close()
console.log('Trusted device PIN tests passed: registration, CSRF, cookie security, lock, replay, five attempts, expiry, rotation')
