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

  batchResult() {
    const statement = this.database.prepare(this.sql)
    if (statement.reader) {
      return { success: true, results: statement.all(...this.params), meta: { changes: 0, last_row_id: 0 } }
    }
    const info = statement.run(...this.params)
    return { success: true, results: [], meta: { changes: info.changes, last_row_id: Number(info.lastInsertRowid) } }
  }

  async run() {
    return this.batchResult()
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

  async batch(statements: MockStatement[]) {
    return this.database.transaction(() => statements.map(statement => statement.batchResult()))()
  }
}

const schema = readFileSync(new URL('../schema.sql', import.meta.url), 'utf8')
const source = new Database(':memory:')
const target = new Database(':memory:')
source.exec(schema)
target.exec(schema)
source.exec('ALTER TABLE bookings ADD COLUMN future_questionnaire_answer TEXT')
target.exec('ALTER TABLE bookings ADD COLUMN future_questionnaire_answer TEXT')

const questionnaireValues: Record<string, unknown> = {
  access_token: 'synthetic-full-roundtrip-token',
  slug: 'synthetic-full-roundtrip',
  feest_datum: '2032-08-21',
  type_feest: 'Trouw',
  is_aanvraag: 0,
  werk_partner1: 'synthetisch beroep 1',
  werk_partner2: 'synthetisch beroep 2',
  hobbys_interesses: 'synthetische hobby',
  leeftijd_partner1: 31,
  leeftijd_partner2: 32,
  extra_koppel_info: 'synthetische extra info',
  anderstalige_gasten: 'Ja',
  anderstalige_talen: 'synthetische taal',
  leveranciers_info: 'synthetische leverancier',
  uitnodiging_files: '[{"key":"synthetic/invitation.pdf"}]',
  vragenlijst_updated_at: '2031-01-02 10:11:12',
  vragenlijst_first_submitted_at: '2031-01-01 09:08:07',
  feedback_vragenlijst: 'synthetische feedback',
  feedback_herkomst: 'synthetische herkomst',
  future_questionnaire_answer: 'synthetisch toekomstig antwoord',
}

const columns = Object.keys(questionnaireValues)
source.prepare(`INSERT INTO bookings (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`)
  .run(...columns.map(column => questionnaireValues[column]))

const sourceEnv = { DB: new MockD1Database(source) as unknown as D1Database }
const targetEnv = { DB: new MockD1Database(target) as unknown as D1Database }

const exportResponse = await app.fetch(new Request('https://crm.test/api/export/bookings.json'), sourceEnv)
if (!exportResponse.ok) throw new Error(`Export mislukte: ${await exportResponse.text()}`)
const backup = await exportResponse.json() as {
  backup_kind?: string
  booking_field_count?: number
  booking_fields?: string[]
  bookings?: Array<Record<string, unknown>>
}

assert(backup.backup_kind === 'database-export', 'Volledige-backupmarkering ontbreekt')
assert(backup.booking_fields?.includes('werk_partner1'), 'Werkveld ontbreekt in veldinventaris')
assert(backup.booking_fields?.includes('future_questionnaire_answer'), 'Toekomstig veld ontbreekt in veldinventaris')
assert(backup.booking_field_count === backup.booking_fields?.length, 'Veldtelling klopt niet')
assert(backup.bookings?.length === 1, 'Synthetische boeking ontbreekt in export')

const importResponse = await app.fetch(new Request('https://crm.test/api/export/import', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(backup),
}), targetEnv)
if (!importResponse.ok) throw new Error(`Import mislukte: ${await importResponse.text()}`)

const restored = target.prepare(`SELECT ${columns.join(', ')} FROM bookings WHERE access_token = ?`)
  .get(questionnaireValues.access_token) as Record<string, unknown> | undefined
assert(restored, 'Herstelde boeking ontbreekt')
for (const column of columns) {
  assert(
    String(restored[column] ?? '') === String(questionnaireValues[column] ?? ''),
    `Veld ${column} ging verloren tijdens export/import`,
  )
}

console.log(JSON.stringify({
  success: true,
  exportedFields: backup.booking_field_count,
  verifiedQuestionnaireFields: columns.length,
  futureFieldRestored: restored.future_questionnaire_answer === questionnaireValues.future_questionnaire_answer,
}))


