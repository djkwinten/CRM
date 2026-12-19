import { Hono } from 'hono'
import { hasCommunicationSession, type CommunicationBindings } from '../lib/communicationSession'
import { execute, queryOne } from '../lib/db'

type Bindings = CommunicationBindings & { STORAGE?: R2Bucket }
type Kind = 'cover' | 'setup' | 'document'
const TYPES: Record<string, string> = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif',
  pdf: 'application/pdf', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', txt: 'text/plain',
}
export const VENUE_MEDIA_PREFIX = 'venue-media/'
export function isPrivateVenueMediaKey(key: string) { return key.startsWith(VENUE_MEDIA_PREFIX) }
const prefix = (id: string) => VENUE_MEDIA_PREFIX + id + '/'
const validId = (id: string) => /^[1-9]\d{0,14}$/.test(id)
const validFileId = (id: string) => /^(cover|setup|document)\/[a-f0-9-]{36}$/.test(id)
function toItem(v: R2Object, id: string) {
  const relative = v.key.slice(prefix(id).length)
  return { id: relative, kind: relative.split('/')[0] as Kind, name: v.customMetadata?.name || 'Bestand', size: v.size, type: v.httpMetadata?.contentType || 'application/octet-stream', date: v.uploaded.toISOString() }
}
export const venueMediaRoutes = new Hono<{ Bindings: Bindings }>()
venueMediaRoutes.use('*', async (c, next) => {
  c.header('Cache-Control', 'private, no-store')
  if (!await hasCommunicationSession(c)) return c.json({ error: 'Ontgrendel je CRM-sessie om zaalmedia te openen.' }, 401)
  if (c.req.method !== 'GET' && (c.req.header('Origin') !== new URL(c.req.url).origin || c.req.header('X-CRM-Communication') !== '1')) return c.json({ error: 'Ongeldige herkomst.' }, 403)
  if (!c.env.STORAGE) return c.json({ error: 'Bestandsopslag is niet beschikbaar.' }, 503)
  await next()
})
venueMediaRoutes.get('/:id', async c => {
  const id = c.req.param('id')
  if (!validId(id)) return c.json({ error: 'Ongeldige zaal' }, 400)
  const items = []
  let cursor: string | undefined
  do {
    const page = await c.env.STORAGE!.list({ prefix: prefix(id), cursor, include: ['customMetadata', 'httpMetadata'] } as R2ListOptions & { include: string[] })
    items.push(...page.objects.filter(o => validFileId(o.key.slice(prefix(id).length))).map(o => toItem(o, id)))
    cursor = page.truncated ? page.cursor : undefined
  } while (cursor)
  return c.json({ items: items.sort((a,b) => b.date.localeCompare(a.date)) })
})
async function ensurePrivateNotes(env:Bindings) {
  await execute(env,"CREATE TABLE IF NOT EXISTS venue_private_notes (venue_id INTEGER PRIMARY KEY, note TEXT NOT NULL DEFAULT '')")
}
venueMediaRoutes.get('/:id/notes',async c=>{
  const id=c.req.param('id'); if(!validId(id)||!c.env.DB)return c.notFound()
  await ensurePrivateNotes(c.env)
  const venue=await queryOne<{notities?:string}>(c.env,'SELECT notities FROM venues WHERE id = ?',[id]);if(!venue)return c.notFound()
  const saved=await queryOne<{note:string}>(c.env,'SELECT note FROM venue_private_notes WHERE venue_id=?',[id])
  return c.json({note:saved?.note??venue.notities??''})
})
venueMediaRoutes.put('/:id/notes',async c=>{
  const id=c.req.param('id');if(!validId(id)||!await queryOne(c.env,'SELECT id FROM venues WHERE id = ?',[id]))return c.notFound()
  const body=await c.req.json().catch(()=>null);if(typeof body?.note!=='string'||body.note.length>10000)return c.json({error:'Maximaal 10.000 tekens.'},400)
  await ensurePrivateNotes(c.env)
  await execute(c.env,'INSERT INTO venue_private_notes (venue_id,note) VALUES (?,?) ON CONFLICT(venue_id) DO UPDATE SET note=excluded.note',[id,body.note])
  return c.json({note:body.note})
})
venueMediaRoutes.post('/:id', async c => {
  const id = c.req.param('id')
  if (!validId(id) || !await queryOne(c.env, 'SELECT id FROM venues WHERE id = ?', [id])) return c.json({ error: 'Zaal niet gevonden' }, 404)
  const body = await c.req.formData()
  const file: unknown = body.get('file'), kind = body.get('kind')
  if (!(file instanceof File) || !['cover','setup','document'].includes(String(kind))) return c.json({ error: 'Kies een geldig bestand.' }, 400)
  const extension = file.name.split('.').pop()?.toLowerCase() || ''
  const type = TYPES[extension]
  if (!type || ((kind === 'document') === type.startsWith('image/'))) return c.json({ error: 'Kies JPG, PNG, WEBP of GIF voor foto’s; PDF, DOCX, XLSX of TXT voor documenten.' }, 400)
  if (file.type && file.type !== 'application/octet-stream' && file.type !== type) return c.json({ error: 'Het bestandstype komt niet overeen met de extensie.' }, 400)
  if (!file.size || file.size > 10 * 1024 * 1024) return c.json({ error: 'Maximaal 10 MB per bestand.' }, 413)
  const key = prefix(id) + kind + '/' + crypto.randomUUID()
  const name = file.name.replace(/[\x00-\x1f\x7f]/g, '').slice(0,200)
  const saved = await c.env.STORAGE!.put(key, await file.arrayBuffer(), { httpMetadata: { contentType: type }, customMetadata: { name } })
  if (!saved) return c.json({ error: 'Opslaan mislukt.' }, 500)
  return c.json({ item: toItem(saved, id) }, 201)
})
venueMediaRoutes.get('/:id/cover', async c => {
  const id=c.req.param('id'); if(!validId(id))return c.notFound()
  const objects=[]; let cursor:string|undefined
  do { const page=await c.env.STORAGE!.list({prefix:prefix(id)+'cover/',cursor});objects.push(...page.objects);cursor=page.truncated?page.cursor:undefined }while(cursor)
  const latest=objects.sort((a,b)=>b.uploaded.getTime()-a.uploaded.getTime())[0]
  if(!latest)return c.notFound()
  const object=await c.env.STORAGE!.get(latest.key);if(!object)return c.notFound()
  return new Response(object.body,{headers:{'Content-Type':object.httpMetadata?.contentType||'image/jpeg','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; sandbox"}})
})
venueMediaRoutes.get('/:id/:kind/:file', async c => {
  const { id, kind, file } = c.req.param()
  const relative = kind + '/' + file
  if (!validId(id) || !validFileId(relative)) return c.json({ error: 'Bestand niet gevonden' }, 404)
  const object = await c.env.STORAGE!.get(prefix(id) + relative)
  if (!object) return c.json({ error: 'Bestand niet gevonden' }, 404)
  const name = object.customMetadata?.name || 'bestand'
  return new Response(object.body, { headers: {
    'Content-Type': object.httpMetadata?.contentType || 'application/octet-stream',
    'Content-Disposition': (kind === 'document' ? 'attachment' : 'inline') + "; filename*=UTF-8''" + encodeURIComponent(name).replace(/['()]/g, v => '%' + v.charCodeAt(0).toString(16)),
    'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox",
  } })
})
venueMediaRoutes.delete('/:id/:kind/:file', async c => {
  const { id, kind, file } = c.req.param()
  const relative = kind + '/' + file
  if (!validId(id) || !validFileId(relative)) return c.json({ error: 'Bestand niet gevonden' }, 404)
  await c.env.STORAGE!.delete(prefix(id) + relative)
  return c.json({ success: true })
})
