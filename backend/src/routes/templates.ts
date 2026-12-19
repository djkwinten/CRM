import { Hono } from 'hono'
import { automaticRecipients } from '../lib/bookingContacts'
import { query, queryOne, execute } from '../lib/db'
import { DEFAULT_EMAIL_TEMPLATES, EmailTemplate, TemplateKey, readCloudTemplates, upsertCloudTemplate } from '../lib/cloudTemplates'
import { findCloudBooking, patchCloudBooking } from '../lib/cloudBookings'
import { sendTemplateEmail, verifySmtpConnection, SmtpConfig } from '../lib/mailer'
import { format } from 'date-fns'
import { nl } from 'date-fns/locale'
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

interface BookingRow {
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

async function ensureTemplates(env: Bindings) {
  await execute(env, `
    CREATE TABLE IF NOT EXISTS email_templates (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      key TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      subject TEXT NOT NULL,
      body TEXT NOT NULL,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    )
  `)

  for (const [key, t] of Object.entries(DEFAULT_TEMPLATES)) {
    await execute(env, `
      INSERT OR IGNORE INTO email_templates (key, name, subject, body)
      VALUES (?, ?, ?, ?)
    `, [key, t.name, t.subject, t.body])
  }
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

function renderTemplate(template: string, vars: Record<string, string>): string {
  return template.replace(/{{\s*([a-zA-Z0-9_]+)\s*}}/g, (_, key) => vars[key] ?? '')
}

function bodyToHtml(body: string): string {
  return body
    .split('\n\n')
    .map(p => `<p style="margin:0 0 16px;line-height:1.65;color:#374151;">${p.replace(/\n/g, '<br>')}</p>`)
    .join('')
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
    : await queryOne<BookingRow>(env, `
      SELECT id, feest_datum, type_feest, naam_organisator, naam_partner1, naam_partner2, email,
             locatie_naam, is_aanvraag, slug, afgewezen_reden, status_voorschot,
             CASE WHEN contract_pdf IS NOT NULL AND contract_pdf != '' THEN 1 ELSE 0 END AS has_contract_pdf,
             CASE WHEN billit_factuur_pdf IS NOT NULL AND billit_factuur_pdf != '' THEN 1 ELSE 0 END AS has_billit_factuur_pdf
      FROM bookings WHERE id = ?
    `, [bookingId])
  if (!booking) throw new Error('Boeking niet gevonden')

  const base = publicAppUrl(env, requestUrl)
  const vragenlijstLink = booking.slug ? `${base}/vragenlijst/${booking.slug}` : `${base}/formulier/${booking.id}`
  const vars: Record<string, string> = {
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
  // Toon in de preview enkel het korte label; de HTML-mail maakt er een echte link van.
  const body = plainTextBody.split(vars.klantenpagina_link).join('klantenpagina')
  const linkedBody = plainTextBody.split(vars.klantenpagina_link).join(
    '<a href="' + vars.klantenpagina_link + '" style="color:#007AFF;text-decoration:underline;">klantenpagina</a>'
  )
  const html = `<!DOCTYPE html><html lang="nl"><body style="margin:0;padding:0;background:#f5f5f7;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;"><table width="100%" cellpadding="0" cellspacing="0" style="padding:32px 16px;"><tr><td align="center"><table width="600" style="max-width:600px;width:100%;background:white;border-radius:18px;overflow:hidden;box-shadow:0 6px 24px rgba(0,0,0,.08);"><tr><td style="background:linear-gradient(135deg,#111827,#374151);padding:28px 32px;color:white;"><h1 style="margin:0;font-size:24px;">DJ Kwinten</h1><p style="margin:6px 0 0;color:rgba(255,255,255,.7);font-size:14px;">Boekingsbeheer</p></td></tr><tr><td style="padding:32px;">${bodyToHtml(linkedBody)}</td></tr><tr><td style="background:#f9fafb;padding:16px 32px;border-top:1px solid #e5e7eb;color:#9ca3af;font-size:11px;">Verstuurd door DJ Kwinten via DJ Manager</td></tr></table></td></tr></table></body></html>`

  return { template, booking, to: await automaticRecipients(env, booking), subject, body, plainTextBody, html }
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

templatesRoutes.put('/:key', async (c) => {
  const key = c.req.param('key')
  const body = await c.req.json<{ subject: string; body: string; name?: string }>()
  if (!c.env.DB && c.env.STORAGE) {
    await upsertCloudTemplate(c.env, key, body)
    return c.json({ success: true, storage: 'r2' })
  }
  await ensureTemplates(c.env)
  await execute(c.env, `
    UPDATE email_templates SET name = COALESCE(?, name), subject = ?, body = ?, updated_at = datetime('now')
    WHERE key = ?
  `, [body.name || null, body.subject, body.body, key])
  return c.json({ success: true })
})

templatesRoutes.post('/:key/preview/:bookingId', async (c) => {
  try {
    const data = await buildPreview(c.env, c.req.url, c.req.param('key'), c.req.param('bookingId'), await c.req.json().catch(() => ({})))
    return c.json({ to: data.to, subject: data.subject, body: data.body, html: data.html, template: data.template })
  } catch (e: any) {
    return c.json({ error: e.message }, 400)
  }
})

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

    if (key === 'voorschot_reminder') {
      const sentAt = new Date().toISOString()
      if (!c.env.DB && c.env.STORAGE) {
        await patchCloudBooking(c.env, data.booking.id, { voorschot_reminder_sent_at: sentAt })
      } else {
        await execute(c.env, `
          CREATE TABLE IF NOT EXISTS booking_email_reminders (
            booking_id INTEGER PRIMARY KEY,
            voorschot_reminder_sent_at TEXT NOT NULL,
            FOREIGN KEY (booking_id) REFERENCES bookings(id)
          )
        `)
        await execute(c.env, `
          INSERT INTO booking_email_reminders (booking_id, voorschot_reminder_sent_at)
          VALUES (?, datetime('now'))
          ON CONFLICT(booking_id) DO UPDATE SET voorschot_reminder_sent_at = datetime('now')
        `, [data.booking.id])
      }
    }

    const fieldByKey: Partial<Record<TemplateKey, string>> = {
      vragenlijst_reminder: 'reminder_sent_at',
      feest_nadert: 'feest_herinnering_sent_at',
      review_request: 'review_sent_at',
      aanvraag_followup: 'aanvraag_reminder_sent_at'
    }
    const field = fieldByKey[key]
    if (field) await execute(c.env, `UPDATE bookings SET ${field} = datetime('now') WHERE id = ?`, [data.booking.id])

    return c.json({ success: true, sent_to: data.to })
  } catch (e: any) {
    return c.json({ success: false, error: e.message }, 500)
  }
})
