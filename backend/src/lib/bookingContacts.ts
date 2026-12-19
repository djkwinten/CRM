import { normalizeEmail } from './gmailCommunication'
import { execute, queryOne } from './db'

export type ContactSettings = { second_name: string; second_email: string; second_phone: string; whatsapp_group: string; preferred_channel: 'email' | 'whatsapp1' | 'whatsapp2' | 'group'; auto_mail: 'primary' | 'both' | 'secondary' }
export const defaultContacts: ContactSettings = { second_name: '', second_email: '', second_phone: '', whatsapp_group: '', preferred_channel: 'email', auto_mail: 'primary' }
export async function ensureContacts(db: { DB?: D1Database }) {
  await execute(db, `CREATE TABLE IF NOT EXISTS booking_contacts (booking_id INTEGER PRIMARY KEY, second_name TEXT NOT NULL DEFAULT '', second_email TEXT NOT NULL DEFAULT '', second_phone TEXT NOT NULL DEFAULT '', whatsapp_group TEXT NOT NULL DEFAULT '', preferred_channel TEXT NOT NULL DEFAULT 'email', auto_mail TEXT NOT NULL DEFAULT 'primary')`)
}
export async function readContacts(env: { DB?: D1Database }, id: string | number): Promise<ContactSettings> {
  if (!env.DB) return { ...defaultContacts }
  await ensureContacts(env)
  const row = await queryOne<ContactSettings>(env, 'SELECT second_name, second_email, second_phone, whatsapp_group, preferred_channel, auto_mail FROM booking_contacts WHERE booking_id = ?', [id])
  return { ...defaultContacts, ...row }
}
export function validateContacts(body: unknown): ContactSettings {
  if (!body || typeof body !== 'object') throw new Error('Ongeldige contactgegevens.')
  const b = body as Record<string, unknown>
  const str = (k: keyof ContactSettings, max: number) => {
    const v = b[k] ?? ''
    if (typeof v !== 'string' || v.length > max || /[\r\n\x00]/.test(v)) throw new Error('Ongeldig veld: ' + k)
    return v.trim()
  }
  const second_email = str('second_email', 254).toLowerCase(), second_phone = str('second_phone', 40), whatsapp_group = str('whatsapp_group', 200)
  if (second_email && !normalizeEmail(second_email)) throw new Error('Ongeldig tweede e-mailadres.')
  if (second_phone && (!/^[+\d\s().-]+$/.test(second_phone) || second_phone.replace(/\D/g,'').length < 7)) throw new Error('Ongeldig tweede gsm-nummer.')
  if (whatsapp_group && !/^https:\/\/chat\.whatsapp\.com\/[A-Za-z0-9_-]+\/?$/.test(whatsapp_group)) throw new Error('Gebruik een geldige WhatsApp-groepsuitnodigingslink.')
  const preferred_channel = b.preferred_channel ?? 'email', auto_mail = b.auto_mail ?? 'primary'
  if (!['email','whatsapp1','whatsapp2','group'].includes(String(preferred_channel)) || !['primary','both','secondary'].includes(String(auto_mail))) throw new Error('Ongeldige communicatievoorkeur.')
  if (preferred_channel === 'group' && !whatsapp_group || preferred_channel === 'whatsapp2' && !second_phone) throw new Error('Vul de gegevens voor je voorkeurskanaal in.')
  if (auto_mail !== 'primary' && !second_email) throw new Error('Vul het tweede e-mailadres in voor deze mailvoorkeur.')
  return { second_name: str('second_name', 120), second_email, second_phone, whatsapp_group, preferred_channel: preferred_channel as ContactSettings['preferred_channel'], auto_mail: auto_mail as ContactSettings['auto_mail'] }
}
export function contactEmails(primary: unknown, secondary: unknown) {
  return [...new Set([normalizeEmail(primary), normalizeEmail(secondary)].filter(Boolean))]
}
export async function automaticRecipients(env: { DB?: D1Database }, booking: {id:number|string;email?:string|null}): Promise<string> {
  const settings = await readContacts(env, booking.id)
  const primary = normalizeEmail(booking.email), secondary = normalizeEmail(settings.second_email)
  const emails = settings.auto_mail === 'secondary' ? [secondary || primary] : settings.auto_mail === 'both' ? [primary,secondary] : [primary]
  return [...new Set(emails.filter(Boolean))].join(', ')
}
