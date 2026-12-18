import { Hono, type Context } from 'hono'
import { getCookie, setCookie, deleteCookie } from 'hono/cookie'
import { passwordMatches } from './gmailCommunication'

export type CommunicationBindings = {
  DB?: D1Database
  GMAIL_CLIENT_ID?: string
  GMAIL_CLIENT_SECRET?: string
  GMAIL_COMMUNICATION_REFRESH_TOKEN?: string
  GMAIL_COMMUNICATION_PASSWORD?: string
  GMAIL_ACCOUNT?: string
}
type C = Context<{ Bindings: CommunicationBindings }>
const DEVICE = '__Host-crm-communication-device'
const SESSION = '__Host-crm-communication-session'
const DEVICE_AGE = 30 * 24 * 60 * 60
const SESSION_AGE = 12 * 60 * 60
const MAX_ATTEMPTS = 5
const cookie = { secure: true, httpOnly: true, sameSite: 'Strict' as const, path: '/' }
const now = () => Math.floor(Date.now() / 1000)
const tokenPattern = /^[a-f0-9]{64}$/

function randomToken() {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2, '0')).join('')
}
async function digest(secret: string, value: string) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(value))
  return Array.from(new Uint8Array(mac), b => b.toString(16).padStart(2, '0')).join('')
}
async function deviceId(c: C) {
  const token = getCookie(c, DEVICE) || ''
  return tokenPattern.test(token) ? digest(c.env.GMAIL_COMMUNICATION_PASSWORD!, 'device:' + token) : ''
}
async function sessionId(c: C) {
  const token = getCookie(c, SESSION) || ''
  return tokenPattern.test(token) ? digest(c.env.GMAIL_COMMUNICATION_PASSWORD!, 'session:' + token) : ''
}
function clearSession(c: C) { deleteCookie(c, SESSION, cookie) }
function clearDevice(c: C) { deleteCookie(c, DEVICE, cookie); clearSession(c) }

async function ensureTable(db: D1Database) {
  await db.prepare(`CREATE TABLE IF NOT EXISTS gmail_communication_devices (
    device_id TEXT PRIMARY KEY,
    pin_mac TEXT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    device_expires INTEGER NOT NULL,
    session_id TEXT,
    session_expires INTEGER NOT NULL DEFAULT 0
  )`).run()
}
type Device = { pin_mac: string; attempts: number; device_expires: number; session_id: string | null; session_expires: number }
async function readDevice(db: D1Database, id: string): Promise<Device | null> {
  if (!id) return null
  return db.prepare('SELECT pin_mac, attempts, device_expires, session_id, session_expires FROM gmail_communication_devices WHERE device_id = ? AND device_expires > ? AND attempts < ?')
    .bind(id, now(), MAX_ATTEMPTS).first<Device>()
}

// Cookie tokens are random, HttpOnly and scoped to the exact HTTPS host.
// The PIN is never accepted on an unregistered device.
export async function hasCommunicationSession(c: C): Promise<boolean> {
  if (!c.env.DB || !c.env.GMAIL_COMMUNICATION_PASSWORD || c.env.GMAIL_COMMUNICATION_PASSWORD.length < 24) return false
  const [id, session] = await Promise.all([deviceId(c), sessionId(c)])
  if (!id || !session) return false
  await ensureTable(c.env.DB)
  const d = await readDevice(c.env.DB, id)
  return !!d && d.session_expires > now() && await passwordMatches(session, d.session_id || '')
}

export const communicationSessionRoutes = new Hono<{ Bindings: CommunicationBindings }>()
communicationSessionRoutes.use('*', async (c, next) => {
  if (!c.env.DB) return c.json({ error: 'Database niet beschikbaar.' }, 503)
  // Cookie-authenticated state changes must come from the CRM itself, not another site.
  if (c.req.method !== 'GET' && (c.req.header('Origin') !== new URL(c.req.url).origin || c.req.header('X-CRM-Communication') !== '1')) {
    return c.json({ error: 'Ongeldige herkomst.' }, 403)
  }
  await ensureTable(c.env.DB)
  await next()
})

communicationSessionRoutes.get('/status', async c => {
  const id = await deviceId(c)
  const d = await readDevice(c.env.DB!, id)
  if (!d) { clearDevice(c); return c.json({ trusted: false, unlocked: false }) }
  return c.json({ trusted: true, unlocked: await hasCommunicationSession(c) })
})

