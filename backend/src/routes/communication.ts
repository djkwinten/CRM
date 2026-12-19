import { Hono } from 'hono'
import { recordTemplateSent } from './templates'
import { contactEmails, readContacts } from '../lib/bookingContacts'
import { buildMail, gmailQuery, header, isSent, matchesContact, messageText, normalizeEmail, passwordMatches, type GmailMessage, type MailAttachment } from '../lib/gmailCommunication'

import { communicationSessionRoutes, hasCommunicationSession, type CommunicationBindings as Bindings } from '../lib/communicationSession'

export const communicationRoutes = new Hono<{ Bindings: Bindings }>()
const API = 'https://gmail.googleapis.com/gmail/v1/users/me'

class MailError extends Error {
  code: number
  constructor(message: string, code = 502) { super(message); this.code = code }
}

communicationRoutes.use('*', async (c, next) => {
  c.header('Cache-Control', 'no-store, private')
  const expected = c.env.GMAIL_COMMUNICATION_PASSWORD || ''
  if (expected.length < 24 || !c.env.GMAIL_COMMUNICATION_REFRESH_TOKEN || !c.env.GMAIL_CLIENT_ID || !c.env.GMAIL_CLIENT_SECRET) {
    return c.json({ error: 'De beveiligde Gmail-koppeling is nog niet ingesteld.' }, 503)
  }
  const origin = c.req.header('Origin')
  if (origin && origin !== new URL(c.req.url).origin) return c.json({ error: 'Ongeldige herkomst.' }, 403)
  await next()
})

communicationRoutes.route('/session', communicationSessionRoutes)

communicationRoutes.use('*', async (c, next) => {
  const authorization = c.req.header('Authorization') || ''
  const expected = c.env.GMAIL_COMMUNICATION_PASSWORD || ''
  const legacy = authorization.startsWith('Bearer ') && await passwordMatches(authorization.slice(7), expected)
  if (!legacy) {
    if (!await hasCommunicationSession(c)) return c.json({ error: 'Meld je aan om Gmail te openen.' }, 401)
    if (c.req.method !== 'GET' && (c.req.header('Origin') !== new URL(c.req.url).origin || c.req.header('X-CRM-Communication') !== '1')) {
      return c.json({ error: 'Ongeldige herkomst.' }, 403)
    }
  }
  await next()
})

async function bookingContact(env: Bindings, value: string): Promise<string[]> {
  if (!env.DB) throw new MailError('Database niet beschikbaar.', 503)
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value)) || Number(value) < 1) throw new MailError('Boeking niet gevonden.', 404)
  const booking = await env.DB.prepare('SELECT email FROM bookings WHERE id = ?').bind(Number(value)).first<{ email?: string }>()
  if (!booking) throw new MailError('Boeking niet gevonden.', 404)
  const settings = await readContacts(env, value)
  const contacts = contactEmails(booking.email, settings.second_email)
  if (!contacts.length) throw new MailError('Deze boeking heeft geen geldig e-mailadres.', 400)
  if (contacts.includes(normalizeEmail(env.GMAIL_ACCOUNT || 'djkwinten@gmail.com'))) throw new MailError('Het klantadres mag niet je eigen Gmail-adres zijn.', 400)
  return contacts
}
async function gmail<T>(token: string, path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(API + path, { ...init, headers: { Authorization: 'Bearer ' + token, Accept: 'application/json', ...(init?.body ? { 'Content-Type': 'application/json' } : {}) } })
  if (!res.ok) throw new MailError('Gmail kon de aanvraag niet verwerken (' + res.status + ').')
  return await res.json() as T
}
async function getAccess(env: Bindings): Promise<{ token: string; account: string }> {
  const res = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({
    client_id: env.GMAIL_CLIENT_ID || '', client_secret: env.GMAIL_CLIENT_SECRET || '',
    refresh_token: env.GMAIL_COMMUNICATION_REFRESH_TOKEN || '', grant_type: 'refresh_token'
  }) })
  const data = await res.json() as { access_token?: string }
  if (!res.ok || !data.access_token) throw new MailError('Gmail-toestemming kon niet worden vernieuwd. Controleer de nieuwe token.')
  const account = normalizeEmail(env.GMAIL_ACCOUNT || 'djkwinten@gmail.com')
  const profile = await gmail<{ emailAddress?: string }>(data.access_token, '/profile')
  if (!account || normalizeEmail(profile.emailAddress) !== account) throw new MailError('Het gekoppelde Gmail-account komt niet overeen.')
  return { token: data.access_token, account }
}
function messageId(value: unknown): string {
  if (typeof value !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(value)) throw new MailError('Ongeldig bericht.', 400)
  return value
}
async function fetchMessage(token: string, id: string, format: 'full' | 'metadata'): Promise<GmailMessage> {
  return gmail<GmailMessage>(token, '/messages/' + messageId(id) + '?format=' + format)
}