// Contract names: new wedding must provide separate names; old saved info stays unchanged.
const weddingId=Number(source.prepare("INSERT INTO bookings(feest_datum,type_feest,naam_partner1,naam_partner2,naam_organisator,email,telefoon,adres_organisator,locatie_naam,locatie_adres) VALUES ('2032-09-10','Trouw','Alex','Sam','Alex & Sam','alex@example.com','0471234567','Teststraat 1','Testzaal','Testlaan 2')").run().lastInsertRowid)
const readInfo=async(id:number)=>{
  const response=await app.fetch(new Request('https://crm.test/api/bookings/'+id+'/contract-info'),sourceEnv)
  assert(response.ok,'Contract Info ophalen mislukt')
  return (await response.json() as {contract_info:Record<string,unknown>}).contract_info
}
const saveInfo=(id:number,body:Record<string,unknown>)=>app.fetch(new Request('https://crm.test/api/bookings/'+id+'/contract-info',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}),sourceEnv)
const newInfo=await readInfo(weddingId)
assert(newInfo.requires_partner_names===true,'Nieuwe trouwcontracten moeten aparte namen vragen')
assert(newInfo.partner1_voornaam==='Alex' && newInfo.partner2_voornaam==='Sam','Voornaam niet vooringevuld')
const invalid=await saveInfo(weddingId,{...newInfo,contract_ready:1})
assert(invalid.status===400,'Ontbrekende achternamen werden aanvaard')
assert(!source.prepare('SELECT * FROM booking_contract_info WHERE booking_id=?').get(weddingId),'Ongeldige invoer werd opgeslagen')
const completed={...newInfo,partner1_voornaam:'Alex Marie',partner1_achternaam:'Van den Berg',partner2_voornaam:'Sam',partner2_achternaam:"O’Connor",second_email:'sam@example.com',second_phone:'0479876543',contract_ready:1}
const badContact=await saveInfo(weddingId,{...completed,second_email:'incorrect'})
assert(badContact.status===400,'Ongeldig tweede e-mailadres werd aanvaard')
const valid=await saveInfo(weddingId,completed)
if(!valid.ok)throw Error('Volledige namen geweigerd: '+await valid.text())
const savedInfo=await readInfo(weddingId)
assert(savedInfo.naam==='Alex Marie Van den Berg & Sam O’Connor','Contractnaam niet correct samengesteld')
assert(savedInfo.partner1_voornaam==='Alex Marie','Samengestelde voornaam ging verloren')
assert(savedInfo.second_email==='sam@example.com'&&savedInfo.second_phone==='0479876543','Tweede contactgegevens niet teruggelezen')
const savedBooking=source.prepare('SELECT portal_title,naam_organisator,naam_partner1,naam_partner2 FROM bookings WHERE id=?').get(weddingId) as Record<string,unknown>
assert(savedBooking.portal_title==='Alex Marie & Sam','Klantenpagina toont niet beide voornamen')
assert(savedBooking.naam_organisator===savedInfo.naam,'PDF-naam wijkt af')
assert(savedBooking.naam_partner1==='Alex Marie Van den Berg'&&savedBooking.naam_partner2==='Sam O’Connor','Namen voor de vragenlijst zijn niet gesynchroniseerd')
const comm=source.prepare('SELECT second_email,second_phone,auto_mail FROM booking_contacts WHERE booking_id=?').get(weddingId) as Record<string,unknown>
assert(comm.second_email==='sam@example.com'&&comm.auto_mail==='primary','Communicatiegegevens of hoofdcontact onjuist')
source.prepare("UPDATE booking_contacts SET auto_mail='both' WHERE booking_id=?").run(weddingId)
const changedContact=await saveInfo(weddingId,{...completed,second_email:'sam.new@example.com'})
assert(changedContact.ok,'Tweede e-mailadres aanpassen mislukt')
const prefs=source.prepare('SELECT second_email,auto_mail FROM booking_contacts WHERE booking_id=?').get(weddingId) as Record<string,unknown>
assert(prefs.second_email==='sam.new@example.com'&&prefs.auto_mail==='both','Bestaande communicatievoorkeur werd overschreven')
const optionalId=Number(source.prepare("INSERT INTO bookings(feest_datum,type_feest) VALUES ('2032-12-01','Trouw')").run().lastInsertRowid)
const optional=await saveInfo(optionalId,{...completed,second_email:'',second_phone:''})
assert(optional.ok,'Tweede contactgegevens moeten optioneel blijven')
const legacyId=Number(source.prepare("INSERT INTO bookings(feest_datum,type_feest,naam_organisator,status_vragenlijst,portal_title) VALUES ('2031-09-01','Trouw','Oud & Koppel',1,'Oud & Koppel')").run().lastInsertRowid)
source.prepare("INSERT INTO booking_contract_info(booking_id,naam,event_type,contract_ready) VALUES (?,'Oud & Koppel','Trouw',1)").run(legacyId)
const legacyBefore=source.prepare('SELECT * FROM booking_contract_info WHERE booking_id=?').get(legacyId)
const legacy=await readInfo(legacyId)
assert(legacy.requires_partner_names===false&&legacy.naam==='Oud & Koppel','Bestaand contract mag geen nieuwe namen eisen')
assert(JSON.stringify(legacyBefore)===JSON.stringify(source.prepare('SELECT * FROM booking_contract_info WHERE booking_id=?').get(legacyId)),'Oude contractgegevens gewijzigd bij openen')
const ordinaryId=Number(source.prepare("INSERT INTO bookings(feest_datum,type_feest,naam_organisator) VALUES ('2032-11-01','Verjaardag','Testpersoon')").run().lastInsertRowid)
assert((await readInfo(ordinaryId)).requires_partner_names===false,'Andere feesten mogen geen partnernamen vereisen')
console.log('Wedding contract names, legacy preservation, portal title and second contact OK.')
source.close()
target.close()
