import { Hono } from 'hono'
import { automaticRecipients } from '../lib/bookingContacts'
import { query, queryOne, execute } from '../lib/db'
import { DEFAULT_EMAIL_TEMPLATES, EmailTemplate, TemplateKey, readCloudTemplates, upsertCloudTemplate, writeCloudTemplates } from '../lib/cloudTemplates'
import { findCloudBooking, patchCloudBooking } from '../lib/cloudBookings'
import { sendTemplateEmail, verifySmtpConnection, SmtpConfig } from '../lib/mailer'
import { format } from 'date-fns'
import { nl } from 'date-fns/locale'
import { templateCategory } from '../../../shared/emailTemplates'
import { calculateStoredBookingTotal } from '../lib/bookingPricing'
import { publicAppUrl } from '../lib/appUrl'

type Bindings = {
  DB?: D1Database
  ENVIRONMENT: string
  SMTP_HOST?: string
  SMTP_PORT?: string
  SMTP_USER?: string
  SMTP_PASS?: string
  BREVO_API_KEY?: string
  SMTP_FROM?: string
  APP_URL?: string
  STORAGE?: R2Bucket
}

export const templatesRoutes = new Hono<{ Bindings: Bindings }>()

const REVIEW_URL = 'https://g.page/r/CSbMZNi7yTPAEBM/review'

interface BookingRow extends Record<string, unknown> {
  id: number
  feest_datum: string
  type_feest: string
  naam_organisator: string
  naam_partner1: string | null
  naam_partner2: string | null
  email: string
  locatie_naam: string | null
  is_aanvraag: number
  slug: string | null
  afgewezen_reden?: string | null
  status_voorschot?: number
  has_contract_pdf?: number
  has_billit_factuur_pdf?: number
}

const DEFAULT_TEMPLATES = DEFAULT_EMAIL_TEMPLATES

function getSmtpConfig(env: Bindings): SmtpConfig {
  return {
    host: env.SMTP_HOST || 'smtp.gmail.com',
    port: parseInt(env.SMTP_PORT || '587'),
    user: env.SMTP_USER || '',
    pass: env.BREVO_API_KEY || env.SMTP_PASS || '',
    from: env.SMTP_FROM || env.SMTP_USER || '',
    brevoApiKey: env.BREVO_API_KEY || env.SMTP_PASS || ''
  }
}

export async function ensureTemplates(env: {DB?: D1Database}) {
  if (!env.DB) return
  await execute(env, `
    CREATE TABLE IF NOT EXISTS email_templates (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      key TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      subject TEXT NOT NULL,
      body TEXT NOT NULL,
      category TEXT,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    )
  `)

  const columns = await query<{name:string}>(env, 'PRAGMA table_info(email_templates)')
  if (!columns.some(column => column.name === 'category')) {
    try { await execute(env, 'ALTER TABLE email_templates ADD COLUMN category TEXT') } catch (error) {
      if (!(await query<{name:string}>(env, 'PRAGMA table_info(email_templates)')).some(column => column.name === 'category')) throw error
    }
  }
  for (const [key, t] of Object.entries(DEFAULT_TEMPLATES)) {
    await execute(env, `
      INSERT OR IGNORE INTO email_templates (key, name, subject, body)
      VALUES (?, ?, ?, ?)
    `, [key, t.name, t.subject, t.body])
  }
  // Rename only the previous default label, preserving customised names and content.
  await execute(env, 'UPDATE email_templates SET name = ? WHERE key = ? AND name = ?', [DEFAULT_TEMPLATES.trouwfeest_jullie.name, 'trouwfeest_jullie', 'Trouwfeest – JULLIE'])
}

function formatDate(dateStr: string): string {
  try {
    return format(new Date(dateStr), 'EEEE d MMMM yyyy', { locale: nl })
  } catch {
    return dateStr
  }
}

function daysUntil(dateStr: string): number {
  const today = new Date(); today.setHours(0, 0, 0, 0)
  const target = new Date(dateStr); target.setHours(0, 0, 0, 0)
  return Math.round((target.getTime() - today.getTime()) / 86400000)
}