communicationRoutes.get('/:id/messages', async c => {
  try {
    const contacts = await bookingContact(c.env, c.req.param('id'))
    const { token } = await getAccess(c.env)
    const params = new URLSearchParams({ q: '{' + contacts.map(email => gmailQuery(email).split(' -in:drafts')[0].slice(1,-1)).join(' ') + '} -in:drafts -in:trash -in:spam', maxResults: '12' })
    const page = c.req.query('page')
    if (page) {
      if (page.length > 1000) throw new MailError('Ongeldige pagina.', 400)
      params.set('pageToken', page)
    }
    const list = await gmail<{ messages?: { id: string }[]; nextPageToken?: string }>(token, '/messages?' + params)
    const result = []
    // Keep requests below Workers Free subrequest limits: at most 27 per page.
    for (const entry of list.messages || []) {
      const metadata = await fetchMessage(token, entry.id, 'metadata')
      if (!contacts.some(contact => matchesContact(metadata, contact))) continue
      const full = await fetchMessage(token, entry.id, 'full')
      if (!contacts.some(contact => matchesContact(full, contact))) continue
      result.push({
        id: full.id, threadId: full.threadId || '', sent: isSent(full),
        from: header(full, 'From'), to: header(full, 'To'), subject: header(full, 'Subject') || '(geen onderwerp)',
        date: Number(full.internalDate || 0), body: messageText(full),
        canReply: !!(full.threadId && header(full, 'Message-ID'))
      })
    }
    result.sort((a, b) => b.date - a.date)
    return c.json({ messages: result, nextPage: list.nextPageToken || null, contact: contacts[0], contacts })
  } catch (error) {
    return c.json({ error: error instanceof MailError ? error.message : 'Gmail ophalen is mislukt.' }, { status: (error instanceof MailError ? error.code : 502) as 400 | 404 | 502 | 503 })
  }
})

// Only resolve attachments from the booking on the server; never accept arbitrary file contents/IDs from other bookings.
async function bookingAttachments(env: Bindings, bookingId: string, value: unknown): Promise<MailAttachment[]> {
  if (value === undefined) return []
  if (!Array.isArray(value) || value.length > 10 || value.some(v=>typeof v!=='string') || !env.DB) throw new MailError('Ongeldige bijlagen.',400)
  const files:MailAttachment[] = []
  let total = 0
  for (const key of new Set<string>(value)) {
    let file: {name:string;type:string;base64:string}|null
    if (key === 'contract' || key === 'factuur') {
      const col = key === 'contract' ? 'contract_pdf' : 'billit_factuur_pdf'
      const name = key === 'contract' ? "'Overeenkomst.pdf'" : "COALESCE(NULLIF(billit_factuur_naam,''),'Voorschotfactuur.pdf')"
      file = await env.DB.prepare('SELECT '+name+" AS name, 'application/pdf' AS type, "+col+' AS base64 FROM bookings WHERE id=?').bind(bookingId).first<MailAttachment>()
    } else if (/^file:\d+$/.test(key)) {
      file = await env.DB.prepare("SELECT name, COALESCE(type,'application/octet-stream') AS type, data_base64 AS base64 FROM booking_files WHERE id=? AND booking_id=? AND visible_to_customer=1").bind(Number(key.slice(5)),bookingId).first<MailAttachment>()
    } else throw new MailError('Ongeldige bijlage.',400)
    if (!file?.base64) throw new MailError('Bijlage niet gevonden in deze boeking.',400)
    const base64 = file.base64.replace(/^data:[^,]*;base64,/,'').replace(/\s/g,'')
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(base64) || base64.length%4!==0) throw new MailError('Bijlage bevat geen geldig bestand.',400)
    total += base64.length
    if (total > 10*1024*1024) throw new MailError('De bijlagen zijn samen te groot (maximaal ongeveer 7,5 MB).',400)
    files.push({...file,base64})
  }
  return files
}

