import Database from 'better-sqlite3'
import { readFileSync } from 'node:fs'
import app from '../src/index'

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message)
}

class MockStatement {
  constructor(
    private database: Database.Database,
    private sql: string,
    private params: unknown[] = [],
  ) {}

  bind(...params: unknown[]) {
    return new MockStatement(this.database, this.sql, params)
  }

  async run() {
    const info = this.database.prepare(this.sql).run(...this.params)
    return { success: true, meta: { changes: info.changes, last_row_id: Number(info.lastInsertRowid) } }
  }

  async all<T>() {
    return { success: true, results: this.database.prepare(this.sql).all(...this.params) as T[], meta: {} }
  }

  async first<T>() {
    return (this.database.prepare(this.sql).get(...this.params) as T | undefined) || null
  }
}

class MockD1Database {
  constructor(private database: Database.Database) {}

  prepare(sql: string) {
    return new MockStatement(this.database, sql)
  }
}

const sqlite = new Database(':memory:')
sqlite.exec(readFileSync(new URL('../schema.sql', import.meta.url), 'utf8'))

sqlite.prepare(`INSERT INTO bookings (access_token,slug,feest_datum,type_feest,naam_organisator,email,telefoon,is_aanvraag,locatie_naam,locatie_adres) VALUES (?,?,?,?,?,?,?,?,?,?)`).run('test-token','test-slug','2033-06-01','Algemeen','Testklant','test@example.invalid','000',0,'De Linde','Teststraat 1')
sqlite.prepare(`INSERT INTO venues (naam,adres,contact_naam,parkeren_info,geluidsbeperking) VALUES (?,?,?,?,?)`).run('De Linde','Teststraat 1','Bekende contactpersoon',null,1)
const env = { DB: new MockD1Database(sqlite) as unknown as D1Database, ENVIRONMENT: 'test' }
const send = (payload: Record<string, unknown>) => app.fetch(new Request('https://crm.test/api/bookings/test-token/questionnaire', { method:'PUT', headers:{'Content-Type':'application/json'}, body:JSON.stringify(payload) }), env)
const res = await send({locatie_naam:'De Linde',locatie_adres:'Teststraat 1',zaal_contact:'Andere contactpersoon',parkeren_info:'Zijdeur',geluidsbeperking_info:'95 dB',speakers_aanwezig:1,venue_id:99})
assert(res.ok, 'Questionnaire save failed: '+await res.text())
const venue = sqlite.prepare('SELECT * FROM venues').get() as Record<string,unknown>
const booking = sqlite.prepare('SELECT * FROM bookings').get() as Record<string,unknown>
assert(venue.contact_naam==='Bekende contactpersoon','Existing contact overwritten')
assert(venue.parkeren_info==='Zijdeur','Missing parking not filled')
assert(venue.geluidsbeperking_db===95,'Missing dB limit not filled')
assert(venue.speakers_aanwezig===0,'DJ equipment incorrectly copied')
assert(booking.venue_id===venue.id,'Booking not linked to verified venue')
const res2 = await send({locatie_naam:'De Linde',locatie_adres:'Andere straat',parkeren_info:'Verkeerd'})
assert(res2.ok,'Second questionnaire save failed')
const after = sqlite.prepare('SELECT * FROM venues').get() as Record<string,unknown>
assert(after.parkeren_info==='Zijdeur','Conflicting location overwritten')
assert((sqlite.prepare('SELECT venue_id FROM bookings').get() as Record<string,unknown>).venue_id===null,'Stale venue link not cleared')
console.log('D1 questionnaire venue enrichment and safe linking: OK')
