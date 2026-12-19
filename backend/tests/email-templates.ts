import assert from 'node:assert/strict'
import Database from 'better-sqlite3'
import { readFileSync } from 'node:fs'
import { templatesRoutes } from '../src/routes/templates'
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
const list=await (await req('/')).json() as {templates:unknown[]}
assert.equal(list.templates.length,6)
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