communicationRoutes.post('/:id/send', async c => {
  try {
    const contacts = await bookingContact(c.env, c.req.param('id'))
    const body = await c.req.json().catch(() => null) as { body?: unknown; subject?: unknown; replyId?: unknown; contact?: unknown; attachments?: unknown; templateKey?: unknown } | null
    const targets = typeof body?.contact === 'string' ? [...new Set(body.contact.split(',').map(v => v.trim()))] : []
    if (!body || !targets.length || targets.some(v => !contacts.includes(v))) throw new MailError('Het e-mailadres is gewijzigd. Vernieuw eerst de communicatie.', 400)
    if (typeof body.body !== 'string' || !body.body.trim() || body.body.length > 30000) throw new MailError('Vul een bericht in (maximaal 30.000 tekens).', 400)
    const key = typeof body.templateKey === 'string' && !body.replyId ? body.templateKey : ''
    if (key === 'voorschot_reminder') {
      const row = await c.env.DB?.prepare("SELECT status_voorschot, CASE WHEN contract_pdf IS NOT NULL AND contract_pdf != '' THEN 1 ELSE 0 END AS contract_ready, CASE WHEN billit_factuur_pdf IS NOT NULL AND billit_factuur_pdf != '' THEN 1 ELSE 0 END AS invoice_ready FROM bookings WHERE id=?").bind(c.req.param('id')).first<{status_voorschot:number;contract_ready:number;invoice_ready:number}>()
      if (!row || row.status_voorschot || !row.contract_ready || !row.invoice_ready) throw new MailError('Controleer of het voorschot nog openstaat en beide documenten op de klantenpagina staan.',400)
    }
    const attachments = await bookingAttachments(c.env,c.req.param('id'),body.attachments)
    const { token, account } = await getAccess(c.env)
    let original: GmailMessage | undefined
    let subject = typeof body.subject === 'string' ? body.subject.trim() : ''
    if (body.replyId) {
      original = await fetchMessage(token, messageId(body.replyId), 'metadata')
      if (!contacts.some(contact => matchesContact(original!, contact))) throw new MailError('Dit bericht hoort niet bij deze klant.', 400)
      subject = header(original, 'Subject').replace(/^(re:\s*)+/i, '')
      subject = 'Re: ' + subject
    }
    if (!subject.trim() || subject.length > 250 || /[\r\n]/.test(subject)) throw new MailError('Vul een geldig onderwerp in (maximaal 250 tekens).', 400)
    const payload = buildMail(account, targets.join(', '), subject, body.body.trim(), original, attachments)
    const result = await gmail<{ id?: string }>(token, '/messages/send', { method: 'POST', body: JSON.stringify(payload) })
    if (!result.id) throw new MailError('Gmail heeft geen bevestiging van verzending teruggestuurd. Controleer Verzonden voordat je opnieuw verstuurt.')
    let warning: string | undefined
    if (key) { try { await recordTemplateSent(c.env,key,Number(c.req.param('id'))) } catch { warning = 'E-mail verzonden, maar de herinneringsstatus kon niet worden bijgewerkt.' } }
    return c.json({ success: true, id: result.id, warning })
  } catch (error) {
    return c.json({ error: error instanceof MailError ? error.message : 'Verzending niet bevestigd. Controleer Verzonden voordat je opnieuw probeert.' }, { status: (error instanceof MailError ? error.code : 502) as 400 | 404 | 502 | 503 })
  }
})