function displayName(b: BookingRow): string {
  if (b.naam_partner1 && b.naam_partner2) return `${b.naam_partner1.split(' ')[0]} & ${b.naam_partner2.split(' ')[0]}`
  return b.naam_organisator || 'klant'
}

export function renderTemplate(template: string, vars: Record<string, string>): string {
  return template.replace(/{{\s*([a-zA-Z0-9_]+)\s*}}/g, (_, key) => vars[key] ?? '{{' + key + '}}')
}

function bodyToHtml(body: string): string {
  return body
    .split('\n\n')
    .map(p => `<p style="margin:0 0 16px;line-height:1.65;color:#374151;">${p.replace(/\n/g, '<br>')}</p>`)
    .join('')
}
// Production D1 stores some booking settings separately to avoid the column limit.
// Read the available schema instead of assuming every optional column exists.
async function templateBookingSelectSql(env: Bindings): Promise<string> {
  const columns = new Set((await query<{ name: string }>(env, 'PRAGMA table_info(bookings)')).map(row => row.name))
  const receptionColumns = new Set((await query<{ name: string }>(env, 'PRAGMA table_info(booking_early_reception_settings)')).map(row => row.name))
  const meetingColumns = new Set((await query<{ name: string }>(env, 'PRAGMA table_info(wedding_meetings)')).map(row => row.name))
  const fields: Record<string, string> = {
    id: '0', feest_datum: "''", type_feest: "'Algemeen'", naam_organisator: "''",
    naam_partner1: 'NULL', naam_partner2: 'NULL', email: "''", locatie_naam: 'NULL',
    is_aanvraag: '0', slug: 'NULL', afgewezen_reden: 'NULL', status_voorschot: '0',
    basisprijs: '0', totaalprijs: '0', extra_prijzen: 'NULL', ceremonie_set: '0',
    digital_booth: '0', retro_booth: '0', draadloze_speaker: '0', karaoke: '0',
  }
  const projections = Object.entries(fields).map(([field, fallback]) =>
    columns.has(field) ? `bookings.${field}` : `${fallback} AS ${field}`)
  const legacyReception = columns.has('vroeger_aanwezig_receptie') ? 'bookings.vroeger_aanwezig_receptie' : 'NULL'
  const separateReception = receptionColumns.has('booking_id') && receptionColumns.has('early_reception')
    ? '(SELECT early_reception FROM booking_early_reception_settings ers WHERE ers.booking_id = bookings.id)'
    : 'NULL'
  projections.push(`COALESCE(${separateReception}, ${legacyReception}, 0) AS vroeger_aanwezig_receptie`)
  const meeting = meetingColumns.has('booking_id') && meetingColumns.has('meeting_at')
    ? '(SELECT meeting_at FROM wedding_meetings wm WHERE wm.booking_id = bookings.id)'
    : columns.has('wedding_meeting_at') ? 'bookings.wedding_meeting_at' : 'NULL'
  projections.push(`${meeting} AS wedding_meeting_at`)
  for (const [field, alias] of [['contract_pdf', 'has_contract_pdf'], ['billit_factuur_pdf', 'has_billit_factuur_pdf']]) {
    projections.push(columns.has(field)
      ? `CASE WHEN bookings.${field} IS NOT NULL AND bookings.${field} != '' THEN 1 ELSE 0 END AS ${alias}`
      : `0 AS ${alias}`)
  }
  return `SELECT ${projections.join(', ')} FROM bookings WHERE bookings.id = ?`
}

