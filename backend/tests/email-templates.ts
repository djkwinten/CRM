import assert from 'node:assert/strict'
import Database from 'better-sqlite3'
import { readFileSync } from 'node:fs'
import { templatesRoutes } from '../src/routes/templates'
import { defaultTemplates, readCloudTemplates, type EmailTemplate } from '../src/lib/cloudTemplates'
import { templateCategory } from '../../shared/emailTemplates'
import { buildMail, decodeBase64Url } from '../src/lib/gmailCommunication'
const db = new Database(':memory:')
db.exec(readFileSync(new URL('../schema.sql',import.meta.url),'utf8'))
// Existing installations may predate the category column.
db.exec('ALTER TABLE email_templates DROP COLUMN category')
const env = { ENVIRONMENT:'test', DB:{prepare(sql:string){return {bind(...params:unknown[]){return {
  async all(){return {results:db.prepare(sql).all(...params)}},
  async first(){return db.prepare(sql).get(...params)||null},
  async run(){const result=db.prepare(sql).run(...params);return {meta:{changes:result.changes,last_row_id:Number(result.lastInsertRowid)}}}
}}}}} as unknown as D1Database }
db.prepare("INSERT INTO bookings (id,feest_datum,type_feest,naam_organisator,naam_partner1,naam_partner2,email,slug,basisprijs,extra_prijzen,status_voorschot) VALUES (1,'2027-06-12','Trouw','Laura','Laura X','Dieter Y','test@example.com','test-slug',950,?,1)").run(JSON.stringify({_trouw_formule:'receptie_avondfeest'}))
const req = (path:string,method='GET',body?:unknown)=>templatesRoutes.request('https://crm.example.com'+path,{method,headers:{'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})},env)
// An existing customised template and an independently added one must survive seeding.
db.prepare("INSERT INTO email_templates (key,name,subject,body) VALUES (?,?,?,?)").run('aanvraag_followup','Eigen follow-up','Eigen onderwerp','Eigen inhoud')
db.prepare("INSERT INTO email_templates (key,name,subject,body) VALUES (?,?,?,?)").run('custom_existing','Eigen template','Eigen onderwerp','Eigen inhoud')
const list=await (await req('/')).json() as {templates:EmailTemplate[]}
assert.equal(list.templates.length,10)
assert.equal(list.templates.find(t=>t.key==='aanvraag_followup')?.body,'Eigen inhoud')
assert.equal(list.templates.find(t=>t.key==='custom_existing')?.body,'Eigen inhoud')
for (const [key,name,subject,greeting] of [
  ['dansfeest_je','Dansfeest – JE','DJ voor jouw feest','Dag Laura,'],
  ['dansfeest_jullie','Dansfeest – JULLIE','DJ voor jullie feest','Dag Laura & Dieter,'],
]) {
  const template=list.templates.find(t=>t.key===key)
  assert.ok(template)
  assert.equal(template.name,name)
  assert.equal(templateCategory(key,template.category),'Aanvragen')
  const response=await req('/'+key+'/preview/1','POST',{})
  assert.equal(response.status,200)
  const rendered=await response.json() as {subject:string;body:string;missing:string[]}
  assert.equal(rendered.subject,subject)
  assert.ok(rendered.body.startsWith(greeting))
  for (const phrase of ['€700','€75','€100','14 dagen','direct afgedrukte foto','voordelige combinatieprijs','Persoonlijke ondersteuning','www.djkwinten.be']) assert.ok(rendered.body.includes(phrase))
  assert.deepEqual(rendered.missing,[])
}
const wedding=list.templates.find(t=>t.key==='trouwfeest_jullie')
assert.ok(wedding)
assert.equal(wedding.name,'Trouwfeest')
assert.equal(templateCategory(wedding.key,wedding.category),'Aanvragen')
const weddingResponse=await req('/trouwfeest_jullie/preview/1','POST',{})
assert.equal(weddingResponse.status,200)
const weddingPreview=await weddingResponse.json() as {subject:string;body:string;missing:string[]}
assert.equal(weddingPreview.subject,'DJ voor jullie trouwfeest')
assert.ok(weddingPreview.body.startsWith('Beste Laura & Dieter,'))
assert.ok(weddingPreview.body.includes('Goed nieuws: ik ben nog beschikbaar op jullie trouwdag, zaterdag 12 juni 2027!'))
for (const phrase of ['€850','€950','€1.200','€100','14 dagen','direct afgedrukte foto','voordelige combinatieprijs','Persoonlijke ondersteuning','50 km']) assert.ok(weddingPreview.body.includes(phrase))
assert.doesNotMatch(weddingPreview.body,/karaoke/i)
assert.deepEqual(weddingPreview.missing,[])
// Existing installations may already have the previous label and edited email content.
db.prepare('UPDATE email_templates SET name=?, body=? WHERE key=?').run('Trouwfeest – JULLIE','Eigen trouwtekst','trouwfeest_jullie')
const renamedList=await (await req('/')).json() as {templates:EmailTemplate[]}
const renamedWedding=renamedList.templates.find(t=>t.key==='trouwfeest_jullie')
assert.equal(renamedWedding?.name,'Trouwfeest')
assert.equal(renamedWedding?.body,'Eigen trouwtekst')
assert.equal(renamedWedding?.id,wedding.id)
db.prepare('UPDATE email_templates SET name=? WHERE key=?').run('Eigen trouwnaam','trouwfeest_jullie')
assert.equal(((await (await req('/')).json()) as {templates:EmailTemplate[]}).templates.find(t=>t.key==='trouwfeest_jullie')?.name,'Eigen trouwnaam')
assert.equal(((await (await req('/')).json()) as {templates:EmailTemplate[]}).templates.length,10)
// Simulate the legacy R2 storage with custom IDs that would collide with new defaults.
const saved=defaultTemplates().filter(t=>t.key!=='trouwfeest_jullie')
saved[0].body='Aangepaste inhoud'
saved.push({...saved[0],id:9,key:'custom_r2',name:'Eigen template'})
let r2Data=JSON.stringify({templates:saved})
const cloudEnv={STORAGE:{async get(){return {json:async()=>JSON.parse(r2Data)}},async put(_key:string,body:string){r2Data=body}} as unknown as R2Bucket}
const migrated=await readCloudTemplates(cloudEnv)
assert.equal(migrated.length,10)
assert.equal(new Set(migrated.map(t=>t.id)).size,10)
assert.equal(migrated.find(t=>t.key===saved[0].key)?.body,'Aangepaste inhoud')
assert.equal(migrated.find(t=>t.key==='custom_r2')?.id,9)
assert.deepEqual(await readCloudTemplates(cloudEnv),migrated)
const oldWedding=migrated.find(t=>t.key==='trouwfeest_jullie')!
r2Data=JSON.stringify({templates:migrated.map(t=>t.key===oldWedding.key?{...t,name:'Trouwfeest – JULLIE',body:'Eigen R2 trouwtekst'}:t)})
const renamedCloud=await readCloudTemplates(cloudEnv)
assert.equal(renamedCloud.find(t=>t.key===oldWedding.key)?.name,'Trouwfeest')
assert.equal(renamedCloud.find(t=>t.key===oldWedding.key)?.body,'Eigen R2 trouwtekst')
assert.equal(renamedCloud.find(t=>t.key===oldWedding.key)?.id,oldWedding.id)
assert.deepEqual(await readCloudTemplates(cloudEnv),renamedCloud)
r2Data=JSON.stringify({templates:renamedCloud.map(t=>t.key===oldWedding.key?{...t,name:'Eigen R2 trouwnaam'}:t)})
assert.equal((await readCloudTemplates(cloudEnv)).find(t=>t.key===oldWedding.key)?.name,'Eigen R2 trouwnaam')
const draft={name:'Test',category:'Aanvragen',subject:'Dag {{naam}}',body:'{{klantenpagina_link}} {{formule}} {{totaalprijs}} {{restbedrag}} {{onbekend}}'}
let res=await req('/','POST',draft)
assert.equal(res.status,201)
const {key}=await res.json() as {key:string}
res=await req('/'+key+'/preview/1','POST',{})
assert.equal(res.status,200)
const preview=await res.json() as {subject:string;body:string;html:string;missing:string[]}
assert.equal(preview.subject,'Dag Laura & Dieter')
assert.match(preview.body,/https:\/\/crm.example.com\/event\/test-slug/)
assert.match(preview.body,/Receptie \+ avondfeest/)
assert.match(preview.body,/950/)
assert.match(preview.body,/850/)
assert.match(preview.html,/href="https:\/\/crm.example.com\/event\/test-slug"/)
assert.deepEqual(preview.missing,['onbekend'])
assert.equal((await req('/'+key,'PUT',{...draft,name:'Andere naam',category:'Overige'})).status,200)
assert.equal((await req('/review_request','DELETE')).status,400)
assert.equal((await req('/'+key,'DELETE')).status,200)
assert.equal((await req('/'+key,'DELETE')).status,404)
const mail=buildMail('djkwinten@gmail.com','test@example.com','Voorbeeld','Dag!',undefined,[{name:'Overeenkomst.pdf',type:'application/pdf',base64:'SGVsbG8='}])
const raw=decodeBase64Url(mail.raw)
assert.match(raw,/multipart\/mixed/)
assert.match(raw,/filename\*=UTF-8''Overeenkomst.pdf/)
assert.match(raw,/SGVsbG8=/)
console.log('Email template CRUD, legacy migration, render and attachment tests passed')
