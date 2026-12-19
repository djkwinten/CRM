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
// Production D1 has reached its column limit: reception and meetings are stored separately.
db.exec(`
  ALTER TABLE bookings DROP COLUMN vroeger_aanwezig_receptie;
  ALTER TABLE bookings DROP COLUMN wedding_meeting_at;
  CREATE TABLE IF NOT EXISTS booking_early_reception_settings (
    booking_id INTEGER PRIMARY KEY, early_reception INTEGER NOT NULL DEFAULT 0,
    after_contract INTEGER NOT NULL DEFAULT 0
  );
  INSERT INTO bookings (id,feest_datum,type_feest,naam_organisator,email,slug,basisprijs,status_voorschot)
    VALUES (2,'2027-07-03','Verjaardag','Sam','sam@example.com','sam-slug',700,1);
  INSERT INTO booking_early_reception_settings (booking_id,early_reception) VALUES (2,1);
  INSERT INTO wedding_meetings (booking_id,meeting_at) VALUES (1,'2027-05-29T20:00:00');
`)
const legacyColumnsBefore=db.prepare('PRAGMA table_info(bookings)').all()
for (const key of ['review_request','voorschot_reminder','aanvraag_followup','dansfeest_je','dansfeest_jullie','trouwfeest_jullie']) {
  const response=await req('/'+key+'/preview/1','POST',{})
  assert.equal(response.status,200,JSON.stringify(await response.clone().json()))
}
const receptionPreview=await req('/dansfeest_je/preview/2','POST',{body:'{{formule}} | {{totaalprijs}} | {{restbedrag}}'})
assert.equal(receptionPreview.status,200)
const receptionData=await receptionPreview.json() as {body:string;missing:string[]}
assert.match(receptionData.body,/Vanaf receptie aanwezig/)
assert.match(receptionData.body,/775/)
assert.match(receptionData.body,/675/)
assert.deepEqual(receptionData.missing,[])
const meetingPreview=await req('/trouwfeest_jullie/preview/1','POST',{body:'{{afspraakdatum}}'})
assert.equal(meetingPreview.status,200)
assert.match((await meetingPreview.json() as {body:string}).body,/zaterdag 29 mei 2027 20:00/)
assert.deepEqual(db.prepare('PRAGMA table_info(bookings)').all(),legacyColumnsBefore)
db.exec('DROP TABLE booking_early_reception_settings; DROP TABLE wedding_meetings')
const noSideTables=await req('/review_request/preview/1','POST',{})
assert.equal(noSideTables.status,200)
// A legacy installation with inline fields but no separate tables still works.
db.exec("ALTER TABLE bookings ADD COLUMN vroeger_aanwezig_receptie INTEGER DEFAULT 0; ALTER TABLE bookings ADD COLUMN wedding_meeting_at TEXT; UPDATE bookings SET vroeger_aanwezig_receptie=1 WHERE id=2; UPDATE bookings SET wedding_meeting_at='2027-05-29T20:00:00' WHERE id=1")
const inlineReception=await req('/dansfeest_je/preview/2','POST',{body:'{{formule}} | {{totaalprijs}}'})
assert.equal(inlineReception.status,200)
assert.match((await inlineReception.json() as {body:string}).body,/Vanaf receptie aanwezig.*775/)
const inlineMeeting=await req('/trouwfeest_jullie/preview/1','POST',{body:'{{afspraakdatum}}'})
assert.equal(inlineMeeting.status,200)
assert.match((await inlineMeeting.json() as {body:string}).body,/zaterdag 29 mei 2027 20:00/)
const mail=buildMail('djkwinten@gmail.com','test@example.com','Voorbeeld','Dag!',undefined,[{name:'Overeenkomst.pdf',type:'application/pdf',base64:'SGVsbG8='}])
const raw=decodeBase64Url(mail.raw)
assert.match(raw,/multipart\/mixed/)
assert.match(raw,/filename\*=UTF-8''Overeenkomst.pdf/)
assert.match(raw,/SGVsbG8=/)
console.log('Email template CRUD, legacy migration, render and attachment tests passed')