async function buildPreview(env: Bindings, requestUrl: string, key: string, bookingId: string, overrides?: { subject?: string; body?: string }) {
  await ensureTemplates(env)
  const template = !env.DB && env.STORAGE
    ? (await readCloudTemplates(env)).find(t => t.key === key)
    : await queryOne<EmailTemplate>(env, `SELECT * FROM email_templates WHERE key = ?`, [key])
  if (!template) throw new Error('Template niet gevonden')

  const booking = !env.DB && env.STORAGE
    ? await findCloudBooking(env, bookingId).then(raw => raw ? ({
        ...raw,
        has_contract_pdf: raw.contract_pdf ? 1 : 0,
        has_billit_factuur_pdf: raw.billit_factuur_pdf ? 1 : 0,
      } as unknown as BookingRow) : null)
    : await queryOne<BookingRow>(env, await templateBookingSelectSql(env), [bookingId])
  if (!booking) throw new Error('Boeking niet gevonden')

  const base = publicAppUrl(env, requestUrl)
  const vragenlijstLink = booking.slug ? `${base}/vragenlijst/${booking.slug}` : `${base}/formulier/${booking.id}`
  let prices: Record<string, unknown> = {}
  try { prices = JSON.parse(String(booking.extra_prijzen || '{}')) || {} } catch {}
  const formulaLabels: Record<string,string> = {avondfeest:'Avondfeest', receptie_avondfeest:'Receptie + avondfeest', ceremonie_receptie_avondfeest:'Ceremonie + receptie + avondfeest'}
  const total = calculateStoredBookingTotal(booking)
  const knownPrice = Number(booking.basisprijs) > 0
  const euro = (n: number) => new Intl.NumberFormat('nl-BE', {style:'currency', currency:'EUR'}).format(n)
  const date = new Date(booking.feest_datum)
  const validDate = !Number.isNaN(date.getTime())
  const meeting = new Date(String(booking.wedding_meeting_at || ''))
  const vars: Record<string, string> = {
    namen: displayName(booking),
    voornaam: (booking.naam_partner1 || booking.naam_organisator || '').trim().split(/\s+/)[0],
    feestdatum: validDate ? format(date, 'd MMMM yyyy', {locale:nl}) : '',
    weekdag: validDate ? format(date, 'EEEE', {locale:nl}) : '',
    formule: booking.type_feest === 'Trouw' ? formulaLabels[String(prices._trouw_formule)] || '' : booking.vroeger_aanwezig_receptie ? 'Vanaf receptie aanwezig' : 'Avondfeest',
    totaalprijs: knownPrice ? euro(total) : '',
    voorschot: euro(100),
    restbedrag: knownPrice ? euro(Math.max(0, total - (booking.status_voorschot ? 100 : 0))) : '',
    afspraakdatum: Number.isNaN(meeting.getTime()) ? '' : format(meeting, 'EEEE d MMMM yyyy HH:mm', {locale:nl}),
    naam: displayName(booking),
    feest_datum: formatDate(booking.feest_datum),
    type_feest: booking.type_feest || '',
    locatie: booking.locatie_naam || '',
    vragenlijst_link: vragenlijstLink,
    klantenpagina_link: `${base}/event/${booking.slug || booking.id}`,
    review_link: REVIEW_URL,
    dagen_tot_feest: String(daysUntil(booking.feest_datum)),
    afgewezen_reden: booking.afgewezen_reden || ''
  }

  const subject = renderTemplate(overrides?.subject ?? template.subject, vars)
  const plainTextBody = renderTemplate(overrides?.body ?? template.body, vars)
  // Keep the actual URL in the editable preview so it survives sending.
  const body = plainTextBody
  const escapeHtml = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  const linkedBody = escapeHtml(plainTextBody).split(escapeHtml(vars.klantenpagina_link)).join(
    '<a href="' + escapeHtml(vars.klantenpagina_link) + '" style="color:#007AFF;text-decoration:underline;">klantenpagina</a>'
  )
  const html = `<!DOCTYPE html><html lang="nl"><body style="margin:0;padding:0;background:#f5f5f7;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;"><table width="100%" cellpadding="0" cellspacing="0" style="padding:32px 16px;"><tr><td align="center"><table width="600" style="max-width:600px;width:100%;background:white;border-radius:18px;overflow:hidden;box-shadow:0 6px 24px rgba(0,0,0,.08);"><tr><td style="background:linear-gradient(135deg,#111827,#374151);padding:28px 32px;color:white;"><h1 style="margin:0;font-size:24px;">DJ Kwinten</h1><p style="margin:6px 0 0;color:rgba(255,255,255,.7);font-size:14px;">Boekingsbeheer</p></td></tr><tr><td style="padding:32px;">${bodyToHtml(linkedBody)}</td></tr><tr><td style="background:#f9fafb;padding:16px 32px;border-top:1px solid #e5e7eb;color:#9ca3af;font-size:11px;">Verstuurd door DJ Kwinten via DJ Manager</td></tr></table></td></tr></table></body></html>`

  const missing = [...new Set([...[(overrides?.subject ?? template.subject), (overrides?.body ?? template.body)].join('\n').matchAll(/{{\s*([a-zA-Z0-9_]+)\s*}}/g)].map(m=>m[1]).filter(key=>!vars[key]))]
  return { template, booking, missing, to: await automaticRecipients(env, booking), subject, body, plainTextBody, html }
}

