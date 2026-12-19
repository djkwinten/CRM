import assert from 'node:assert/strict'
import Database from 'better-sqlite3'
import { automaticRecipients, contactEmails, readContacts, validateContacts } from '../src/lib/bookingContacts'
import { validateTips,visibleTips,partyTipsRoutes,readPartyTipsConfig } from '../src/routes/partyTips'
import { weddingStarterTips, starterImagePath, orderWeddingStarterTips, WEDDING_STARTER_VERSION } from '../../shared/weddingTips'
import { existsSync } from 'node:fs'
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
const starters=weddingStarterTips()
assert.equal(starters.length,26)
assert.equal(new Set(starters.map(t=>t.id)).size,26)
assert.match(starters[0].title,/vertrouwenspersoon/)
assert.match(starters[13].title,/Iedereen vlot aan tafel/)
assert.match(starters[14].id,/000000000001$/)
assert.match(starters[1].image,/000000001021$/)
assert.equal(starterImagePath(starters[1].image),'/wedding-tips/surprise-projector.jpg')
assert.match(starters[5].title,/Groter/)
assert.match(starters[6].title,/photobooth/i)
assert.match(starters[25].title,/Geniet/)
assert.ok(starters.every(t=>t.eventType==='Trouw'&&t.published&&!t.formula))
for(const t of starters){
  const image=starterImagePath(t.image)
  assert.ok(image)
  assert.ok(existsSync(new URL('../../frontend/public'+image,import.meta.url)),image)
}
const seeded=validateTips({enabled:true,revision:0,tips:starters})
assert.equal(visibleTips(seeded,'Trouw','avondfeest').length,26)
assert.equal(visibleTips(seeded,'Algemeen','').length,0)
assert.match(visibleTips(seeded,'Trouw','avondfeest')[1].shareMessage||'',/vertrouwenspersoon/)
assert.throws(()=>validateTips({...seeded,tips:[{...starters[0],shareMessage:'x'.repeat(1801)}]}))
const publicSeed=await (await partyTipsRoutes.request('/public/test',{},env)).json() as {tips:unknown[]}
assert.equal(publicSeed.tips.length,26)
const snapshot=await readPartyTipsConfig(env as any,true)
assert.deepEqual(snapshot.tips.map(t=>t.id),starters.map(t=>t.id))
const persisted=sql.prepare('SELECT config,revision FROM party_tips_config WHERE id=1').get() as {config:string;revision:number}
assert.equal(persisted.revision,0)
assert.deepEqual(JSON.parse(persisted.config).tips.map((t:{id:string})=>t.id),starters.map(t=>t.id))
sql.prepare('UPDATE party_tips_config SET config=?,revision=1 WHERE id=1').run(JSON.stringify({enabled:true,tips:[{...tip,title:'Eigen tip'}]}))
const existing=await (await partyTipsRoutes.request('/public/test',{},env)).json()
assert.deepEqual(existing,{tips:[{id:tip.id,title:'Eigen tip',body:tip.body,image:tip.image}]})
const customOld={...starters[14],title:'Zelf aangepaste microfoontip'}
const hiddenOld={...starters[15],published:false}
sql.prepare('UPDATE party_tips_config SET config=?,revision=2 WHERE id=1').run(JSON.stringify({enabled:true,tips:[tip,hiddenOld,customOld]}))
const migrated=await (await partyTipsRoutes.request('/public/test',{},env)).json() as {tips:{id:string;title:string;image:string}[]}
assert.deepEqual(migrated.tips.map(t=>t.id),[starters[13].id,tip.id,customOld.id])
assert.equal(migrated.tips[2].title,customOld.title)
assert.equal(migrated.tips[2].image,customOld.image)
sql.prepare('UPDATE party_tips_config SET config=?,revision=3 WHERE id=1').run(JSON.stringify({enabled:true,tips:[customOld],starterVersion:1}))
const removed=await (await partyTipsRoutes.request('/public/test',{},env)).json() as {tips:{id:string}[]}
assert.deepEqual(removed.tips.map(t=>t.id),[customOld.id])
const reversed=[starters[25],tip,starters[0],starters[13]]
assert.deepEqual(orderWeddingStarterTips(reversed).map(t=>t.id),[starters[0].id,tip.id,starters[13].id,starters[25].id])
sql.prepare('UPDATE party_tips_config SET config=?,revision=4 WHERE id=1').run(JSON.stringify({enabled:true,tips:reversed,starterVersion:1}))
const sorted=await (await partyTipsRoutes.request('/public/test',{},env)).json() as {tips:{id:string}[]}
assert.deepEqual(sorted.tips.map(t=>t.id),[starters[0].id,tip.id,starters[13].id,starters[25].id])
const savedOrder=await readPartyTipsConfig(env as any,true)
assert.equal(savedOrder.revision,5)
assert.equal(savedOrder.starterVersion,WEDDING_STARTER_VERSION)
assert.deepEqual(savedOrder.tips.map(t=>t.id),sorted.tips.map(t=>t.id))
const dbOrder=sql.prepare('SELECT config FROM party_tips_config WHERE id=1').get() as {config:string}
assert.deepEqual(JSON.parse(dbOrder.config).tips.map((t:{id:string})=>t.id),sorted.tips.map(t=>t.id))
sql.prepare('UPDATE party_tips_config SET config=?,revision=5 WHERE id=1').run(JSON.stringify({enabled:true,tips:reversed,starterVersion:WEDDING_STARTER_VERSION}))
const manual=await (await partyTipsRoutes.request('/public/test',{},env)).json() as {tips:{id:string}[]}
assert.deepEqual(manual.tips.map(t=>t.id),reversed.map(t=>t.id))
assert.deepEqual((await readPartyTipsConfig(env as any,true)).tips.map(t=>t.id),reversed.map(t=>t.id))
sql.prepare('UPDATE party_tips_config SET config=?,revision=6 WHERE id=1').run(JSON.stringify({enabled:false,tips:[]}))
assert.deepEqual(await (await partyTipsRoutes.request('/public/test',{},env)).json(),{tips:[]})
sql.close()
console.log('Contacts: default recipients, two emails, validation, private access. Tips: draft/public filters, validation and private admin access OK.')
