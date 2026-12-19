import assert from 'node:assert/strict'
import Database from 'better-sqlite3'
import { automaticRecipients, contactEmails, readContacts, validateContacts } from '../src/lib/bookingContacts'
import { validateTips,visibleTips,partyTipsRoutes } from '../src/routes/partyTips'
import { contactsRoutes } from '../src/routes/contacts'
const sql=new Database(':memory:')
const env={DB:{prepare(q:string){return {bind(...args:unknown[]){return {run:async()=>({meta:sql.prepare(q).run(...args)}),first:async()=>sql.prepare(q).get(...args)||null,all:async()=>({results:sql.prepare(q).all(...args)})}}}}} as unknown as D1Database}
sql.exec('CREATE TABLE bookings(id INTEGER PRIMARY KEY,email TEXT,slug TEXT,type_feest TEXT,extra_prijzen TEXT); INSERT INTO bookings VALUES(1,\'one@example.com\',\'test\',\'Trouw\',\'{"_trouw_formule":"avondfeest"}\')')
assert.equal((await readContacts(env,1)).auto_mail,'primary')
assert.equal(await automaticRecipients(env,{id:1,email:'one@example.com'}),'one@example.com')
assert.deepEqual(contactEmails('ONE@example.com','one@example.com'),['one@example.com'])
const settings=validateContacts({second_name:'Partner',second_email:'TWO@example.com',second_phone:'0471 11 22 33',whatsapp_group:'https://chat.whatsapp.com/exampleLink',preferred_channel:'group',auto_mail:'both'})
assert.equal(settings.second_email,'two@example.com')
assert.throws(()=>validateContacts({...settings,whatsapp_group:'https://evil.example/'}))
assert.throws(()=>validateContacts({...settings,second_email:'a@b.com\r\nX:'}))
sql.prepare('INSERT INTO booking_contacts(booking_id,second_email,auto_mail) VALUES (1,?,?)').run(settings.second_email,settings.auto_mail)
assert.equal(await automaticRecipients(env,{id:1,email:'one@example.com'}),'one@example.com, two@example.com')
assert.equal((await contactsRoutes.request('/1',{},env)).status,401)
const tip={id:crypto.randomUUID(),image:crypto.randomUUID(),title:'Tip',body:'Geniet!',eventType:'Trouw',formula:'avondfeest',published:true}
const draft={...tip,id:crypto.randomUUID(),published:false}
const cfg=validateTips({enabled:true,revision:0,tips:[tip,draft]})
assert.equal(visibleTips(cfg,'Trouw','avondfeest').length,1)
assert.equal(visibleTips(cfg,'Trouw','receptie_avondfeest').length,0)
assert.equal(visibleTips({...cfg,enabled:false},'Trouw','avondfeest').length,0)
assert.throws(()=>validateTips({...cfg,tips:[{...tip,image:''}]}))
assert.equal((await partyTipsRoutes.request('/admin/config',{},env)).status,401)
assert.deepEqual(await (await partyTipsRoutes.request('/public/test',{},env)).json(),{tips:[]})
sql.close()
console.log('Contacts: default recipients, two emails, validation, private access. Tips: draft/public filters, validation and private admin access OK.')