templatesRoutes.get('/', async (c) => {
  if (!c.env.DB && c.env.STORAGE) {
    const templates = await readCloudTemplates(c.env)
    return c.json({ templates, storage: 'r2' })
  }
  await ensureTemplates(c.env)
  const templates = await query<EmailTemplate>(c.env, `SELECT * FROM email_templates ORDER BY id ASC`)
  return c.json({ templates })
})

function validTemplate(raw: unknown) {
  const data = raw as { name?: unknown; subject?: unknown; body?: unknown; category?: unknown }
  if (!data || typeof data.name !== 'string' || !data.name.trim() || data.name.length > 120 ||
      typeof data.subject !== 'string' || !data.subject.trim() || data.subject.length > 250 || /[\r\n]/.test(data.subject) ||
      typeof data.body !== 'string' || !data.body.trim() || data.body.length > 30000) return null
  return {name:data.name.trim(), subject:data.subject, body:data.body, category:typeof data.category === 'string' ? data.category : undefined}
}

templatesRoutes.post('/', async c => {
  const data = validTemplate(await c.req.json().catch(() => null))
  if (!data) return c.json({error:'Vul een geldige naam, onderwerp en tekst in.'},400)
  const key = 'custom_' + crypto.randomUUID().replace(/-/g,'')
  const category = templateCategory(key,data.category)
  if (!c.env.DB && c.env.STORAGE) await upsertCloudTemplate(c.env,key,{...data, category})
  else if (c.env.DB) {
    await ensureTemplates(c.env)
    await execute(c.env,'INSERT INTO email_templates (key,name,subject,body,category) VALUES (?,?,?,?,?)',[key,data.name,data.subject,data.body,category])
  } else return c.json({error:'Opslag niet beschikbaar.'},503)
  return c.json({success:true,key},201)
})

templatesRoutes.put('/:key', async c => {
  const key = c.req.param('key')
  const data = validTemplate(await c.req.json().catch(() => null))
  if (!data) return c.json({error:'Vul een geldige naam, onderwerp en tekst in.'},400)
  if (!c.env.DB && c.env.STORAGE) {
    const current = (await readCloudTemplates(c.env)).find(t => t.key === key)
    if (!current) return c.json({error:'Template niet gevonden.'},404)
    await upsertCloudTemplate(c.env,key,{...data,category:templateCategory(key,data.category || current.category)})
  } else if (c.env.DB) {
    await ensureTemplates(c.env)
    const result = await execute(c.env,'UPDATE email_templates SET name=?,subject=?,body=?,category=COALESCE(?,category),updated_at=datetime(\'now\') WHERE key=?',[data.name,data.subject,data.body,data.category ? templateCategory(key,data.category) : null,key])
    if (!result.changes) return c.json({error:'Template niet gevonden.'},404)
  } else return c.json({error:'Opslag niet beschikbaar.'},503)
  return c.json({success:true})
})

