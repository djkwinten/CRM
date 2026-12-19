import { Hono } from 'hono'
import { hasCommunicationSession, type CommunicationBindings } from '../lib/communicationSession'
import { readContacts, validateContacts } from '../lib/bookingContacts'
import { queryOne, execute } from '../lib/db'
export const contactsRoutes = new Hono<{Bindings:CommunicationBindings}>()
contactsRoutes.use('*', async (c,next) => {
  c.header('Cache-Control','private, no-store')
  if (!await hasCommunicationSession(c)) return c.json({error:'Ontgrendel je CRM-sessie.'},401)
  if (c.req.method !== 'GET' && (c.req.header('Origin') !== new URL(c.req.url).origin || c.req.header('X-CRM-Communication') !== '1')) return c.json({error:'Ongeldige herkomst.'},403)
  if (!c.env.DB) return c.json({error:'Database niet beschikbaar.'},503)
  await next()
})
contactsRoutes.get('/:id', async c => {
  const id = c.req.param('id')
  if (!/^\d+$/.test(id) || !await queryOne(c.env,'SELECT id FROM bookings WHERE id = ?',[id])) return c.json({error:'Boeking niet gevonden.'},404)
  return c.json({contacts:await readContacts(c.env,id)})
})
contactsRoutes.put('/:id', async c => {
  const id = c.req.param('id')
  if (!/^\d+$/.test(id) || !await queryOne(c.env,'SELECT id FROM bookings WHERE id = ?',[id])) return c.json({error:'Boeking niet gevonden.'},404)
  let settings
  try { settings = validateContacts(await c.req.json()) } catch(e) { return c.json({error:e instanceof Error ? e.message : 'Ongeldige gegevens.'},400) }
  await readContacts(c.env,id)
  await execute(c.env,`INSERT INTO booking_contacts (booking_id,second_name,second_email,second_phone,whatsapp_group,preferred_channel,auto_mail) VALUES (?,?,?,?,?,?,?) ON CONFLICT(booking_id) DO UPDATE SET second_name=excluded.second_name,second_email=excluded.second_email,second_phone=excluded.second_phone,whatsapp_group=excluded.whatsapp_group,preferred_channel=excluded.preferred_channel,auto_mail=excluded.auto_mail`,[id,settings.second_name,settings.second_email,settings.second_phone,settings.whatsapp_group,settings.preferred_channel,settings.auto_mail])
  return c.json({contacts:settings})
})