communicationSessionRoutes.post('/register', async c => {
  const body = await c.req.json().catch(() => null) as { password?: unknown; pin?: unknown } | null
  const expected = c.env.GMAIL_COMMUNICATION_PASSWORD || ''
  if (typeof body?.password !== 'string' || !await passwordMatches(body.password, expected)) {
    return c.json({ error: 'Onjuist communicatie-wachtwoord.' }, 401)
  }
  if (typeof body.pin !== 'string' || !/^\d{4}$/.test(body.pin)) {
    return c.json({ error: 'Kies een code van vier cijfers.' }, 400)
  }
  const db = c.env.DB!
  const old = await deviceId(c)
  const device = randomToken(), session = randomToken()
  const id = await digest(expected, 'device:' + device)
  const pinMac = await digest(expected, 'pin:' + id + ':' + body.pin)
  const sessionMac = await digest(expected, 'session:' + session)
  const time = now()
  const statements = [
    db.prepare('DELETE FROM gmail_communication_devices WHERE device_expires <= ? OR attempts >= ?').bind(time, MAX_ATTEMPTS),
    db.prepare('INSERT INTO gmail_communication_devices (device_id, pin_mac, attempts, device_expires, session_id, session_expires) VALUES (?, ?, 0, ?, ?, ?)')
      .bind(id, pinMac, time + DEVICE_AGE, sessionMac, time + SESSION_AGE)
  ]
  if (old) statements.push(db.prepare('DELETE FROM gmail_communication_devices WHERE device_id = ?').bind(old))
  await db.batch(statements)
  setCookie(c, DEVICE, device, { ...cookie, maxAge: DEVICE_AGE })
  setCookie(c, SESSION, session, cookie)
  return c.json({ trusted: true, unlocked: true })
})

communicationSessionRoutes.post('/unlock', async c => {
  const body = await c.req.json().catch(() => null) as { pin?: unknown } | null
  if (typeof body?.pin !== 'string' || !/^\d{4}$/.test(body.pin)) return c.json({ error: 'Vul vier cijfers in.' }, 400)
  const db = c.env.DB!, id = await deviceId(c)
  if (!id) { clearDevice(c); return c.json({ trusted: false, error: 'Meld dit apparaat opnieuw aan met je wachtwoord.' }, 401) }
  if (await hasCommunicationSession(c)) return c.json({ trusted: true, unlocked: true })
  // Reserve each attempt atomically before verifying; concurrent requests cannot bypass five attempts.
  // An old browser session that was closed without locking is revoked when a new PIN attempt starts.
  const row = await db.prepare(`UPDATE gmail_communication_devices SET attempts = attempts + 1, session_id = NULL, session_expires = 0
    WHERE device_id = ? AND device_expires > ? AND attempts < ?
    RETURNING pin_mac, attempts`).bind(id, now(), MAX_ATTEMPTS).first<{ pin_mac: string; attempts: number }>()
  if (!row) {
    clearDevice(c)
    return c.json({ trusted: false, error: 'Meld dit apparaat opnieuw aan met je wachtwoord.' }, 401)
  }
  const pinMac = await digest(c.env.GMAIL_COMMUNICATION_PASSWORD!, 'pin:' + id + ':' + body.pin)
  if (!await passwordMatches(pinMac, row.pin_mac)) {
    const remaining = MAX_ATTEMPTS - row.attempts
    if (remaining <= 0) {
      await db.prepare('DELETE FROM gmail_communication_devices WHERE device_id = ?').bind(id).run()
      clearDevice(c)
      return c.json({ trusted: false, error: 'Vijf verkeerde pogingen. Meld opnieuw aan met je wachtwoord.' }, 401)
    }
    clearSession(c)
    return c.json({ trusted: true, error: 'Onjuiste PIN. Nog ' + remaining + ' poging(en).' }, 401)
  }
  const session = randomToken()
  const sessionMac = await digest(c.env.GMAIL_COMMUNICATION_PASSWORD!, 'session:' + session)
  // Do not allow a concurrent failed attempt or device revocation to be overwritten.
  const result = await db.prepare('UPDATE gmail_communication_devices SET attempts = 0, session_id = ?, session_expires = ? WHERE device_id = ? AND attempts = ? AND device_expires > ?')
    .bind(sessionMac, now() + SESSION_AGE, id, row.attempts, now()).run()
  if (!result.meta.changes) return c.json({ error: 'De aanmelding is gewijzigd. Probeer opnieuw.' }, 409)
  setCookie(c, SESSION, session, cookie)
  return c.json({ trusted: true, unlocked: true })
})

communicationSessionRoutes.post('/lock', async c => {
  const id = await deviceId(c), session = await sessionId(c)
  if (id && session) await c.env.DB!.prepare('UPDATE gmail_communication_devices SET session_id = NULL, session_expires = 0 WHERE device_id = ? AND session_id = ?').bind(id, session).run()
  clearSession(c)
  return c.json({ trusted: !!await readDevice(c.env.DB!, id), unlocked: false })
})

communicationSessionRoutes.post('/forget', async c => {
  const id = await deviceId(c)
  if (id) await c.env.DB!.prepare('DELETE FROM gmail_communication_devices WHERE device_id = ?').bind(id).run()
  clearDevice(c)
  return c.json({ trusted: false, unlocked: false })
})
