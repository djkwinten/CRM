import { Hono } from 'hono'
import { hasCommunicationSession, type CommunicationBindings } from '../lib/communicationSession'
import { execute, queryOne, query } from '../lib/db'
import { starterImagePath, weddingStarterTips, orderWeddingStarterTips, seatingTipId, WEDDING_STARTER_VERSION } from '../../../shared/weddingTips'

type Bindings = CommunicationBindings & {STORAGE?:R2Bucket}
export type PartyTip = {id:string;title:string;body:string;image:string;eventType:string;formula:string;published:boolean;shareMessage?:string}
export type TipsConfig = {enabled:boolean;tips:PartyTip[];revision:number;starterVersion?:number}
const empty:TipsConfig={enabled:false,tips:[],revision:0}
const imagePattern=/^[a-f0-9-]{36}$/
export const TIP_MEDIA_PREFIX='party-tip-media/'
const formulas=['','avondfeest','receptie_avondfeest','ceremonie_receptie_avondfeest']
export async function readPartyTipsConfig(env:Bindings,persist=false):Promise<TipsConfig> {
  if(!env.DB)return empty
  await execute(env,'CREATE TABLE IF NOT EXISTS party_tips_config (id INTEGER PRIMARY KEY, config TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 0)')
  const row=await queryOne<{config:string;revision:number}>(env,'SELECT config,revision FROM party_tips_config WHERE id=1')
  if(!row){
    const config={enabled:true,tips:weddingStarterTips(),starterVersion:WEDDING_STARTER_VERSION}
    if(persist){
      const inserted=await execute(env,'INSERT OR IGNORE INTO party_tips_config (id,config,revision) VALUES (1,?,0)',[JSON.stringify(config)])
      if(!inserted.changes)return readPartyTipsConfig(env)
    }
    return {...config,revision:0}
  }
  const config={...JSON.parse(row.config),revision:row.revision} as TipsConfig
  // Apply the original seating-tip addition only to collections predating that update.
  if((config.starterVersion??0)<1){
    const starter=weddingStarterTips()
    const seating=starter.find(t=>t.id===seatingTipId)!
    const previousIds=new Set(starter.filter(t=>t.id!==seatingTipId).map(t=>t.id))
    if(config.tips.length<100&&config.tips.some(t=>previousIds.has(t.id))&&!config.tips.some(t=>t.id===seating.id))config.tips=[seating,...config.tips]
  }
  // Apply chronological order once; subsequent manual edits and order are respected.
  if((config.starterVersion??0)<WEDDING_STARTER_VERSION){
    config.tips=orderWeddingStarterTips(config.tips)
    config.starterVersion=WEDDING_STARTER_VERSION
    if(persist){
      // Snapshot the displayed order, without overwriting a concurrent editor's changes.
      const {revision,...stored}=config
      const updated=await execute(env,'UPDATE party_tips_config SET config=?,revision=revision+1 WHERE id=1 AND revision=?',[JSON.stringify(stored),revision])
      if(!updated.changes)return readPartyTipsConfig(env)
      config.revision=revision+1
    }
  }
  return config
}
export function validateTips(value:unknown):TipsConfig {
  const data=value as TipsConfig
  if(!data||typeof data.enabled!=='boolean'||!Number.isInteger(data.revision)||data.revision<0||!Array.isArray(data.tips)||data.tips.length>100)throw new Error('Ongeldige instellingen.')
  const ids=new Set<string>()
  const tips=data.tips.map(t=>{
    const valid=(v:unknown,n:number)=>typeof v==='string'&&v.length<=n
    if(!t||!imagePattern.test(t.id)||ids.has(t.id)||!valid(t.title,120)||!valid(t.body,650)||!valid(t.eventType,60)||!formulas.includes(t.formula)||typeof t.published!=='boolean'||!(t.image===''||imagePattern.test(t.image)))throw new Error('Ongeldige tip.')
    if(t.shareMessage!==undefined&&!valid(t.shareMessage,1800))throw new Error('Ongeldig WhatsApp-bericht.')
    if(t.published&&(!t.title.trim()||!t.body.trim()||!t.image))throw new Error('Een gepubliceerde tip heeft een titel, tekst en foto nodig.')
    if(t.formula && t.eventType!=='Trouw')throw new Error('Een trouwformule hoort bij feesttype Trouw.')
    ids.add(t.id)
    return {id:t.id,title:t.title.trim(),body:t.body.trim(),image:t.image,eventType:t.eventType.trim(),formula:t.formula,published:t.published,...(t.shareMessage?.trim()?{shareMessage:t.shareMessage.trim()}: {})}
  })
  return {enabled:data.enabled,revision:data.revision,tips,starterVersion:WEDDING_STARTER_VERSION}
}
export function visibleTips(config:TipsConfig,eventType:string,formula:string) {
  return config.enabled?config.tips.filter(t=>t.published&&(!t.eventType||t.eventType===eventType)&&(!t.formula||t.formula===formula)).map(({id,title,body,image,shareMessage})=>({id,title,body,image,...(shareMessage?{shareMessage}:{})})):[]
}
export const partyTipsRoutes=new Hono<{Bindings:Bindings}>()
partyTipsRoutes.get('/public/:ref',async c=>{
  c.header('Cache-Control','private, no-store')
  const config=await readPartyTipsConfig(c.env)
  if(!config.enabled||!c.env.DB)return c.json({tips:[]})
  const cols=new Set((await query<{name:string}>(c.env,'PRAGMA table_info(bookings)')).map(r=>r.name))
  const ref=c.req.param('ref'), numeric=/^\d+$/.test(ref)
  const where=numeric?'id = ?':cols.has('slug')?'slug = ?':null
  if(!where)return c.json({tips:[]})
  const booking=await queryOne<{type_feest:string;extra_prijzen:string}>(c.env,`SELECT type_feest,${cols.has('extra_prijzen')?'extra_prijzen':"'' AS extra_prijzen"} FROM bookings WHERE ${where}`,[ref])
  let formula='';try{formula=JSON.parse(booking?.extra_prijzen||'{}')._trouw_formule||''}catch{}
  return c.json({tips:booking?visibleTips(config,booking.type_feest,formula):[]})
})
partyTipsRoutes.get('/image/:id',async c=>{
  const id=c.req.param('id'); if(!imagePattern.test(id)||!c.env.STORAGE)return c.notFound()
  const config=await readPartyTipsConfig(c.env)
  const published=config.enabled&&config.tips.some(t=>t.published&&t.image===id)
  if(!published&&!await hasCommunicationSession(c))return c.notFound()
  const object=await c.env.STORAGE.get(TIP_MEDIA_PREFIX+id)
  if(!object)return c.notFound()
  return new Response(object.body,{headers:{'Content-Type':object.httpMetadata?.contentType||'image/jpeg','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; sandbox"}})
})
partyTipsRoutes.use('/admin/*',async(c,next)=>{
  c.header('Cache-Control','private, no-store')
  if(!await hasCommunicationSession(c))return c.json({error:'Ontgrendel je CRM-sessie.'},401)
  if(c.req.method!=='GET'&&(c.req.header('Origin')!==new URL(c.req.url).origin||c.req.header('X-CRM-Communication')!=='1'))return c.json({error:'Ongeldige herkomst.'},403)
  await next()
})
partyTipsRoutes.get('/admin/config',async c=>c.json(await readPartyTipsConfig(c.env,true)))
partyTipsRoutes.put('/admin/config',async c=>{
  if(!c.env.DB)return c.json({error:'Database niet beschikbaar.'},503)
  let next:TipsConfig;try{next=validateTips(await c.req.json())}catch(e){return c.json({error:e instanceof Error?e.message:'Ongeldige instellingen.'},400)}
  const current=await readPartyTipsConfig(c.env)
  if(next.revision!==current.revision)return c.json({error:'De tips zijn intussen gewijzigd. Vernieuw eerst.'},409)
  const known=new Set(current.tips.map(t=>t.image))
  for(const image of new Set(next.tips.filter(t=>t.image).map(t=>t.image)))if(!known.has(image)&&!starterImagePath(image)&&(!c.env.STORAGE||!await c.env.STORAGE.head(TIP_MEDIA_PREFIX+image)))return c.json({error:'Foto ontbreekt.'},400)
  const {revision,...config}=next
  await execute(c.env,'INSERT OR IGNORE INTO party_tips_config (id,config,revision) VALUES (1,?,0)',[JSON.stringify(empty)])
  const result=await execute(c.env,'UPDATE party_tips_config SET config=?,revision=revision+1 WHERE id=1 AND revision=?',[JSON.stringify(config),revision])
  if(!result.changes)return c.json({error:'De tips zijn intussen gewijzigd.'},409)
  return c.json({...config,revision:revision+1})
})
partyTipsRoutes.post('/admin/photo',async c=>{
  if(!c.env.STORAGE)return c.json({error:'Foto-opslag niet beschikbaar.'},503)
  const file:unknown=(await c.req.formData()).get('file')
  if(!(file instanceof File)||!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size<1||file.size>10*1024*1024)return c.json({error:'Kies een JPG, PNG of WEBP (max. 10 MB).'},400)
  const bytes=new Uint8Array(await file.arrayBuffer());const valid=file.type==='image/jpeg'?bytes[0]===255&&bytes[1]===216&&bytes[2]===255:file.type==='image/png'?bytes.slice(0,8).join(',')==='137,80,78,71,13,10,26,10':String.fromCharCode(...bytes.slice(0,4))==='RIFF'&&String.fromCharCode(...bytes.slice(8,12))==='WEBP'
  if(!valid)return c.json({error:'Bestand is geen geldige foto.'},400)
  const id=crypto.randomUUID();await c.env.STORAGE.put(TIP_MEDIA_PREFIX+id,bytes,{httpMetadata:{contentType:file.type}})
  return c.json({image:id},201)
})
