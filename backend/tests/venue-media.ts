import assert from 'node:assert/strict'
import Database from 'better-sqlite3'
import { communicationRoutes } from '../src/routes/communication'
import { venueMediaRoutes } from '../src/routes/venueMedia'
import { uploadsRoutes } from '../src/routes/uploads'

class Statement {
  constructor(private db: Database.Database, private sql: string, private args: unknown[] = []) {}
  bind(...args: unknown[]) { return new Statement(this.db, this.sql, args) }
  syncRun() { const meta = this.db.prepare(this.sql).run(...this.args); return { success: true, meta } }
  async run() { return this.syncRun() }
  async first<T>() { return (this.db.prepare(this.sql).get(...this.args) as T | undefined) || null }
}
class MockD1 {
  constructor(private db: Database.Database) {}
  prepare(sql: string) { return new Statement(this.db, sql) }
  async batch(statements: Statement[]) { return this.db.transaction(() => statements.map(s => s.syncRun()))() }
}


const sqlite = new Database(':memory:')
sqlite.exec("CREATE TABLE venues (id INTEGER PRIMARY KEY, naam TEXT, notities TEXT); INSERT INTO venues VALUES (1,'Testzaal','Oude notitie')")
const objects = new Map<string,any>()
const storage = {
  async put(key:string, body:ArrayBuffer, options:any) { const item = { key, body, size:body.byteLength, uploaded:new Date(), ...options }; objects.set(key,item); return item },
  async list(options:{prefix:string}) { return { objects:[...objects.values()].filter(o=>o.key.startsWith(options.prefix)), truncated:false } },
  async get(key:string) { return objects.get(key) || null },
  async delete(key:string) { objects.delete(key) },
} as unknown as R2Bucket
const password = 'testing-long-password-1234567890'
const env = { DB: new MockD1(sqlite) as unknown as D1Database, STORAGE:storage, GMAIL_COMMUNICATION_PASSWORD:password, GMAIL_CLIENT_ID:'test', GMAIL_CLIENT_SECRET:'test', GMAIL_COMMUNICATION_REFRESH_TOKEN:'test' }
const origin = 'https://crm.test'
const registration = await communicationRoutes.request(origin+'/session/register', { method:'POST', headers:{Origin:origin,'X-CRM-Communication':'1','Content-Type':'application/json'},body:JSON.stringify({password,pin:'0123'})},env)
assert.equal(registration.status,200)
const cookie = registration.headers.getSetCookie().map(s=>s.split(';')[0]).join('; ')
const send = (path:string,init:RequestInit={})=>venueMediaRoutes.request(origin+path,{...init,headers:{Cookie:cookie,Origin:origin,'X-CRM-Communication':'1',...init.headers}},env)
assert.equal((await venueMediaRoutes.request(origin+'/1',{},env)).status,401)
assert.equal((await send('/1')).status,200)
assert.equal((await venueMediaRoutes.request(origin+'/1/notes',{},env)).status,401)
assert.deepEqual(await (await send('/1/notes')).json(),{note:'Oude notitie'})
assert.equal((await send('/1/notes',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({note:'Nieuwe privénotitie'})})).status,200)
assert.deepEqual(await (await send('/1/notes')).json(),{note:'Nieuwe privénotitie'})
assert.equal((sqlite.prepare('SELECT notities FROM venues WHERE id=1').get() as any).notities,'Oude notitie')
const form = new FormData()
form.append('kind','document')
form.append('file',new File(['Testreglement'],'reglement.txt',{type:'text/plain'}))
assert.equal((await send('/1',{method:'POST',body:form,headers:{Origin:'https://elsewhere.test'}})).status,403)
const upload = await send('/1',{method:'POST',body:form})
assert.equal(upload.status,201,await upload.clone().text())
const { item } = await upload.json() as {item:{id:string,name:string}}
assert.equal(item.name,'reglement.txt')
const result=await send('/1/'+item.id)
assert.equal(await result.text(),'Testreglement')
assert.match(result.headers.get('Content-Disposition')||'',/attachment/)
assert.equal(result.headers.get('Cache-Control'),'private, no-store')
assert.equal((await uploadsRoutes.request(origin+'/venue-media/1/'+item.id,{},env)).status,404)
assert.equal((await venueMediaRoutes.request(origin+'/1/'+item.id,{},env)).status,401)
assert.equal((await send('/1/'+item.id,{method:'DELETE'})).status,200)
assert.equal((await send('/1/'+item.id)).status,404)
console.log('Venue media: authenticated upload, download, list, deletion and public route blocking OK')