templatesRoutes.delete('/:key', async c => {
  const key = c.req.param('key')
  if (Object.prototype.hasOwnProperty.call(DEFAULT_TEMPLATES,key)) return c.json({error:'Een standaardtemplate kan niet verwijderd worden.'},400)
  if (!c.env.DB && c.env.STORAGE) {
    const templates = await readCloudTemplates(c.env)
    if (!templates.some(t=>t.key===key)) return c.json({error:'Template niet gevonden.'},404)
    await writeCloudTemplates(c.env,templates.filter(t=>t.key!==key))
  } else if(c.env.DB) {
    await ensureTemplates(c.env)
    const result=await execute(c.env,'DELETE FROM email_templates WHERE key=?',[key])
    if (!result.changes) return c.json({error:'Template niet gevonden.'},404)
  } else return c.json({error:'Opslag niet beschikbaar.'},503)
  return c.json({success:true})
})

templatesRoutes.post('/:key/preview/:bookingId', async (c) => {
  try {
    const data = await buildPreview(c.env, c.req.url, c.req.param('key'), c.req.param('bookingId'), await c.req.json().catch(() => ({})))
    return c.json({ to: data.to, subject: data.subject, body: data.body, html: data.html, template: data.template, missing: data.missing })
  } catch (e: any) {
    return c.json({ error: e.message }, 400)
  }
})

export async function recordTemplateSent(env: {DB?: D1Database; STORAGE?: R2Bucket}, key: string, bookingId: number) {
  if (key === 'voorschot_reminder') {
      const sentAt = new Date().toISOString()
      if (!env.DB && env.STORAGE) {
        await patchCloudBooking(env, bookingId, { voorschot_reminder_sent_at: sentAt })
      } else {
        await execute(env, `
          CREATE TABLE IF NOT EXISTS booking_email_reminders (
            booking_id INTEGER PRIMARY KEY,
            voorschot_reminder_sent_at TEXT NOT NULL,
            FOREIGN KEY (booking_id) REFERENCES bookings(id)
          )
        `)
        await execute(env, `
          INSERT INTO booking_email_reminders (booking_id, voorschot_reminder_sent_at)
          VALUES (?, datetime('now'))
          ON CONFLICT(booking_id) DO UPDATE SET voorschot_reminder_sent_at = datetime('now')
        `, [bookingId])
      }
    }

    const fieldByKey: Partial<Record<string, string>> = {
      vragenlijst_reminder: 'reminder_sent_at',
      feest_nadert: 'feest_herinnering_sent_at',
      review_request: 'review_sent_at',
      aanvraag_followup: 'aanvraag_reminder_sent_at'
    }
    const field = Object.prototype.hasOwnProperty.call(fieldByKey,key) ? fieldByKey[key] : undefined
    if (field) await execute(env, `UPDATE bookings SET ${field} = datetime('now') WHERE id = ?`, [bookingId])

}

templatesRoutes.post('/:key/send/:bookingId', async (c) => {
  try {
    const key = c.req.param('key') as TemplateKey
    const payload = await c.req.json<{ subject?: string; body?: string }>().catch(() => ({}))
    const data = await buildPreview(c.env, c.req.url, key, c.req.param('bookingId'), payload)
    if (!data.to) return c.json({ error: 'Geen e-mailadres voor deze boeking' }, 400)
    if (key === 'voorschot_reminder') {
      if (data.booking.status_voorschot) return c.json({ error: 'Het voorschot staat al als ontvangen geregistreerd.' }, 400)
      if (!data.booking.has_contract_pdf || !data.booking.has_billit_factuur_pdf) {
        return c.json({ error: 'De overeenkomst en voorschotfactuur moeten allebei op de klantenpagina staan.' }, 400)
      }
    }

    const cfg = getSmtpConfig(c.env)
    const ok = await verifySmtpConnection(cfg)
    if (!ok) return c.json({ error: 'E-mail service niet bereikbaar' }, 500)

    await sendTemplateEmail(cfg, data.to, data.subject, data.html, data.plainTextBody)

    await recordTemplateSent(c.env,key,data.booking.id)

    return c.json({ success: true, sent_to: data.to })
  } catch (e: any) {
    return c.json({ success: false, error: e.message }, 500)
  }
})
