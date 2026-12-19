import { Hono } from 'hono'
import { readContacts, validateContacts } from '../lib/bookingContacts'
import { partnerNameKeys, normalizedPartnerNames, completePartnerNames, fullPartnerNames, partnerPortalTitle, needsPartnerNames, prefillPartnerNames } from '../../../shared/contractPartnerNames'
import { matchVenue, venueEnrichment, type VenueIdentity } from '../../../shared/venueMatching'
import { readCloudVenues, patchCloudVenue } from '../lib/cloudVenues'
import { query, queryOne, execute } from '../lib/db'
import { createCloudBooking, deleteCloudBooking, findCloudBooking, patchCloudBooking, readCloudBookings } from '../lib/cloudBookings'
import { sendContractInfoNotification, sendUpdateNotification, SmtpConfig } from '../lib/mailer'
import { randomBytes } from 'crypto'
import { ensureGmailIntakeTables, runGmailImportIfDue } from '../lib/gmailIntake'
import { publicAppUrl } from '../lib/appUrl'
import { calculateStoredBookingTotal, upgradeWeddingFormulaForHallEntrance } from '../lib/bookingPricing'

// ── Slug helpers ──────────────────────────────────────────────────────────────

function generateToken(): string {
  return randomBytes(16).toString('hex') // 32-char hex, unguessable
}

function enabledFlag(value: unknown): boolean {
  return value === true || value === 1 || value === '1' || value === 'Ja' || value === 'ja'
}

function slugify(naam: string, datum: string, type: string): string {
  const prefix = type === 'Trouw' ? 'trouw' : 'feest'
  const namePart = naam
    .toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '') // strip accents
    .replace(/[^a-z0-9\s]/g, '')
    .trim()
    .split(/\s+/).slice(0, 3).join('-')
  const yearPart = datum ? datum.slice(0, 4) : new Date().getFullYear().toString()
  return `${prefix}-${namePart}-${yearPart}`
}

async function uniqueSlug(env: unknown, base: string): Promise<string> {
  let slug = base
  let attempt = 0
  while (true) {
    const existing = await queryOne(env as { DB?: D1Database }, 'SELECT id FROM bookings WHERE slug = ?', [slug])
    if (!existing) return slug
    attempt++
    slug = `${base}-${attempt}`
  }
}

type Bindings = {
  DB?: D1Database
  ENVIRONMENT: string
  SMTP_HOST?: string
  SMTP_PORT?: string
  SMTP_USER?: string
  SMTP_PASS?: string
  BREVO_API_KEY?: string
  SMTP_FROM?: string
  APP_URL?: string
  STORAGE?: R2Bucket
}

export const bookingsRoutes = new Hono<{ Bindings: Bindings }>()

async function sendQuestionnaireNotificationForBooking(env: Bindings, requestUrl: string, opts: {
  naam: string
  datum: string
  isUpdate: boolean
  formulaUpgrade: boolean
  earlyReceptionAfterContract: boolean
}) {
  const brevoApiKey = env.BREVO_API_KEY || env.SMTP_PASS
  if (!env.SMTP_USER || !brevoApiKey) return
  const cfg: SmtpConfig = {
    host: env.SMTP_HOST || 'smtp.gmail.com',
    port: parseInt(env.SMTP_PORT || '587'),
    user: env.SMTP_USER,
    pass: brevoApiKey,
    from: env.SMTP_FROM || env.SMTP_USER,
  }
  await sendUpdateNotification(cfg, {
    ...opts,
    appUrl: publicAppUrl(env, requestUrl),
  })
}

const bookingListColumns: Record<string, string> = {
  id: '0',
  feest_datum: "''",
  type_feest: "'Algemeen'",
  status_contract: '0',
  status_voorschot: '0',
  status_vragenlijst: '0',
  naam_organisator: "''",
  naam_partner1: 'NULL',
  naam_partner2: 'NULL',
  email: "''",
  telefoon: "''",
  locatie_naam: 'NULL',
  aantal_gasten: 'NULL',
  thema: 'NULL',
  einduur: 'NULL',
  slug: 'NULL',
  access_token: 'NULL',
  portal_title: 'NULL',
  extra_prijzen: 'NULL',
  contract_info_unlocked: '0',
  is_aanvraag: '0',
  is_afgewezen: '0',
  afgewezen_reden: 'NULL',
  created_at: 'NULL',
  vragenlijst_updated_at: 'NULL',
  vragenlijst_first_submitted_at: 'NULL',
  aanvraag_reminder_sent_at: 'NULL',
  review_sent_at: 'NULL',
  feest_herinnering_sent_at: 'NULL',
  voorschot_documenten_klaar_op: 'NULL',
  voorschot_reminder_sent_at: 'NULL',
  wedding_meeting_at: '(SELECT meeting_at FROM wedding_meetings wm WHERE wm.booking_id = bookings.id)',
  wedding_meeting_note: '(SELECT note FROM wedding_meetings wm WHERE wm.booking_id = bookings.id)',
  vragenlijst_diff: 'NULL',
  intake_status: "(SELECT intake_status FROM gmail_intakes gi WHERE gi.booking_id = bookings.id)",
  intake_issues: "(SELECT issues FROM gmail_intakes gi WHERE gi.booking_id = bookings.id)",
  source_received_at: "(SELECT received_at FROM gmail_intakes gi WHERE gi.booking_id = bookings.id)",
}

async function bookingColumnSet(env: Bindings) {
  const rows = await query<{ name: string }>(env, 'PRAGMA table_info(bookings)')
  return new Set(rows.map(r => r.name))
}

// Deze instellingen staan apart omdat oudere D1-tabellen tegen de SQLite-kolomlimiet zitten.
async function ensureEarlyReceptionSettingsTable(env: Bindings) {
  await execute(env, `
    CREATE TABLE IF NOT EXISTS booking_early_reception_settings (
      booking_id INTEGER PRIMARY KEY,
      early_reception INTEGER NOT NULL DEFAULT 0,
      after_contract INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (booking_id) REFERENCES bookings(id)
    )
  `)
  const columns = await bookingColumnSet(env)
  if (columns.has('vroeger_aanwezig_receptie') && columns.has('vroeger_aanwezig_receptie_na_contract')) {
    await execute(env, `
      INSERT OR IGNORE INTO booking_early_reception_settings (booking_id, early_reception, after_contract)
      SELECT id, COALESCE(vroeger_aanwezig_receptie, 0), COALESCE(vroeger_aanwezig_receptie_na_contract, 0)
      FROM bookings
    `)
  }
}

async function saveEarlyReceptionSettings(env: Bindings, bookingId: string, earlyReception: unknown, afterContract: unknown) {
  await ensureEarlyReceptionSettingsTable(env)
  await execute(env, `
    INSERT INTO booking_early_reception_settings (booking_id, early_reception, after_contract, updated_at)
    VALUES (?, ?, ?, datetime('now'))
    ON CONFLICT(booking_id) DO UPDATE SET
      early_reception = excluded.early_reception,
      after_contract = excluded.after_contract,
      updated_at = datetime('now')
  `, [bookingId, enabledFlag(earlyReception) ? 1 : 0, enabledFlag(afterContract) ? 1 : 0])
}

// Houd de voorschotdocumentdatum buiten bookings: die tabel heeft de SQLite-kolomlimiet bereikt.
async function ensureVoorschotReadinessTable(env: Bindings) {
  await execute(env, `
    CREATE TABLE IF NOT EXISTS booking_document_readiness (
      booking_id INTEGER PRIMARY KEY,
      ready_at TEXT NOT NULL,
      FOREIGN KEY (booking_id) REFERENCES bookings(id)
    )
  `)
}

async function ensureBookingEmailRemindersTable(env: Bindings) {
  await execute(env, `
    CREATE TABLE IF NOT EXISTS booking_email_reminders (
      booking_id INTEGER PRIMARY KEY,
      voorschot_reminder_sent_at TEXT NOT NULL,
      FOREIGN KEY (booking_id) REFERENCES bookings(id)
    )
  `)
}

async function ensureContractUnlocksTable(env: Bindings) {
  await execute(env, `
    CREATE TABLE IF NOT EXISTS booking_contract_unlocks (
      booking_id INTEGER PRIMARY KEY,
      unlocked INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
  `)
}

function bookingSelectField(name: string, fallback: string, existing: Set<string>) {
  if (name === 'vroeger_aanwezig_receptie') {
    const legacyValue = existing.has(name) ? 'bookings.vroeger_aanwezig_receptie' : 'NULL'
    return `COALESCE((SELECT early_reception FROM booking_early_reception_settings ers WHERE ers.booking_id = bookings.id), ${legacyValue}, 0) AS vroeger_aanwezig_receptie`
  }
  if (name === 'vroeger_aanwezig_receptie_na_contract') {
    const legacyValue = existing.has(name) ? 'bookings.vroeger_aanwezig_receptie_na_contract' : 'NULL'
    return `COALESCE((SELECT after_contract FROM booking_early_reception_settings ers WHERE ers.booking_id = bookings.id), ${legacyValue}, 0) AS vroeger_aanwezig_receptie_na_contract`
  }
  if (name === 'voorschot_documenten_klaar_op') {
    const legacyValue = existing.has(name) ? 'bookings.voorschot_documenten_klaar_op' : 'NULL'
    return `COALESCE((SELECT ready_at FROM booking_document_readiness dr WHERE dr.booking_id = bookings.id), ${legacyValue}) AS voorschot_documenten_klaar_op`
  }
  if (name === 'voorschot_reminder_sent_at') {
    return `(SELECT voorschot_reminder_sent_at FROM booking_email_reminders er WHERE er.booking_id = bookings.id) AS voorschot_reminder_sent_at`
  }
  if (name === 'contract_info_unlocked') {
    const legacyValue = existing.has(name) ? 'bookings.contract_info_unlocked' : '0'
    return `COALESCE((SELECT unlocked FROM booking_contract_unlocks cu WHERE cu.booking_id = bookings.id), ${legacyValue}, 0) AS contract_info_unlocked`
  }
  return existing.has(name) ? name : `${fallback} AS ${name}`
}

async function setContractUnlockState(env: Bindings, bookingId: string, unlocked: unknown) {
  await ensureContractUnlocksTable(env)
  await execute(env, `
    INSERT INTO booking_contract_unlocks (booking_id, unlocked, updated_at)
    VALUES (?, ?, datetime('now'))
    ON CONFLICT(booking_id) DO UPDATE SET
      unlocked = excluded.unlocked,
      updated_at = datetime('now')
  `, [bookingId, unlocked ? 1 : 0])
}

async function bookingListSelectSql(env: Bindings) {
  await ensureVoorschotReadinessTable(env)
  await ensureBookingEmailRemindersTable(env)
  await ensureWeddingMeetingsTable(env)
  await ensureContractUnlocksTable(env)
  await ensureGmailIntakeTables(env)
  const existing = await bookingColumnSet(env)
  const fields = Object.entries(bookingListColumns).map(([name, fallback]) =>
    bookingSelectField(name, fallback, existing)
  )
  // De dashboardlijst krijgt ook documentvlaggen mee, zonder de grote PDF-data op te halen.
  fields.push(existing.has('contract_pdf')
    ? "CASE WHEN contract_pdf IS NOT NULL AND contract_pdf != '' THEN 1 ELSE 0 END AS has_contract_pdf"
    : '0 AS has_contract_pdf')
  fields.push(existing.has('billit_factuur_pdf')
    ? "CASE WHEN billit_factuur_pdf IS NOT NULL AND billit_factuur_pdf != '' THEN 1 ELSE 0 END AS has_billit_factuur_pdf"
    : '0 AS has_billit_factuur_pdf')
  const orderBy = existing.has('feest_datum') ? 'ORDER BY feest_datum ASC' : 'ORDER BY id ASC'
  return `SELECT ${fields.join(', ')} FROM bookings ${orderBy}`
}

const bookingDetailColumns: Record<string, string> = {
  ...bookingListColumns,
  bedrijfsnaam: 'NULL',
  btw_nr: 'NULL',
  adres_organisator: 'NULL',
  locatie_adres: 'NULL',
  publiek_leeftijd: 'NULL',
  werk_partner1: 'NULL',
  werk_partner2: 'NULL',
  hobbys_interesses: 'NULL',
  leeftijd_partner1: 'NULL',
  leeftijd_partner2: 'NULL',
  extra_koppel_info: 'NULL',
  anderstalige_gasten: 'NULL',
  anderstalige_talen: 'NULL',
  parkeren_info: 'NULL',
  gelijkvloers: '1',
  backup_contact_naam: 'NULL',
  backup_contact_telefoon: 'NULL',
  verzoeknummers: "'Ja'",
  vroeger_aanwezig_receptie: '0',
  vroeger_aanwezig_receptie_na_contract: '0',
  uur_ceremonie: 'NULL',
  uur_receptie: 'NULL',
  uur_receptie_einde: 'NULL',
  uur_receptie2: 'NULL',
  uur_receptie2_einde: 'NULL',
  uur_diner: 'NULL',
  uur_dessert: 'NULL',
  uur_dansfeest: 'NULL',
  uur_midnightsnack: 'NULL',
  planning_extra: 'NULL',
  einde_feest: 'NULL',
  top_genres: 'NULL',
  top_genres_extra: 'NULL',
  flop_genres: 'NULL',
  flop_genres_extra: 'NULL',
  must_play: 'NULL',
  do_not_play: 'NULL',
  spotify_link: 'NULL',
  muziek_receptie: 'NULL',
  muziek_receptie_extra: 'NULL',
  muziek_diner: 'NULL',
  muziek_diner_extra: 'NULL',
  intrede_zaal_nummer: 'NULL',
  intrede_eretafel_nummer: 'NULL',
  intrede_bridesmaids_nummer: 'NULL',
  intrede_groomsmen_nummer: 'NULL',
  intrede_koppel_nummer: 'NULL',
  intrede_anders_nummer: 'NULL',
  intrede_taart_nummer: 'NULL',
  openingsdans_nummer: 'NULL',
  tweede_dans_nummer: 'NULL',
  boeket_werpen_nummer: 'NULL',
  verjaardag_naam_leeftijd: 'NULL',
  zaal_contact: 'NULL',
  leveranciers_info: 'NULL',
  geluidsbeperking_info: 'NULL',
  wifi_code: 'NULL',
  speakers_aanwezig: '0',
  licht_aanwezig: '0',
  micro_aanwezig: '0',
  dj_booth_aanwezig: '0',
  uplights_aanwezig: '0',
  speakers_buiten: '0',
  ceremonie_set: '0',
  digital_booth: '0',
  retro_booth: '0',
  draadloze_speaker: '0',
  karaoke: '0',
  toestemming_foto: 'NULL',
  opmerkingen: 'NULL',
  zaal_fotos: 'NULL',
  uitnodiging_files: 'NULL',
  handtekening_klant: 'NULL',
  totaalprijs: '0',
  basisprijs: '0',
  extra_prijzen: 'NULL',
  voorschot_instructies: 'NULL',
  billit_factuur_naam: 'NULL',
  venue_id: 'NULL',
  feedback_vragenlijst: 'NULL',
  feedback_herkomst: 'NULL',
  updated_at: 'NULL',
  source_account: "(SELECT source_account FROM gmail_intakes gi WHERE gi.booking_id = bookings.id)",
  source_sender: "(SELECT source_sender FROM gmail_intakes gi WHERE gi.booking_id = bookings.id)",
  source_subject: "(SELECT source_subject FROM gmail_intakes gi WHERE gi.booking_id = bookings.id)",
  source_original_message: "(SELECT original_message FROM gmail_intakes gi WHERE gi.booking_id = bookings.id)",
}

async function bookingDetailSelectFields(env: Bindings) {
  await ensureVoorschotReadinessTable(env)
  await ensureBookingEmailRemindersTable(env)
  await ensureEarlyReceptionSettingsTable(env)
  await ensureWeddingMeetingsTable(env)
  await ensureContractUnlocksTable(env)
  await ensureGmailIntakeTables(env)
  const existing = await bookingColumnSet(env)
  const fields = Object.entries(bookingDetailColumns).map(([name, fallback]) =>
    bookingSelectField(name, fallback, existing)
  )
  fields.push(existing.has('contract_pdf')
    ? `CASE WHEN contract_pdf IS NOT NULL AND contract_pdf != '' THEN 1 ELSE 0 END as has_contract_pdf`
    : `0 as has_contract_pdf`)
  fields.push(existing.has('billit_factuur_pdf')
    ? `CASE WHEN billit_factuur_pdf IS NOT NULL AND billit_factuur_pdf != '' THEN 1 ELSE 0 END as has_billit_factuur_pdf`
    : `0 as has_billit_factuur_pdf`)
  return { fields, existing }
}

function chunkArray<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = []
  for (let i = 0; i < items.length; i += size) chunks.push(items.slice(i, i + size))
  return chunks
}

// Initialize tables
bookingsRoutes.post('/init', async (c) => {
  // Venues tabel aanmaken (vóór bookings zodat FK constraint klopt)
  const venuesSql = `
    CREATE TABLE IF NOT EXISTS venues (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      naam TEXT NOT NULL,
      adres TEXT,
      capaciteit INTEGER,
      contact_naam TEXT,
      contact_telefoon TEXT,
      contact_email TEXT,
      geluidsbeperking INTEGER DEFAULT 0,
      geluidsbeperking_db INTEGER,
      speakers_aanwezig INTEGER DEFAULT 0,
      licht_aanwezig INTEGER DEFAULT 0,
      micro_aanwezig INTEGER DEFAULT 0,
      dj_booth_aanwezig INTEGER DEFAULT 0,
      uplights_aanwezig INTEGER DEFAULT 0,
      speakers_buiten INTEGER DEFAULT 0,
      parkeren_info TEXT,
      gelijkvloers INTEGER DEFAULT 1,
      wifi_code TEXT,
      fotos TEXT,
      notities TEXT,
      afstand_km REAL,
      rijtijd_min INTEGER,
      website TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    )
  `
  try { await execute(c.env, venuesSql) } catch { /* already exists */ }
  // Migraties voor bestaande venues tabel
  const venuesMigrations = [
    `ALTER TABLE venues ADD COLUMN afstand_km REAL`,
    `ALTER TABLE venues ADD COLUMN rijtijd_min INTEGER`,
    `ALTER TABLE venues ADD COLUMN website TEXT`,
    `ALTER TABLE venues ADD COLUMN contact_email TEXT`,
  ]
  for (const m of venuesMigrations) {
    try { await execute(c.env, m) } catch { /* already exists */ }
  }

  const sql = `
    CREATE TABLE IF NOT EXISTS bookings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      -- Toegang
      access_token TEXT UNIQUE,
      slug TEXT UNIQUE,
      -- Beheer
      feest_datum TEXT NOT NULL,
      type_feest TEXT NOT NULL DEFAULT 'Algemeen',
      status_contract INTEGER NOT NULL DEFAULT 0,
      status_voorschot INTEGER NOT NULL DEFAULT 0,
      status_vragenlijst INTEGER NOT NULL DEFAULT 0,
      -- Trouw-afspraak
      wedding_meeting_at TEXT,
      wedding_meeting_note TEXT,
      -- Contact
      naam_organisator TEXT,
      bedrijfsnaam TEXT,
      email TEXT,
      telefoon TEXT,
      locatie_naam TEXT,
      aantal_gasten INTEGER,
      thema TEXT,
      -- Planning
      uur_ceremonie TEXT,
      uur_receptie TEXT,
      uur_diner TEXT,
      uur_dessert TEXT,
      uur_dansfeest TEXT,
      uur_midnightsnack TEXT,
      einduur TEXT,
      -- Muziek
      top_genres TEXT,
      flop_genres TEXT,
      must_play TEXT,
      do_not_play TEXT,
      spotify_link TEXT,
      muziek_diner TEXT,
      intrede_zaal_nummer TEXT,
      intrede_taart_nummer TEXT,
      openingsdans_nummer TEXT,
      tweede_dans_nummer TEXT,
      boeket_werpen_nummer TEXT,
      verjaardag_naam_leeftijd TEXT,
      -- Logistiek
      parkeren_info TEXT,
      gelijkvloers INTEGER DEFAULT 1,
      backup_contact_naam TEXT,
      backup_contact_telefoon TEXT,
      verzoeknummers TEXT DEFAULT 'Ja',
      -- Zaal & Techniek
      zaal_contact TEXT,
      leveranciers_info TEXT,
      geluidsbeperking_info TEXT,
      wifi_code TEXT,
      speakers_aanwezig INTEGER DEFAULT 0,
      licht_aanwezig INTEGER DEFAULT 0,
      micro_aanwezig INTEGER DEFAULT 0,
      dj_booth_aanwezig INTEGER DEFAULT 0,
      uplights_aanwezig INTEGER DEFAULT 0,
      speakers_buiten INTEGER DEFAULT 0,
      -- Extra's
      ceremonie_set INTEGER DEFAULT 0,
      digital_booth INTEGER DEFAULT 0,
      retro_booth INTEGER DEFAULT 0,
      draadloze_speaker INTEGER DEFAULT 0,
      karaoke INTEGER DEFAULT 0,
      -- Meta
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    )
  `
  try {
    await execute(c.env, sql)
    await ensureGmailIntakeTables(c.env)
    // Migrations: add new columns to existing databases (safe to re-run)
    const migrations = [
      `ALTER TABLE bookings ADD COLUMN parkeren_info TEXT`,
      `ALTER TABLE bookings ADD COLUMN gelijkvloers INTEGER DEFAULT 1`,
      `ALTER TABLE bookings ADD COLUMN backup_contact_naam TEXT`,
      `ALTER TABLE bookings ADD COLUMN backup_contact_telefoon TEXT`,
      `ALTER TABLE bookings ADD COLUMN verzoeknummers TEXT DEFAULT 'Ja'`,
      `ALTER TABLE bookings ADD COLUMN access_token TEXT`,
      `ALTER TABLE bookings ADD COLUMN slug TEXT`,
      `ALTER TABLE bookings ADD COLUMN totaalprijs REAL DEFAULT 0`,
      `ALTER TABLE bookings ADD COLUMN adres_organisator TEXT`,
      `ALTER TABLE bookings ADD COLUMN voorschot_instructies TEXT`,
      `ALTER TABLE bookings ADD COLUMN billit_factuur_pdf TEXT`,
      `ALTER TABLE bookings ADD COLUMN billit_factuur_naam TEXT`,
      `ALTER TABLE bookings ADD COLUMN locatie_adres TEXT`,
      `ALTER TABLE bookings ADD COLUMN opmerkingen TEXT`,
      `ALTER TABLE bookings ADD COLUMN contract_pdf TEXT`,
      `ALTER TABLE bookings ADD COLUMN zaal_fotos TEXT`,
      `ALTER TABLE bookings ADD COLUMN uitnodiging_files TEXT`,
      `ALTER TABLE bookings ADD COLUMN handtekening_klant TEXT`,
      `ALTER TABLE bookings ADD COLUMN basisprijs REAL DEFAULT 0`,
      `ALTER TABLE bookings ADD COLUMN extra_prijzen TEXT`,
      `ALTER TABLE bookings ADD COLUMN naam_partner1 TEXT`,
      `ALTER TABLE bookings ADD COLUMN naam_partner2 TEXT`,
      `ALTER TABLE bookings ADD COLUMN is_aanvraag INTEGER NOT NULL DEFAULT 0`,
      // Nieuwe velden — receptie tijden
      `ALTER TABLE bookings ADD COLUMN uur_receptie_einde TEXT`,
      `ALTER TABLE bookings ADD COLUMN uur_receptie2 TEXT`,
      `ALTER TABLE bookings ADD COLUMN uur_receptie2_einde TEXT`,
      // Muziek extra
      `ALTER TABLE bookings ADD COLUMN muziek_receptie TEXT`,
      `ALTER TABLE bookings ADD COLUMN muziek_receptie_extra TEXT`,
      `ALTER TABLE bookings ADD COLUMN muziek_diner_extra TEXT`,
      // Intredes
      `ALTER TABLE bookings ADD COLUMN intrede_eretafel_nummer TEXT`,
      `ALTER TABLE bookings ADD COLUMN intrede_bridesmaids_nummer TEXT`,
      `ALTER TABLE bookings ADD COLUMN intrede_groomsmen_nummer TEXT`,
      `ALTER TABLE bookings ADD COLUMN intrede_koppel_nummer TEXT`,
      `ALTER TABLE bookings ADD COLUMN intrede_anders_nummer TEXT`,
      // Planning & genres extra
      `ALTER TABLE bookings ADD COLUMN planning_extra TEXT`,
      `ALTER TABLE bookings ADD COLUMN top_genres_extra TEXT`,
      `ALTER TABLE bookings ADD COLUMN flop_genres_extra TEXT`,
      `ALTER TABLE bookings ADD COLUMN einde_feest TEXT`,
      `ALTER TABLE bookings ADD COLUMN publiek_leeftijd TEXT`,
      `ALTER TABLE bookings ADD COLUMN werk_partner1 TEXT`,
      `ALTER TABLE bookings ADD COLUMN werk_partner2 TEXT`,
      `ALTER TABLE bookings ADD COLUMN hobbys_interesses TEXT`,
      `ALTER TABLE bookings ADD COLUMN leeftijd_partner1 INTEGER`,
      `ALTER TABLE bookings ADD COLUMN leeftijd_partner2 INTEGER`,
      `ALTER TABLE bookings ADD COLUMN extra_koppel_info TEXT`,
      `ALTER TABLE bookings ADD COLUMN anderstalige_gasten TEXT`,
      `ALTER TABLE bookings ADD COLUMN anderstalige_talen TEXT`,
      `ALTER TABLE bookings ADD COLUMN btw_nr TEXT`,
      `ALTER TABLE bookings ADD COLUMN toestemming_foto INTEGER DEFAULT NULL`,
      // Melding: tijdstip waarop klant de vragenlijst (opnieuw) indiende (alleen aanpassingen na eerste invulling)
      `ALTER TABLE bookings ADD COLUMN vragenlijst_updated_at TEXT`,
      // Tijdstip eerste invulling (eenmalig ingesteld, nooit overschreven)
      `ALTER TABLE bookings ADD COLUMN vragenlijst_first_submitted_at TEXT`,
      // Aanvraag herinnering
      `ALTER TABLE bookings ADD COLUMN aanvraag_reminder_sent_at TEXT`,
      // Review mail
      `ALTER TABLE bookings ADD COLUMN review_sent_at TEXT`,
      // Feest nadert herinnering
      `ALTER TABLE bookings ADD COLUMN feest_herinnering_sent_at TEXT`,
      // Startdatum opvolging voorschot zodra overeenkomst én factuur klaarstaan
      `ALTER TABLE bookings ADD COLUMN voorschot_documenten_klaar_op TEXT`,
      // Trouw-afspraak met koppel
      `ALTER TABLE bookings ADD COLUMN wedding_meeting_at TEXT`,
      `ALTER TABLE bookings ADD COLUMN wedding_meeting_note TEXT`,
      // Vragenlijst diff — JSON met gewijzigde velden (oud → nieuw)
      `ALTER TABLE bookings ADD COLUMN vragenlijst_diff TEXT`,
      // Venue koppeling
      `ALTER TABLE bookings ADD COLUMN venue_id INTEGER`,
      // Klant feedback na vragenlijst
      `ALTER TABLE bookings ADD COLUMN feedback_vragenlijst TEXT`,
      `ALTER TABLE bookings ADD COLUMN feedback_herkomst TEXT`,
      // Afgewezen aanvragen
      `ALTER TABLE bookings ADD COLUMN is_afgewezen INTEGER NOT NULL DEFAULT 0`,
      `ALTER TABLE bookings ADD COLUMN afgewezen_reden TEXT`,
      // Klantportaal
      `ALTER TABLE bookings ADD COLUMN portal_title TEXT`,
      `ALTER TABLE bookings ADD COLUMN leveranciers_info TEXT`,
      `ALTER TABLE bookings ADD COLUMN werk_partner1 TEXT`,
      `ALTER TABLE bookings ADD COLUMN werk_partner2 TEXT`,
      `ALTER TABLE bookings ADD COLUMN hobbys_interesses TEXT`,
      `ALTER TABLE bookings ADD COLUMN leeftijd_partner1 INTEGER`,
      `ALTER TABLE bookings ADD COLUMN leeftijd_partner2 INTEGER`,
      `ALTER TABLE bookings ADD COLUMN extra_koppel_info TEXT`,
      `ALTER TABLE bookings ADD COLUMN anderstalige_gasten TEXT`,
      `ALTER TABLE bookings ADD COLUMN anderstalige_talen TEXT`,
    ]
    for (const m of migrations) {
      try { await execute(c.env, m) } catch { /* column already exists */ }
    }
    // Bestaande boekingen met beide documenten krijgen een startdatum bij de eerste migratie.
    try {
      await execute(c.env, `UPDATE bookings SET voorschot_documenten_klaar_op = datetime('now')
        WHERE (voorschot_documenten_klaar_op IS NULL OR voorschot_documenten_klaar_op = '')
          AND contract_pdf IS NOT NULL AND contract_pdf != ''
          AND billit_factuur_pdf IS NOT NULL AND billit_factuur_pdf != ''`)
    } catch { /* oudere database of kolom nog niet beschikbaar */ }
    // Contract Info tabel — korte, aparte input voor contract/PDF/factuur flows
    await execute(c.env, `
      CREATE TABLE IF NOT EXISTS booking_contract_info (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        booking_id INTEGER NOT NULL UNIQUE,
        naam TEXT,
        partner1_voornaam TEXT,
        partner1_achternaam TEXT,
        partner2_voornaam TEXT,
        partner2_achternaam TEXT,
        email TEXT,
        gsm TEXT,
        klant_adres TEXT,
        event_type TEXT,
        event_datum TEXT,
        locatie_naam TEXT,
        locatie_adres TEXT,
        geluid_voorzien INTEGER DEFAULT 0,
        licht_voorzien INTEGER DEFAULT 0,
        dj_booth_nodig INTEGER DEFAULT 0,
        afgesproken_prijs REAL,
        voorschot_bedrag REAL,
        contract_ready INTEGER DEFAULT 0,
        contract_info_notified_at TEXT,
        notes TEXT,
        created_at TEXT DEFAULT (datetime('now')),
        updated_at TEXT DEFAULT (datetime('now')),
        FOREIGN KEY (booking_id) REFERENCES bookings(id)
      )
    `)
    try { await execute(c.env, `ALTER TABLE booking_contract_info ADD COLUMN klant_adres TEXT`) } catch { /* already exists */ }
    try { await execute(c.env, `ALTER TABLE booking_contract_info ADD COLUMN contract_info_notified_at TEXT`) } catch { /* already exists */ }

    // Backfill access_token + slug for existing rows that don't have them yet
    const missing = await query<{ id: number; naam_organisator: string; feest_datum: string; type_feest: string }>(
      c.env,
      `SELECT id, naam_organisator, feest_datum, type_feest FROM bookings WHERE access_token IS NULL OR access_token = ''`
    )
    for (const row of missing) {
      const token = generateToken()
      const baseSlug = slugify(row.naam_organisator || `boeking-${row.id}`, row.feest_datum, row.type_feest)
      const finalSlug = await uniqueSlug(c.env, baseSlug)
      await execute(c.env, `UPDATE bookings SET access_token = ?, slug = ? WHERE id = ?`, [token, finalSlug, row.id])
    }
    return c.json({ success: true, message: 'Database initialized' })
  } catch (e: any) {
    return c.json({ success: false, error: e.message }, 500)
  }
})

// Get all bookings
bookingsRoutes.get('/', async (c) => {
  try {
    if (!c.env.DB && c.env.STORAGE) {
      const bookings = await readCloudBookings(c.env)
      // R2-boekingen die al beide documenten bevatten krijgen bij eerste weergave
      // een startdatum; nieuwe uploads worden exact op het tweede document gestempeld.
      for (const booking of bookings) {
        if (booking.contract_pdf && booking.billit_factuur_pdf && !booking.voorschot_documenten_klaar_op && booking.id) {
          const readyAt = new Date().toISOString()
          await patchCloudBooking(c.env, booking.id, { voorschot_documenten_klaar_op: readyAt })
          booking.voorschot_documenten_klaar_op = readyAt
        }
      }
      return c.json({ bookings, storage: 'r2' })
    }
    if (c.env.DB) {
      try {
        await runGmailImportIfDue(c.env)
      } catch (error) {
        console.error('Gmail-controle bij dashboardload mislukt', error instanceof Error ? error.message : String(error))
      }
    }
    const sql = await bookingListSelectSql(c.env)
    const columns = await bookingColumnSet(c.env)
    if (columns.has('contract_pdf') && columns.has('billit_factuur_pdf')) {
      await execute(c.env, `
        INSERT OR IGNORE INTO booking_document_readiness (booking_id, ready_at)
        SELECT id, datetime('now') FROM bookings
        WHERE contract_pdf IS NOT NULL AND contract_pdf != ''
          AND billit_factuur_pdf IS NOT NULL AND billit_factuur_pdf != ''
      `)
    }
    const bookings = await query<Record<string, any>>(c.env, sql)
    return c.json({ bookings })
  } catch (e: any) {
    return c.json({ bookings: [], error: e?.message || 'Database query failed' }, 500)
  }
})


async function ensureContractPartnerNames(env: Bindings) {
  for (const key of partnerNameKeys) {
    try { await execute(env, 'ALTER TABLE booking_contract_info ADD COLUMN '+key+' TEXT') } catch { /* column already exists */ }
  }
}
async function contractIdentityBooking(env: Bindings, id: string) {
  const cols=await bookingColumnSet(env)
  const fields=['type_feest','naam_partner1','naam_partner2','status_contract','status_vragenlijst','vragenlijst_updated_at','vragenlijst_first_submitted_at']
  const sql=fields.map(k=>cols.has(k)?k:'NULL AS '+k).join(',')
  return queryOne<Record<string,unknown>>(env,'SELECT '+sql+','+(cols.has('contract_pdf')?"CASE WHEN contract_pdf IS NOT NULL AND contract_pdf != '' THEN 1 ELSE 0 END":"0")+' AS has_contract_pdf FROM bookings WHERE id=?',[id])
}

// Contract Info workspace — apart van de uitgebreide vragenlijst
bookingsRoutes.get('/:id/contract-info', async (c) => {
  const id = c.req.param('id')
  await execute(c.env, `
    CREATE TABLE IF NOT EXISTS booking_contract_info (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      booking_id INTEGER NOT NULL UNIQUE,
      naam TEXT,
      partner1_voornaam TEXT,
      partner1_achternaam TEXT,
      partner2_voornaam TEXT,
      partner2_achternaam TEXT,
      email TEXT,
      gsm TEXT,
      klant_adres TEXT,
      event_type TEXT,
      event_datum TEXT,
      locatie_naam TEXT,
      locatie_adres TEXT,
      aantal_gasten INTEGER,
      uur_dansfeest TEXT,
      geluid_voorzien INTEGER DEFAULT 0,
      licht_voorzien INTEGER DEFAULT 0,
      dj_booth_nodig INTEGER DEFAULT 0,
      afgesproken_prijs REAL,
      voorschot_bedrag REAL,
      contract_ready INTEGER DEFAULT 0,
      notes TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (booking_id) REFERENCES bookings(id)
    )
  `)
  try { await execute(c.env, `ALTER TABLE booking_contract_info ADD COLUMN klant_adres TEXT`) } catch { /* already exists */ }
  try { await execute(c.env, `ALTER TABLE booking_contract_info ADD COLUMN aantal_gasten INTEGER`) } catch { /* already exists */ }
  try { await execute(c.env, `ALTER TABLE booking_contract_info ADD COLUMN uur_dansfeest TEXT`) } catch { /* already exists */ }
  try { await execute(c.env, `ALTER TABLE booking_contract_info ADD COLUMN contract_info_notified_at TEXT`) } catch { /* already exists */ }

  await ensureContractPartnerNames(c.env)
  const identity=await contractIdentityBooking(c.env,id)
  if(!identity)return c.json({error:'Boeking niet gevonden'},404)
  const contacts = identity.type_feest==='Trouw' ? await readContacts(c.env,id) : null
  const extraContact = contacts ? {second_email:contacts.second_email,second_phone:contacts.second_phone} : {}
  const existing = await queryOne<Record<string, unknown>>(c.env, `SELECT * FROM booking_contract_info WHERE booking_id = ?`, [id])
  if (existing) {
    const bookingFinancial = await queryOne<Record<string, unknown>>(c.env, `
      SELECT totaalprijs, basisprijs, extra_prijzen, ceremonie_set, digital_booth, retro_booth, draadloze_speaker, karaoke
      FROM bookings WHERE id = ?
    `, [id])
    return c.json({
      contract_info: {
        ...existing,
        ...extraContact,
        requires_partner_names: needsPartnerNames(identity,existing,existing.event_type || identity.type_feest),
        ...(needsPartnerNames(identity,existing,existing.event_type || identity.type_feest)&&!completePartnerNames(existing)?prefillPartnerNames(identity):{}),
        ...(bookingFinancial || {}),
        afgesproken_prijs: bookingFinancial?.totaalprijs ?? null,
      },
    })
  }

  const b = await queryOne<{
    id: number
    naam_organisator: string | null
    naam_partner1: string | null
    naam_partner2: string | null
    email: string | null
    telefoon: string | null
    adres_organisator: string | null
    type_feest: string | null
    feest_datum: string | null
    locatie_naam: string | null
    locatie_adres: string | null
    speakers_aanwezig: number | null
    licht_aanwezig: number | null
    dj_booth_aanwezig: number | null
    aantal_gasten: number | null
    uur_dansfeest: string | null
    totaalprijs: number | null
    basisprijs: number | null
    extra_prijzen: string | null
    ceremonie_set: number | null
    digital_booth: number | null
    retro_booth: number | null
    draadloze_speaker: number | null
    karaoke: number | null
  }>(c.env, `
    SELECT id, naam_organisator, naam_partner1, naam_partner2, email, telefoon, adres_organisator,
           type_feest, feest_datum, locatie_naam, locatie_adres,
           speakers_aanwezig, licht_aanwezig, dj_booth_aanwezig, aantal_gasten, uur_dansfeest, totaalprijs, basisprijs, extra_prijzen,
           ceremonie_set, digital_booth, retro_booth, draadloze_speaker, karaoke
    FROM bookings WHERE id = ?
  `, [id])
  if (!b) return c.json({ error: 'Boeking niet gevonden' }, 404)

  const naam = (b.naam_partner1 || b.naam_partner2)
    ? [b.naam_partner1, b.naam_partner2].filter(Boolean).join(' & ')
    : b.naam_organisator || ''

  return c.json({
    contract_info: {
      booking_id: b.id,
      naam,
      ...extraContact,
      requires_partner_names: needsPartnerNames(identity,null),
      ...(needsPartnerNames(identity,null)?prefillPartnerNames(identity):{}),
      email: b.email || '',
      gsm: b.telefoon || '',
      klant_adres: b.adres_organisator || '',
      event_type: b.type_feest || '',
      event_datum: b.feest_datum || '',
      locatie_naam: b.locatie_naam || '',
      locatie_adres: b.locatie_adres || '',
      aantal_gasten: b.aantal_gasten || null,
      uur_dansfeest: b.uur_dansfeest || '',
      geluid_voorzien: b.speakers_aanwezig ? 1 : 0,
      licht_voorzien: b.licht_aanwezig ? 1 : 0,
      dj_booth_nodig: b.dj_booth_aanwezig ? 1 : 0,
      afgesproken_prijs: b.totaalprijs ?? b.basisprijs ?? null,
      voorschot_bedrag: null,
      basisprijs: b.basisprijs || null,
      extra_prijzen: b.extra_prijzen || '{}',
      ceremonie_set: b.ceremonie_set ? 1 : 0,
      digital_booth: b.digital_booth ? 1 : 0,
      retro_booth: b.retro_booth ? 1 : 0,
      draadloze_speaker: b.draadloze_speaker ? 1 : 0,
      karaoke: b.karaoke ? 1 : 0,
      contract_ready: 0,
      notes: ''
    }
  })
})

bookingsRoutes.put('/:id/contract-info', async (c) => {
  try {
  const id = c.req.param('id')
  const body = await c.req.json()
  await ensureEarlyReceptionSettingsTable(c.env)
  const bool = (v: unknown) => (v ? 1 : 0)

  await execute(c.env, `
    CREATE TABLE IF NOT EXISTS booking_contract_info (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      booking_id INTEGER NOT NULL UNIQUE,
      naam TEXT,
      partner1_voornaam TEXT,
      partner1_achternaam TEXT,
      partner2_voornaam TEXT,
      partner2_achternaam TEXT,
      email TEXT,
      gsm TEXT,
      klant_adres TEXT,
      event_type TEXT,
      event_datum TEXT,
      locatie_naam TEXT,
      locatie_adres TEXT,
      aantal_gasten INTEGER,
      uur_dansfeest TEXT,
      geluid_voorzien INTEGER DEFAULT 0,
      licht_voorzien INTEGER DEFAULT 0,
      dj_booth_nodig INTEGER DEFAULT 0,
      afgesproken_prijs REAL,
      voorschot_bedrag REAL,
      contract_ready INTEGER DEFAULT 0,
      notes TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (booking_id) REFERENCES bookings(id)
    )
  `)
  try { await execute(c.env, `ALTER TABLE booking_contract_info ADD COLUMN klant_adres TEXT`) } catch { /* already exists */ }
  try { await execute(c.env, `ALTER TABLE booking_contract_info ADD COLUMN aantal_gasten INTEGER`) } catch { /* already exists */ }
  try { await execute(c.env, `ALTER TABLE booking_contract_info ADD COLUMN uur_dansfeest TEXT`) } catch { /* already exists */ }
  try { await execute(c.env, `ALTER TABLE booking_contract_info ADD COLUMN contract_info_notified_at TEXT`) } catch { /* already exists */ }

  await ensureContractPartnerNames(c.env)
  const identity=await contractIdentityBooking(c.env,id)
  if(!identity)return c.json({success:false,error:'Boeking niet gevonden.'},404)
  const existingBeforeSave = await queryOne<Record<string,unknown>>(
    c.env, `SELECT * FROM booking_contract_info WHERE booking_id = ?`, [id]
  )
  const weddingNamesRequired=needsPartnerNames(identity,existingBeforeSave,body.event_type || identity.type_feest)
  const names=normalizedPartnerNames(body)
  if(weddingNamesRequired&&!completePartnerNames(names)){
    return c.json({success:false,error:'Vul de voornaam en achternaam van beide partners in.'},400)
  }
  if(weddingNamesRequired)body.naam=fullPartnerNames(names).join(' & ')
  // Optional second contact uses the shared Communication settings; never overwrite preferences or group links.
  let extraContact: ReturnType<typeof validateContacts> | null = null
  if((body.event_type || identity.type_feest)==='Trouw' && (body.second_email || body.second_phone)){
    const current=await readContacts(c.env,id)
    try{
      extraContact=validateContacts({...current,second_email:body.second_email||current.second_email,second_phone:body.second_phone||current.second_phone,second_name:current.second_name||(weddingNamesRequired?fullPartnerNames(names)[1]:'')})
    }catch(error){return c.json({success:false,error:error instanceof Error?error.message:'Ongeldige tweede contactgegevens.'},400)}
  }

  await execute(c.env, `
    INSERT INTO booking_contract_info (
      booking_id, naam, email, gsm, klant_adres, event_type, event_datum, locatie_naam, locatie_adres,
      aantal_gasten, uur_dansfeest, geluid_voorzien, licht_voorzien, dj_booth_nodig,
      contract_ready, notes, partner1_voornaam, partner1_achternaam, partner2_voornaam, partner2_achternaam, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
    ON CONFLICT(booking_id) DO UPDATE SET
      naam = excluded.naam,
      email = excluded.email,
      gsm = excluded.gsm,
      klant_adres = excluded.klant_adres,
      event_type = excluded.event_type,
      event_datum = excluded.event_datum,
      locatie_naam = excluded.locatie_naam,
      locatie_adres = excluded.locatie_adres,
      aantal_gasten = excluded.aantal_gasten,
      uur_dansfeest = excluded.uur_dansfeest,
      geluid_voorzien = excluded.geluid_voorzien,
      licht_voorzien = excluded.licht_voorzien,
      dj_booth_nodig = excluded.dj_booth_nodig,
      contract_ready = excluded.contract_ready,
      notes = excluded.notes,
      partner1_voornaam = COALESCE(excluded.partner1_voornaam,booking_contract_info.partner1_voornaam),
      partner1_achternaam = COALESCE(excluded.partner1_achternaam,booking_contract_info.partner1_achternaam),
      partner2_voornaam = COALESCE(excluded.partner2_voornaam,booking_contract_info.partner2_voornaam),
      partner2_achternaam = COALESCE(excluded.partner2_achternaam,booking_contract_info.partner2_achternaam),
      updated_at = datetime('now')
  `, [
    id,
    body.naam ?? null,
    body.email ?? null,
    body.gsm ?? null,
    body.klant_adres ?? null,
    body.event_type ?? null,
    body.event_datum ?? null,
    body.locatie_naam ?? null,
    body.locatie_adres ?? null,
    body.aantal_gasten === '' || body.aantal_gasten == null ? null : Number(body.aantal_gasten),
    body.uur_dansfeest ?? null,
    bool(body.geluid_voorzien),
    bool(body.licht_voorzien),
    bool(body.dj_booth_nodig),
    body.contract_ready ? 1 : 0,
    body.notes ?? null,
    ...partnerNameKeys.map(k=>weddingNamesRequired?names[k]:null),
  ])

  // Sync veilige basisvelden naar bookings, zodat de bestaande vragenlijst deze info overneemt.
  const syncFields: string[] = []
  const syncValues: unknown[] = []
  const addText = (field: string, value: unknown) => {
    if (typeof value === 'string' && value.trim() !== '') {
      syncFields.push(`${field} = ?`)
      syncValues.push(value.trim())
    }
  }
  addText('naam_organisator', body.naam)
  if(weddingNamesRequired){
    const [partner1,partner2]=fullPartnerNames(names)
    addText('naam_partner1',partner1)
    addText('naam_partner2',partner2)
    if((await bookingColumnSet(c.env)).has('portal_title'))addText('portal_title',partnerPortalTitle(names))
  }
  addText('email', body.email)
  addText('telefoon', body.gsm)
  addText('adres_organisator', body.klant_adres)
  addText('type_feest', body.event_type)
  addText('feest_datum', body.event_datum)
  addText('locatie_naam', body.locatie_naam)
  addText('locatie_adres', body.locatie_adres)
  addText('uur_dansfeest', body.uur_dansfeest)
  if (body.aantal_gasten !== undefined) { syncFields.push('aantal_gasten = ?'); syncValues.push(body.aantal_gasten === '' || body.aantal_gasten == null ? null : Number(body.aantal_gasten)) }
  if (body.geluid_voorzien !== undefined) { syncFields.push('speakers_aanwezig = ?'); syncValues.push(bool(body.geluid_voorzien)) }
  if (body.licht_voorzien !== undefined) { syncFields.push('licht_aanwezig = ?'); syncValues.push(bool(body.licht_voorzien)) }
  if (body.dj_booth_nodig !== undefined) { syncFields.push('dj_booth_aanwezig = ?'); syncValues.push(bool(body.dj_booth_nodig)) }
  if (syncFields.length > 0) {
    syncFields.push("updated_at = datetime('now')")
    syncValues.push(id)
    await execute(c.env, `UPDATE bookings SET ${syncFields.join(', ')} WHERE id = ?`, syncValues)
  }

  // Zorg dat prijsvelden uit nieuwere CRM-versies bestaan, ook wanneer de klantpagina
  // wordt geopend op een bestaande D1-database die de algemene booking-migraties nog niet uitvoerde.
  // Sla de formule en prijs mee op in dezelfde aanvraag als de Contract Info.
  // Zo is er geen tweede PATCH nodig die de klant achteraf een foutmelding kan geven.
  if (body.basisprijs !== undefined || body.extra_prijzen !== undefined) {
    const existingPricing = await queryOne<Record<string, unknown>>(c.env, `
      SELECT type_feest, basisprijs, extra_prijzen, ceremonie_set, digital_booth, retro_booth, draadloze_speaker, karaoke,
        COALESCE((SELECT early_reception FROM booking_early_reception_settings ers WHERE ers.booking_id = bookings.id), 0) AS vroeger_aanwezig_receptie
      FROM bookings WHERE id = ?
    `, [id])
    const basisprijs = body.basisprijs !== undefined
      ? Number(body.basisprijs)
      : Number(existingPricing?.basisprijs || 0)
    const extra_prijzen = body.extra_prijzen !== undefined
      ? String(body.extra_prijzen)
      : String(existingPricing?.extra_prijzen || '{}')
    const totaalprijs = calculateStoredBookingTotal({
      ...(existingPricing || {}),
      type_feest: body.event_type || existingPricing?.type_feest,
      basisprijs,
      extra_prijzen,
    })
    await execute(c.env, `
      UPDATE bookings
      SET basisprijs = ?, extra_prijzen = ?, totaalprijs = ?, updated_at = datetime('now')
      WHERE id = ?
    `, [basisprijs, extra_prijzen, totaalprijs, id])
  }

  if(extraContact)await execute(c.env,`INSERT INTO booking_contacts (booking_id,second_name,second_email,second_phone) VALUES (?,?,?,?)
    ON CONFLICT(booking_id) DO UPDATE SET second_name=CASE WHEN booking_contacts.second_name='' THEN excluded.second_name ELSE booking_contacts.second_name END,second_email=excluded.second_email,second_phone=excluded.second_phone`,
    [id,extraContact.second_name,extraContact.second_email,extraContact.second_phone])

  // Stuur één automatische mail naar DJ zodra het contractformulier volledig is ingevuld.
  // Belangrijk: ContractInfoForm autosavet na volledige invulling; daarom bewaren we
  // contract_info_notified_at zodat dezelfde boeking niet bij elke latere autosave opnieuw mailt.
  const requiredComplete = !!(
    String(body.naam || '').trim() &&
    String(body.email || '').trim() &&
    String(body.gsm || '').trim() &&
    String(body.klant_adres || '').trim() &&
    String(body.event_type || '').trim() &&
    String(body.event_datum || '').trim() &&
    String(body.locatie_naam || '').trim() &&
    String(body.locatie_adres || '').trim()
  )

  const brevoApiKey = c.env.BREVO_API_KEY || c.env.SMTP_PASS
  const shouldNotifyContractComplete = body._notify_contract_complete === 1 || body._notify_contract_complete === true
  if (shouldNotifyContractComplete && requiredComplete && !existingBeforeSave?.contract_info_notified_at && c.env.SMTP_USER && brevoApiKey) {
    try {
      const cfg: SmtpConfig = {
        host: c.env.SMTP_HOST || 'smtp.gmail.com',
        port: parseInt(c.env.SMTP_PORT || '587'),
        user: c.env.SMTP_USER,
        pass: brevoApiKey,
        from: c.env.SMTP_FROM || c.env.SMTP_USER,
        brevoApiKey,
      }
      const appUrl = publicAppUrl(c.env, c.req.url)
      await sendContractInfoNotification(cfg, {
        naam: String(body.naam || 'Klant'),
        email: String(body.email || ''),
        gsm: String(body.gsm || ''),
        eventType: String(body.event_type || ''),
        eventDatum: String(body.event_datum || ''),
        locatieNaam: String(body.locatie_naam || ''),
        locatieAdres: String(body.locatie_adres || ''),
        appUrl,
        bookingUrl: `${appUrl}/boeking/${id}`,
      })
      await execute(c.env, `UPDATE booking_contract_info SET contract_info_notified_at = datetime('now') WHERE booking_id = ?`, [id])
    } catch (e) {
      console.error('Contract Info notificatie e-mail mislukt:', e)
    }
  }

  return c.json({ success: true })
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error)
    console.error('Contract Info opslaan mislukt:', message, error)
    return c.json({ success: false, error: message || 'Onbekende serverfout bij opslaan Contract Info.' }, 500)
  }
})
// Get single booking — accepts either numeric id OR slug OR access_token
bookingsRoutes.get('/:ref', async (c) => {
  const ref = c.req.param('ref')
  const isNumeric = /^\d+$/.test(ref)
  if (!c.env.DB && c.env.STORAGE) {
    const booking = await findCloudBooking(c.env, ref)
    if (!booking) return c.json({ error: 'Booking not found' }, 404)
    return c.json({ booking, storage: 'r2' })
  }
  try {
    const { fields, existing } = await bookingDetailSelectFields(c.env)
    let where = ''
    let params: unknown[] = []
    if (isNumeric) {
      where = 'id = ?'
      params = [ref]
    } else if (existing.has('slug') && existing.has('access_token')) {
      where = 'slug = ? OR access_token = ?'
      params = [ref, ref]
    } else if (existing.has('slug')) {
      where = 'slug = ?'
      params = [ref]
    } else if (existing.has('access_token')) {
      where = 'access_token = ?'
      params = [ref]
    } else {
      return c.json({ error: 'Not found' }, 404)
    }

    // D1/SQLite can reject very wide result sets. Fetch details in smaller
    // chunks and merge them into one object, so old wide CRM databases still open.
    const chunks = chunkArray(fields, 55)
    let booking: Record<string, unknown> | null = null
    for (const chunk of chunks) {
      const row = await queryOne<Record<string, unknown>>(c.env, `SELECT ${chunk.join(', ')} FROM bookings WHERE ${where}`, params)
      if (!row) return c.json({ error: 'Not found' }, 404)
      booking = { ...(booking || {}), ...row }
    }
    return c.json({ booking })
  } catch (e: any) {
    return c.json({ error: e?.message || 'Database query failed' }, 500)
  }
})

// Get PDF on demand (by numeric id, slug or access_token) — returns base64
bookingsRoutes.get('/:ref/pdf/:type', async (c) => {
  const ref = c.req.param('ref')
  const type = c.req.param('type') // 'contract' or 'factuur'
  const col = type === 'contract' ? 'contract_pdf' : 'billit_factuur_pdf'
  if (!c.env.DB && c.env.STORAGE) {
    const booking = await findCloudBooking(c.env, ref)
    const pdf = booking?.[col]
    if (!pdf) return c.json({ error: 'Not found' }, 404)
    return c.json({ pdf })
  }
  const isNumeric = /^\d+$/.test(ref)
  const row = isNumeric
    ? await queryOne(c.env, `SELECT ${col} as pdf FROM bookings WHERE id = ?`, [ref])
    : await queryOne(c.env, `SELECT ${col} as pdf FROM bookings WHERE slug = ? OR access_token = ?`, [ref, ref])
  if (!row || !row.pdf) return c.json({ error: 'Not found' }, 404)
  return c.json({ pdf: row.pdf })
})

// Create booking (DJ side)
bookingsRoutes.post('/', async (c) => {
  const body = await c.req.json()
  if (!c.env.DB && c.env.STORAGE) {
    const booking = await createCloudBooking(c.env, {
      ...body,
      totaalprijs: calculateStoredBookingTotal(body),
    })
    return c.json({ success: true, id: booking.id, slug: booking.slug, access_token: booking.access_token, storage: 'r2' })
  }
  const naam = body.naam_organisator || ''
  const type = body.type_feest || 'Algemeen'
  const datum = body.feest_datum || ''
  const token = generateToken()
  // For weddings, use partner names for the slug if available
  const p1 = (body.naam_partner1 || '').split(' ')[0]
  const p2 = (body.naam_partner2 || '').split(' ')[0]
  const slugNaam = (type === 'Trouw' && (p1 || p2))
    ? [p1, p2].filter(Boolean).join('-en-')
    : naam || 'boeking'
  const baseSlug = slugify(slugNaam, datum, type)
  const finalSlug = await uniqueSlug(c.env, baseSlug)
  const isAanvraag = body.is_aanvraag ? 1 : 0
  const totaalprijs = calculateStoredBookingTotal(body)
  // Auto-resolve venue_id: gebruik meegegeven id of zoek op naam
  let venueId: number | null = body.venue_id ?? null
  if (!venueId && body.locatie_naam) {
    const match = matchVenue({ locatie_naam: body.locatie_naam, locatie_adres: body.locatie_adres }, await query<VenueIdentity>(c.env,
      `SELECT id, naam, adres FROM venues`))
    if (match?.id) venueId = match.id
  }
  const result = await execute(c.env, `
    INSERT INTO bookings (feest_datum, type_feest, naam_organisator, naam_partner1, naam_partner2, email, telefoon, adres_organisator, btw_nr, access_token, slug, basisprijs, extra_prijzen, totaalprijs, verjaardag_naam_leeftijd, is_aanvraag, locatie_naam, locatie_adres, speakers_aanwezig, licht_aanwezig, dj_booth_aanwezig, opmerkingen, venue_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `, [datum, type, naam, body.naam_partner1 ?? null, body.naam_partner2 ?? null, body.email || '', body.telefoon || '', body.adres_organisator ?? null, body.btw_nr ?? null, token, finalSlug, body.basisprijs ?? null, body.extra_prijzen ?? null, totaalprijs, body.verjaardag_naam_leeftijd ?? null, isAanvraag, body.locatie_naam ?? null, body.locatie_adres ?? null, body.speakers_aanwezig ? 1 : 0, body.licht_aanwezig ? 1 : 0, body.dj_booth_aanwezig ? 1 : 0, body.opmerkingen ?? null, venueId])
  return c.json({ success: true, id: result.lastRowId, slug: finalSlug, access_token: token })
})


// Update klantportaal titel
bookingsRoutes.patch('/:id/portal', async (c) => {
  const id = c.req.param('id')
  const body = await c.req.json()
  if (!c.env.DB && c.env.STORAGE) {
    await patchCloudBooking(c.env, id, { portal_title: body.portal_title || null })
    return c.json({ success: true, storage: 'r2' })
  }
  await execute(c.env, `UPDATE bookings SET portal_title = ?, updated_at = datetime('now') WHERE id = ?`, [body.portal_title || null, id])
  return c.json({ success: true })
})

async function ensureWeddingMeetingsTable(env: Bindings) {
  await execute(env, `
    CREATE TABLE IF NOT EXISTS wedding_meetings (
      booking_id INTEGER PRIMARY KEY,
      meeting_at TEXT,
      note TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    )
  `)
}

async function ensureWeddingMeetingColumns(env: Bindings) {
  // Nieuwe installaties mogen de velden op bookings hebben, maar productie gebruikt
  // bewust de aparte wedding_meetings tabel zodat oude D1-tabellen zonder ALTER werken.
  await ensureWeddingMeetingsTable(env)
}

// Update afspraakmoment met trouwkoppel
bookingsRoutes.patch('/:id/wedding-meeting', async (c) => {
  try {
    const id = c.req.param('id')
    const body = await c.req.json()
    if (!c.env.DB && c.env.STORAGE) {
      const updated = await patchCloudBooking(c.env, id, {
        wedding_meeting_at: body.wedding_meeting_at || null,
        wedding_meeting_note: body.wedding_meeting_note || null,
      })
      if (!updated) return c.json({ success: false, error: 'Boeking niet gevonden' }, 404)
      return c.json({ success: true, storage: 'r2' })
    }
    await ensureWeddingMeetingColumns(c.env)

    const booking = await queryOne<{ id: number; type_feest: string }>(
      c.env,
      `SELECT id, type_feest FROM bookings WHERE id = ?`,
      [id]
    )
    if (!booking) return c.json({ success: false, error: 'Boeking niet gevonden' }, 404)
    if (booking.type_feest !== 'Trouw') return c.json({ success: false, error: 'Afspraak kan alleen bij trouwfeesten worden opgeslagen' }, 400)

    const meetingAt = typeof body.wedding_meeting_at === 'string' && body.wedding_meeting_at.trim()
      ? body.wedding_meeting_at.trim()
      : null
    const meetingNote = typeof body.wedding_meeting_note === 'string' && body.wedding_meeting_note.trim()
      ? body.wedding_meeting_note.trim()
      : null

    if (meetingAt || meetingNote) {
      const result = await execute(c.env, `
        INSERT INTO wedding_meetings (booking_id, meeting_at, note, updated_at)
        VALUES (?, ?, ?, datetime('now'))
        ON CONFLICT(booking_id) DO UPDATE SET
          meeting_at = excluded.meeting_at,
          note = excluded.note,
          updated_at = datetime('now')
      `, [id, meetingAt, meetingNote])
      return c.json({ success: true, changes: result.changes })
    }

    const result = await execute(c.env, `DELETE FROM wedding_meetings WHERE booking_id = ?`, [id])
    return c.json({ success: true, changes: result.changes })
  } catch (e: any) {
    console.error('Wedding meeting update failed:', e)
    return c.json({ success: false, error: e?.message || String(e) }, 500)
  }
})

// Update booking status (DJ side - contract/voorschot)
// Ensure columns used by questionnaire submissions exist, even when /init was not run after a deploy.
async function ensureQuestionnaireColumns(env: Bindings) {
  const migrations = [
    `ALTER TABLE bookings ADD COLUMN zaal_fotos TEXT`,
    `ALTER TABLE bookings ADD COLUMN uitnodiging_files TEXT`,
    `ALTER TABLE bookings ADD COLUMN toestemming_foto INTEGER DEFAULT NULL`,
    `ALTER TABLE bookings ADD COLUMN handtekening_klant TEXT`,
    `ALTER TABLE bookings ADD COLUMN vragenlijst_updated_at TEXT`,
    `ALTER TABLE bookings ADD COLUMN vragenlijst_first_submitted_at TEXT`,
    `ALTER TABLE bookings ADD COLUMN vragenlijst_diff TEXT`,
    `ALTER TABLE bookings ADD COLUMN feedback_vragenlijst TEXT`,
    `ALTER TABLE bookings ADD COLUMN feedback_herkomst TEXT`,
    `ALTER TABLE bookings ADD COLUMN leveranciers_info TEXT`,
    `ALTER TABLE bookings ADD COLUMN werk_partner1 TEXT`,
    `ALTER TABLE bookings ADD COLUMN werk_partner2 TEXT`,
    `ALTER TABLE bookings ADD COLUMN hobbys_interesses TEXT`,
    `ALTER TABLE bookings ADD COLUMN leeftijd_partner1 INTEGER`,
    `ALTER TABLE bookings ADD COLUMN leeftijd_partner2 INTEGER`,
    `ALTER TABLE bookings ADD COLUMN extra_koppel_info TEXT`,
    `ALTER TABLE bookings ADD COLUMN anderstalige_gasten TEXT`,
    `ALTER TABLE bookings ADD COLUMN anderstalige_talen TEXT`,
  ]
  for (const m of migrations) {
    try { await execute(env, m) } catch { /* column already exists */ }
  }
  await ensureEarlyReceptionSettingsTable(env)
}

bookingsRoutes.patch('/:id/status', async (c) => {
  const id = c.req.param('id')
  const body = await c.req.json()
  if (!c.env.DB && c.env.STORAGE) {
    const patch: Record<string, unknown> = {}
    if (body.status_contract !== undefined) patch.status_contract = body.status_contract ? 1 : 0
    if (body.status_voorschot !== undefined) patch.status_voorschot = body.status_voorschot ? 1 : 0
    if (body.status_vragenlijst !== undefined) patch.status_vragenlijst = body.status_vragenlijst ? 1 : 0
    if (body.is_aanvraag !== undefined) patch.is_aanvraag = body.is_aanvraag ? 1 : 0
    if (body.is_afgewezen !== undefined) patch.is_afgewezen = body.is_afgewezen ? 1 : 0
    if (body.afgewezen_reden !== undefined) patch.afgewezen_reden = body.afgewezen_reden || null
    if (body.contract_info_unlocked !== undefined) patch.contract_info_unlocked = body.contract_info_unlocked ? 1 : 0
    await patchCloudBooking(c.env, id, patch)
    return c.json({ success: true, storage: 'r2' })
  }
  const fields: string[] = []
  const values: unknown[] = []
  if (body.status_contract !== undefined) { fields.push('status_contract = ?'); values.push(body.status_contract ? 1 : 0) }
  if (body.status_voorschot !== undefined) { fields.push('status_voorschot = ?'); values.push(body.status_voorschot ? 1 : 0) }
  if (body.status_vragenlijst !== undefined) { fields.push('status_vragenlijst = ?'); values.push(body.status_vragenlijst ? 1 : 0) }
  if (body.is_aanvraag !== undefined) { fields.push('is_aanvraag = ?'); values.push(body.is_aanvraag ? 1 : 0) }
  if (body.is_afgewezen !== undefined) { fields.push('is_afgewezen = ?'); values.push(body.is_afgewezen ? 1 : 0) }
  if (body.afgewezen_reden !== undefined) { fields.push('afgewezen_reden = ?'); values.push(body.afgewezen_reden || null) }
  const updatesContractUnlock = body.contract_info_unlocked !== undefined
  if (fields.length === 0 && !updatesContractUnlock) return c.json({ error: 'No fields to update' }, 400)
  if (fields.length > 0) {
    fields.push("updated_at = datetime('now')")
    values.push(id)
    await execute(c.env, `UPDATE bookings SET ${fields.join(', ')} WHERE id = ?`, values)
  }
  if (updatesContractUnlock) await setContractUnlockState(c.env, id, body.contract_info_unlocked)
  return c.json({ success: true })
})

// Rond de manuele controle van een geïmporteerde websiteaanvraag af.
bookingsRoutes.patch('/:id/intake-status', async (c) => {
  if (!c.env.DB) return c.json({ success: false, error: 'Gmail-import is alleen beschikbaar met D1.' }, 501)
  const id = c.req.param('id')
  const body = await c.req.json() as { status?: string }
  if (body.status !== 'nieuw') return c.json({ success: false, error: 'Ongeldige importstatus.' }, 400)
  await ensureGmailIntakeTables(c.env)
  const result = await execute(c.env, `
    UPDATE gmail_intakes
    SET intake_status = 'nieuw', issues = '[]', updated_at = datetime('now')
    WHERE booking_id = ? AND decision = 'imported'
  `, [id])
  if (!result.changes) return c.json({ success: false, error: 'Geen Gmail-aanvraag gevonden.' }, 404)
  return c.json({ success: true })
})

// A submitted questionnaire may complete missing venue facts, not overwrite
// curated facts or transfer event-specific equipment, photos or personal notes.
async function syncQuestionnaireVenue(env: Bindings, booking: Record<string, unknown>, submitted: Record<string, unknown>) {
  if (!Object.hasOwn(submitted, 'locatie_naam') || !booking.id) return
  const location = { locatie_naam: String(booking.locatie_naam || ''), locatie_adres: String(booking.locatie_adres || '') }
  const venues = !env.DB && env.STORAGE
    ? await readCloudVenues(env)
    : await query<VenueIdentity & Record<string, unknown>>(env, 'SELECT * FROM venues')
  const venue = matchVenue(location, venues)
  if (!venue?.id) {
    if (booking.venue_id) {
      if (!env.DB && env.STORAGE) await patchCloudBooking(env, String(booking.id), { venue_id: null })
      else await execute(env, 'UPDATE bookings SET venue_id = NULL WHERE id = ?', [booking.id])
    }
    return
  }
  const patch = venueEnrichment(venue, submitted)
  if (!env.DB && env.STORAGE) {
    if (Object.keys(patch).length) await patchCloudVenue(env, venue.id, patch)
    await patchCloudBooking(env, String(booking.id), { venue_id: venue.id })
  } else {
    // Recheck emptiness in SQL to avoid replacing an intervening admin edit.
    const fields = Object.keys(patch)
    if (fields.length) {
      const sets = fields.map(key => key === 'geluidsbeperking'
        ? 'geluidsbeperking = CASE WHEN geluidsbeperking_db IS NULL THEN ? ELSE geluidsbeperking END'
        : `${key} = CASE WHEN ${key} IS NULL OR TRIM(CAST(${key} AS TEXT)) = '' THEN ? ELSE ${key} END`)
      await execute(env, `UPDATE venues SET ${sets.join(', ')} WHERE id = ?`, [...fields.map(key => patch[key]), venue.id])
    }
    await execute(env, 'UPDATE bookings SET venue_id = ? WHERE id = ?', [venue.id, booking.id])
  }
}

// Public: Submit customer questionnaire (accepts numeric id, slug, or access_token)
bookingsRoutes.put('/:ref/questionnaire', async (c) => {
  const ref = c.req.param('ref')
  let body: Record<string, unknown>
  try {
    const raw = await c.req.json() as Record<string, unknown>
    // Vervang '__checked__' sentinel (aangevinkt maar leeg) door null
    body = Object.fromEntries(
      Object.entries(raw).map(([k, v]) => [k, v === '__checked__' ? null : v])
    )
  } catch (e: unknown) {
    return c.json({ success: false, error: 'Invalid JSON: ' + String(e) }, 400)
  }

  const earlyReceptionChoiceProvided = Object.prototype.hasOwnProperty.call(body, 'vroeger_aanwezig_receptie')
  const earlyReceptionRequested = enabledFlag(body.vroeger_aanwezig_receptie)
  const questionnaireIsUpdate = body._is_update === 1
  delete body._formula_upgrade_reason
  delete body.vroeger_aanwezig_receptie_na_contract
  let formulaUpgraded = false
  let earlyReceptionPriceChangeAfterContract = false

  // Een publieke vragenlijst mag nooit financiële, status-, document- of
  // identificatievelden van de boeking overschrijven (ook niet in R2 fallback).
  for (const protectedField of [
    'id', 'slug', 'access_token', 'venue_id', 'basisprijs', 'extra_prijzen', 'totaalprijs',
    'status_contract', 'status_voorschot', 'is_aanvraag', 'is_afgewezen',
    'contract_pdf', 'billit_factuur_pdf', 'billit_factuur_naam',
    'contract_info_unlocked', 'created_at', 'updated_at',
  ]) {
    delete body[protectedField]
  }

  if (!c.env.DB && c.env.STORAGE) {
    const existing = await findCloudBooking(c.env, ref)
    if (!existing) return c.json({ success: false, error: 'Boeking niet gevonden' }, 404)
    const isGeneralParty = String(existing.type_feest || body.type_feest || '') !== 'Trouw'
    const wasEarlyReception = enabledFlag(existing.vroeger_aanwezig_receptie)
    const contractAlreadyCreated = enabledFlag(existing.status_contract) || Boolean(existing.contract_pdf)
    if (earlyReceptionChoiceProvided) {
      body.vroeger_aanwezig_receptie = isGeneralParty && earlyReceptionRequested ? 1 : 0
      body.vroeger_aanwezig_receptie_na_contract = isGeneralParty && earlyReceptionRequested
        ? (!wasEarlyReception && contractAlreadyCreated ? 1 : enabledFlag(existing.vroeger_aanwezig_receptie_na_contract) ? 1 : 0)
        : 0
      earlyReceptionPriceChangeAfterContract = !wasEarlyReception
        && enabledFlag(body.vroeger_aanwezig_receptie)
        && contractAlreadyCreated
    }
    const source = { ...existing, ...body }
    const formulaUpgrade = upgradeWeddingFormulaForHallEntrance(source)
    formulaUpgraded = !!formulaUpgrade
    const patch: Record<string, unknown> = {
      ...body,
      ...(formulaUpgrade || { totaalprijs: calculateStoredBookingTotal(source) }),
      status_vragenlijst: 1,
      vragenlijst_updated_at: new Date().toISOString(),
    }
    if (existing && !existing.vragenlijst_first_submitted_at) patch.vragenlijst_first_submitted_at = new Date().toISOString()
    const updated = await patchCloudBooking(c.env, ref, patch)
    if (!updated) return c.json({ success: false, error: 'Boeking niet gevonden' }, 404)
    try { await syncQuestionnaireVenue(c.env, updated, body) } catch (e) { console.error('Zaalkoppeling mislukt:', e) }
    try {
      await sendQuestionnaireNotificationForBooking(c.env, c.req.url, {
        naam: String(updated.naam_organisator || updated.naam_partner1 || 'Klant'),
        datum: String(updated.feest_datum || ''),
        isUpdate: questionnaireIsUpdate,
        formulaUpgrade: formulaUpgraded,
        earlyReceptionAfterContract: earlyReceptionPriceChangeAfterContract,
      })
    } catch (e) {
      console.error('Vragenlijst notificatie e-mail mislukt:', e)
    }
    return c.json({ success: true, storage: 'r2' })
  }
  await ensureQuestionnaireColumns(c.env)
  const questionnaireColumns = await bookingColumnSet(c.env)
  const hasLeveranciersInfo = questionnaireColumns.has('leveranciers_info')

  const hasBodyField = (field: string) => Object.prototype.hasOwnProperty.call(body, field)
  const boolField = (v: unknown) => (v ? 1 : 0)
  const optionalBool = (field: string) => hasBodyField(field) ? boolField(body[field]) : null
  const isUpdate = questionnaireIsUpdate

  // Resolve ref → WHERE clause
  const isNumeric = /^\d+$/.test(ref)
  const where = isNumeric ? 'id = ?' : '(slug = ? OR access_token = ?)'
  const whereParams = isNumeric ? [ref] : [ref, ref]

  const currentReceptionState = await queryOne<Record<string, unknown>>(c.env, `
    SELECT type_feest,
      COALESCE((SELECT early_reception FROM booking_early_reception_settings ers WHERE ers.booking_id = bookings.id), 0) AS vroeger_aanwezig_receptie,
      COALESCE((SELECT after_contract FROM booking_early_reception_settings ers WHERE ers.booking_id = bookings.id), 0) AS vroeger_aanwezig_receptie_na_contract,
      status_contract, contract_pdf
    FROM bookings WHERE ${where}
  `, whereParams)
  if (earlyReceptionChoiceProvided && currentReceptionState) {
    const isGeneralParty = String(currentReceptionState.type_feest || '') !== 'Trouw'
    const wasEarlyReception = enabledFlag(currentReceptionState.vroeger_aanwezig_receptie)
    const contractAlreadyCreated = enabledFlag(currentReceptionState.status_contract) || Boolean(currentReceptionState.contract_pdf)
    body.vroeger_aanwezig_receptie = isGeneralParty && earlyReceptionRequested ? 1 : 0
    body.vroeger_aanwezig_receptie_na_contract = isGeneralParty && earlyReceptionRequested
      ? (!wasEarlyReception && contractAlreadyCreated ? 1 : enabledFlag(currentReceptionState.vroeger_aanwezig_receptie_na_contract) ? 1 : 0)
      : 0
    earlyReceptionPriceChangeAfterContract = !wasEarlyReception
      && enabledFlag(body.vroeger_aanwezig_receptie)
      && contractAlreadyCreated
  }

  // Haal huidige waarden op vóór de update zodat we een diff kunnen berekenen
  const diffFields = [
    'naam_organisator','naam_partner1','naam_partner2','email','telefoon','adres_organisator',
    'locatie_naam','locatie_adres','aantal_gasten','thema','publiek_leeftijd','parkeren_info',
    'backup_contact_naam','backup_contact_telefoon','verzoeknummers','vroeger_aanwezig_receptie',
    'uur_ceremonie','uur_receptie','uur_receptie_einde','uur_receptie2','uur_receptie2_einde',
    'uur_diner','uur_dessert','uur_dansfeest','uur_midnightsnack','einduur','planning_extra','einde_feest',
    'top_genres','top_genres_extra','flop_genres','flop_genres_extra','must_play','do_not_play',
    'spotify_link','muziek_receptie','muziek_receptie_extra','muziek_diner','muziek_diner_extra',
    'intrede_zaal_nummer','intrede_eretafel_nummer','intrede_bridesmaids_nummer',
    'intrede_groomsmen_nummer','intrede_koppel_nummer','intrede_anders_nummer','intrede_taart_nummer',
    'openingsdans_nummer','tweede_dans_nummer','boeket_werpen_nummer','verjaardag_naam_leeftijd',
    'zaal_contact', ...(hasLeveranciersInfo ? ['leveranciers_info'] : []), 'geluidsbeperking_info','wifi_code',
    'speakers_aanwezig','licht_aanwezig','micro_aanwezig','dj_booth_aanwezig','uplights_aanwezig','speakers_buiten',
    'ceremonie_set','digital_booth','retro_booth','draadloze_speaker','karaoke',
    'toestemming_foto','opmerkingen'
  ]
  const oldRow = isUpdate
    ? await queryOne<Record<string, unknown>>(c.env, `SELECT ${diffFields.map(field => field === 'vroeger_aanwezig_receptie'
      ? 'COALESCE((SELECT early_reception FROM booking_early_reception_settings ers WHERE ers.booking_id = bookings.id), 0) AS vroeger_aanwezig_receptie'
      : field).join(', ')} FROM bookings WHERE ${where}`, whereParams)
    : null

  try {
  const questionnaireUpdate = await execute(c.env, `
    UPDATE bookings SET
      naam_organisator = COALESCE(?, naam_organisator), naam_partner1 = COALESCE(?, naam_partner1), naam_partner2 = COALESCE(?, naam_partner2), bedrijfsnaam = COALESCE(?, bedrijfsnaam), btw_nr = COALESCE(?, btw_nr), email = COALESCE(?, email), telefoon = COALESCE(?, telefoon),
      adres_organisator = COALESCE(?, adres_organisator),
      locatie_naam = COALESCE(?, locatie_naam), locatie_adres = COALESCE(?, locatie_adres), aantal_gasten = COALESCE(?, aantal_gasten), thema = COALESCE(?, thema), publiek_leeftijd = COALESCE(?, publiek_leeftijd),
      parkeren_info = COALESCE(?, parkeren_info), gelijkvloers = COALESCE(?, gelijkvloers),
      backup_contact_naam = COALESCE(?, backup_contact_naam), backup_contact_telefoon = COALESCE(?, backup_contact_telefoon),
      verzoeknummers = COALESCE(?, verzoeknummers),
      uur_ceremonie = COALESCE(?, uur_ceremonie), uur_receptie = COALESCE(?, uur_receptie), uur_receptie_einde = COALESCE(?, uur_receptie_einde),
      uur_receptie2 = COALESCE(?, uur_receptie2), uur_receptie2_einde = COALESCE(?, uur_receptie2_einde),
      uur_diner = COALESCE(?, uur_diner), uur_dessert = COALESCE(?, uur_dessert),
      uur_dansfeest = COALESCE(?, uur_dansfeest), uur_midnightsnack = COALESCE(?, uur_midnightsnack), einduur = COALESCE(?, einduur),
      top_genres = COALESCE(?, top_genres), flop_genres = COALESCE(?, flop_genres), must_play = COALESCE(?, must_play), do_not_play = COALESCE(?, do_not_play),
      spotify_link = COALESCE(?, spotify_link), muziek_receptie = COALESCE(?, muziek_receptie), muziek_receptie_extra = COALESCE(?, muziek_receptie_extra), muziek_diner = COALESCE(?, muziek_diner), muziek_diner_extra = COALESCE(?, muziek_diner_extra),
      top_genres_extra = COALESCE(?, top_genres_extra), flop_genres_extra = COALESCE(?, flop_genres_extra),
      intrede_zaal_nummer = COALESCE(?, intrede_zaal_nummer),
      intrede_eretafel_nummer = COALESCE(?, intrede_eretafel_nummer), intrede_bridesmaids_nummer = COALESCE(?, intrede_bridesmaids_nummer),
      intrede_groomsmen_nummer = COALESCE(?, intrede_groomsmen_nummer), intrede_koppel_nummer = COALESCE(?, intrede_koppel_nummer),
      intrede_anders_nummer = COALESCE(?, intrede_anders_nummer), intrede_taart_nummer = COALESCE(?, intrede_taart_nummer),
      openingsdans_nummer = COALESCE(?, openingsdans_nummer), tweede_dans_nummer = COALESCE(?, tweede_dans_nummer),
      boeket_werpen_nummer = COALESCE(?, boeket_werpen_nummer), verjaardag_naam_leeftijd = COALESCE(?, verjaardag_naam_leeftijd),
      planning_extra = COALESCE(?, planning_extra),
      einde_feest = COALESCE(?, einde_feest),
      zaal_contact = COALESCE(?, zaal_contact), ${hasLeveranciersInfo ? 'leveranciers_info = COALESCE(?, leveranciers_info),' : ''} geluidsbeperking_info = COALESCE(?, geluidsbeperking_info), wifi_code = COALESCE(?, wifi_code),
      speakers_aanwezig = COALESCE(?, speakers_aanwezig), licht_aanwezig = COALESCE(?, licht_aanwezig), micro_aanwezig = COALESCE(?, micro_aanwezig),
      dj_booth_aanwezig = COALESCE(?, dj_booth_aanwezig), uplights_aanwezig = COALESCE(?, uplights_aanwezig), speakers_buiten = COALESCE(?, speakers_buiten),
      ceremonie_set = COALESCE(?, ceremonie_set), digital_booth = COALESCE(?, digital_booth), retro_booth = COALESCE(?, retro_booth),
      draadloze_speaker = COALESCE(?, draadloze_speaker), karaoke = COALESCE(?, karaoke),
      toestemming_foto = COALESCE(?, toestemming_foto),
      opmerkingen = COALESCE(?, opmerkingen),
      zaal_fotos = COALESCE(?, zaal_fotos),
      handtekening_klant = COALESCE(?, handtekening_klant),
      feedback_vragenlijst = COALESCE(?, feedback_vragenlijst),
      feedback_herkomst = COALESCE(?, feedback_herkomst),
      status_vragenlijst = 1,
      vragenlijst_updated_at = CASE WHEN status_vragenlijst = 1 THEN datetime('now') ELSE vragenlijst_updated_at END,
      vragenlijst_first_submitted_at = CASE WHEN vragenlijst_first_submitted_at IS NULL THEN datetime('now') ELSE vragenlijst_first_submitted_at END,
      updated_at = datetime('now')
    WHERE ${where}
  `, [
    body.naam_organisator ?? null, body.naam_partner1 ?? null, body.naam_partner2 ?? null, body.bedrijfsnaam ?? null, body.btw_nr ?? null, body.email ?? null, body.telefoon ?? null,
    body.adres_organisator ?? null,
    body.locatie_naam ?? null, body.locatie_adres ?? null, body.aantal_gasten ?? null, body.thema ?? null, body.publiek_leeftijd ?? null,
    body.parkeren_info ?? null, hasBodyField('gelijkvloers') ? boolField(body.gelijkvloers) : null,
    body.backup_contact_naam ?? null, body.backup_contact_telefoon ?? null,
    hasBodyField('verzoeknummers') ? (body.verzoeknummers ?? 'Ja') : null,
    body.uur_ceremonie ?? null, body.uur_receptie ?? null, body.uur_receptie_einde ?? null,
    body.uur_receptie2 ?? null, body.uur_receptie2_einde ?? null,
    body.uur_diner ?? null, body.uur_dessert ?? null,
    body.uur_dansfeest ?? null, body.uur_midnightsnack ?? null, body.einduur ?? null,
    body.top_genres ?? null, body.flop_genres ?? null, body.must_play ?? null, body.do_not_play ?? null,
    body.spotify_link ?? null, body.muziek_receptie ?? null, body.muziek_receptie_extra ?? null, body.muziek_diner ?? null, body.muziek_diner_extra ?? null,
    body.top_genres_extra ?? null, body.flop_genres_extra ?? null,
    body.intrede_zaal_nummer ?? null,
    body.intrede_eretafel_nummer ?? null, body.intrede_bridesmaids_nummer ?? null,
    body.intrede_groomsmen_nummer ?? null, body.intrede_koppel_nummer ?? null,
    body.intrede_anders_nummer ?? null, body.intrede_taart_nummer ?? null,
    body.openingsdans_nummer ?? null, body.tweede_dans_nummer ?? null,
    body.boeket_werpen_nummer ?? null, body.verjaardag_naam_leeftijd ?? null,
    body.planning_extra ?? null,
    body.einde_feest ?? null,
    body.zaal_contact ?? null, ...(hasLeveranciersInfo ? [body.leveranciers_info ?? null] : []), body.geluidsbeperking_info ?? null, body.wifi_code ?? null,
    optionalBool('speakers_aanwezig'), optionalBool('licht_aanwezig'), optionalBool('micro_aanwezig'),
    optionalBool('dj_booth_aanwezig'), optionalBool('uplights_aanwezig'), optionalBool('speakers_buiten'),
    optionalBool('ceremonie_set'), optionalBool('digital_booth'), optionalBool('retro_booth'),
    optionalBool('draadloze_speaker'), optionalBool('karaoke'),
    hasBodyField('toestemming_foto') && body.toestemming_foto != null ? Number(body.toestemming_foto) : null,
    body.opmerkingen ?? null,
    body.zaal_fotos ?? null,
    body.handtekening_klant ?? null,
    (body as Record<string, unknown>).feedback_vragenlijst as string ?? null,
    (body as Record<string, unknown>).feedback_herkomst as string ?? null,
    ...whereParams
  ])
  if (!questionnaireUpdate.changes) {
    return c.json({ success: false, error: 'Boeking niet gevonden; je invoer is niet verwijderd.' }, 404)
  }

  if (earlyReceptionChoiceProvided) {
    const matchingBooking = await queryOne<{ id: number }>(c.env, `SELECT id FROM bookings WHERE ${where}`, whereParams)
    if (matchingBooking) {
      await saveEarlyReceptionSettings(c.env, String(matchingBooking.id),
        body.vroeger_aanwezig_receptie, body.vroeger_aanwezig_receptie_na_contract)
    }
  }

  const extraQuestionnaireFields = [
    'werk_partner1', 'werk_partner2', 'hobbys_interesses',
    'leeftijd_partner1', 'leeftijd_partner2', 'extra_koppel_info', 'anderstalige_gasten', 'anderstalige_talen'
  ]
  const extraUpdates: string[] = []
  const extraValues: unknown[] = []
  for (const field of extraQuestionnaireFields) {
    if (questionnaireColumns.has(field) && hasBodyField(field)) {
      extraUpdates.push(`${field} = COALESCE(?, ${field})`)
      const rawValue = body[field]
      extraValues.push(field.startsWith('leeftijd_') && rawValue !== '' && rawValue != null ? Number(rawValue) : rawValue ?? null)
    }
  }
  if (extraUpdates.length > 0) {
    extraValues.push(...whereParams)
    await execute(c.env, `UPDATE bookings SET ${extraUpdates.join(', ')} WHERE ${where}`, extraValues)
  }

  const pricingRow = await queryOne<Record<string, unknown>>(c.env, `
    SELECT type_feest, basisprijs, extra_prijzen, ceremonie_set, digital_booth, retro_booth, draadloze_speaker, karaoke,
      intrede_zaal_nummer, intrede_eretafel_nummer, intrede_bridesmaids_nummer, intrede_groomsmen_nummer,
      intrede_koppel_nummer, intrede_anders_nummer,
      COALESCE((SELECT early_reception FROM booking_early_reception_settings ers WHERE ers.booking_id = bookings.id), 0) AS vroeger_aanwezig_receptie
    FROM bookings WHERE ${where}
  `, whereParams)
  if (pricingRow) {
    const formulaUpgrade = upgradeWeddingFormulaForHallEntrance(pricingRow)
    formulaUpgraded = !!formulaUpgrade
    if (formulaUpgrade) {
      await execute(c.env, `
        UPDATE bookings
        SET basisprijs = ?, extra_prijzen = ?, ceremonie_set = ?, totaalprijs = ?
        WHERE ${where}
      `, [formulaUpgrade.basisprijs, formulaUpgrade.extra_prijzen, formulaUpgrade.ceremonie_set, formulaUpgrade.totaalprijs, ...whereParams])
    } else {
      await execute(c.env, `UPDATE bookings SET totaalprijs = ? WHERE ${where}`, [calculateStoredBookingTotal(pricingRow), ...whereParams])
    }
  }
  } catch (e: unknown) {
    console.error('Questionnaire UPDATE error:', e)
    return c.json({ success: false, error: String(e) }, 500)
  }

  // Bereken en sla diff op (alleen bij updates)
  if (isUpdate && oldRow) {
    const newValues: Record<string, unknown> = {
      naam_organisator: body.naam_organisator ?? null, naam_partner1: body.naam_partner1 ?? null,
      naam_partner2: body.naam_partner2 ?? null, email: body.email ?? null, telefoon: body.telefoon ?? null,
      adres_organisator: body.adres_organisator ?? null,
      locatie_naam: body.locatie_naam ?? null, locatie_adres: body.locatie_adres ?? null,
      aantal_gasten: body.aantal_gasten ?? null, thema: body.thema ?? null, publiek_leeftijd: body.publiek_leeftijd ?? null,
      parkeren_info: body.parkeren_info ?? null,
      backup_contact_naam: body.backup_contact_naam ?? null, backup_contact_telefoon: body.backup_contact_telefoon ?? null,
      verzoeknummers: hasBodyField('verzoeknummers') ? (body.verzoeknummers ?? 'Ja') : null,
      vroeger_aanwezig_receptie: earlyReceptionChoiceProvided ? (enabledFlag(body.vroeger_aanwezig_receptie) ? 1 : 0) : null,
      uur_ceremonie: body.uur_ceremonie ?? null, uur_receptie: body.uur_receptie ?? null,
      uur_receptie_einde: body.uur_receptie_einde ?? null, uur_receptie2: body.uur_receptie2 ?? null,
      uur_receptie2_einde: body.uur_receptie2_einde ?? null,
      uur_diner: body.uur_diner ?? null, uur_dessert: body.uur_dessert ?? null,
      uur_dansfeest: body.uur_dansfeest ?? null, uur_midnightsnack: body.uur_midnightsnack ?? null,
      einduur: body.einduur ?? null, planning_extra: body.planning_extra ?? null, einde_feest: body.einde_feest ?? null,
      top_genres: body.top_genres ?? null, top_genres_extra: body.top_genres_extra ?? null,
      flop_genres: body.flop_genres ?? null, flop_genres_extra: body.flop_genres_extra ?? null,
      must_play: body.must_play ?? null, do_not_play: body.do_not_play ?? null,
      spotify_link: body.spotify_link ?? null,
      muziek_receptie: body.muziek_receptie ?? null, muziek_receptie_extra: body.muziek_receptie_extra ?? null,
      muziek_diner: body.muziek_diner ?? null, muziek_diner_extra: body.muziek_diner_extra ?? null,
      intrede_zaal_nummer: body.intrede_zaal_nummer ?? null,
      intrede_eretafel_nummer: body.intrede_eretafel_nummer ?? null,
      intrede_bridesmaids_nummer: body.intrede_bridesmaids_nummer ?? null,
      intrede_groomsmen_nummer: body.intrede_groomsmen_nummer ?? null,
      intrede_koppel_nummer: body.intrede_koppel_nummer ?? null,
      intrede_anders_nummer: body.intrede_anders_nummer ?? null,
      intrede_taart_nummer: body.intrede_taart_nummer ?? null,
      openingsdans_nummer: body.openingsdans_nummer ?? null, tweede_dans_nummer: body.tweede_dans_nummer ?? null,
      boeket_werpen_nummer: body.boeket_werpen_nummer ?? null, verjaardag_naam_leeftijd: body.verjaardag_naam_leeftijd ?? null,
      zaal_contact: body.zaal_contact ?? null, ...(hasLeveranciersInfo ? { leveranciers_info: body.leveranciers_info ?? null } : {}), geluidsbeperking_info: body.geluidsbeperking_info ?? null, wifi_code: body.wifi_code ?? null,
      speakers_aanwezig: boolField(body.speakers_aanwezig), licht_aanwezig: boolField(body.licht_aanwezig),
      micro_aanwezig: boolField(body.micro_aanwezig), dj_booth_aanwezig: boolField(body.dj_booth_aanwezig),
      uplights_aanwezig: boolField(body.uplights_aanwezig), speakers_buiten: boolField(body.speakers_buiten),
      ceremonie_set: boolField(body.ceremonie_set), digital_booth: boolField(body.digital_booth),
      retro_booth: boolField(body.retro_booth), draadloze_speaker: boolField(body.draadloze_speaker), karaoke: boolField(body.karaoke),
      toestemming_foto: body.toestemming_foto != null ? Number(body.toestemming_foto) : null,
      opmerkingen: body.opmerkingen ?? null,
    }

    const diff: Record<string, { oud: unknown; nieuw: unknown }> = {}
    for (const field of diffFields) {
      const oldVal = oldRow[field] ?? null
      const newVal = newValues[field] ?? null
      const oldStr = oldVal === null || oldVal === '' ? null : String(oldVal)
      const newStr = newVal === null || newVal === '' ? null : String(newVal)
      if (oldStr !== newStr) {
        diff[field] = { oud: oldStr, nieuw: newStr }
      }
    }

    try {
      await execute(c.env, `UPDATE bookings SET vragenlijst_diff = ? WHERE ${where}`, [JSON.stringify(diff), ...whereParams])
    } catch { /* ignore diff save errors */ }
  }

  try {
    const savedBooking = await queryOne<Record<string, unknown>>(c.env, `SELECT id, locatie_naam, locatie_adres, venue_id FROM bookings WHERE ${where}`, whereParams)
    if (savedBooking) await syncQuestionnaireVenue(c.env, savedBooking, body)
  } catch (e) { console.error('Zaalkoppeling mislukt:', e) }

  // Stuur notificatie naar DJ bij elke indiening (eerste keer én aanpassingen).
  // Haal naam + datum op uit de DB zodat ze altijd correct zijn (body bevat geen feest_datum).
  try {
    const row = await queryOne<{ naam_organisator: string; naam_partner1: string; feest_datum: string }>(
      c.env,
      `SELECT naam_organisator, naam_partner1, feest_datum FROM bookings WHERE ${where}`,
      whereParams
    )
    await sendQuestionnaireNotificationForBooking(c.env, c.req.url, {
      naam: String(row?.naam_organisator || row?.naam_partner1 || 'Klant'),
      datum: String(row?.feest_datum || ''),
      isUpdate,
      formulaUpgrade: formulaUpgraded,
      earlyReceptionAfterContract: earlyReceptionPriceChangeAfterContract,
    })
  } catch (e) {
    console.error('Vragenlijst notificatie e-mail mislukt:', e)
  }

  return c.json({ success: true })
})

// Update contract info (DJ side — price, factuur PDF, instructies)
bookingsRoutes.patch('/:id/contract', async (c) => {
  const id = c.req.param('id')
  const body = await c.req.json() as Record<string, unknown>
  const { totaalprijs: _ignoredClientTotal, ...safeBody } = body
  const updatesPricing = body.basisprijs !== undefined || body.extra_prijzen !== undefined
  if (!c.env.DB && c.env.STORAGE) {
    const existing = await findCloudBooking(c.env, id)
    const patch: Record<string, unknown> = updatesPricing
      ? { ...safeBody, totaalprijs: calculateStoredBookingTotal({ ...(existing || {}), ...safeBody }) }
      : { ...safeBody }
    const nextContractPdf = safeBody.contract_pdf !== undefined ? safeBody.contract_pdf : existing?.contract_pdf
    const nextInvoicePdf = safeBody.billit_factuur_pdf !== undefined ? safeBody.billit_factuur_pdf : existing?.billit_factuur_pdf
    if (nextContractPdf && nextInvoicePdf && !existing?.voorschot_documenten_klaar_op) {
      patch.voorschot_documenten_klaar_op = new Date().toISOString()
    }
    await patchCloudBooking(c.env, id, patch)
    return c.json({ success: true, storage: 'r2' })
  }
  if (updatesPricing) await ensureEarlyReceptionSettingsTable(c.env)
  const fields: string[] = []
  const values: unknown[] = []
  if (body.basisprijs !== undefined) { fields.push('basisprijs = ?'); values.push(body.basisprijs) }
  if (body.extra_prijzen !== undefined) { fields.push('extra_prijzen = ?'); values.push(body.extra_prijzen) }
  if (updatesPricing) {
    const existing = await queryOne<Record<string, unknown>>(c.env, `
      SELECT type_feest, basisprijs, extra_prijzen, ceremonie_set, digital_booth, retro_booth, draadloze_speaker, karaoke,
        COALESCE((SELECT early_reception FROM booking_early_reception_settings ers WHERE ers.booking_id = bookings.id), 0) AS vroeger_aanwezig_receptie
      FROM bookings WHERE id = ?
    `, [id])
    fields.push('totaalprijs = ?')
    values.push(calculateStoredBookingTotal({ ...(existing || {}), ...safeBody }))
  }
  if (body.adres_organisator !== undefined) { fields.push('adres_organisator = ?'); values.push(body.adres_organisator) }
  if (body.voorschot_instructies !== undefined) { fields.push('voorschot_instructies = ?'); values.push(body.voorschot_instructies) }
  if (body.billit_factuur_pdf !== undefined) { fields.push('billit_factuur_pdf = ?'); values.push(body.billit_factuur_pdf) }
  if (body.billit_factuur_naam !== undefined) { fields.push('billit_factuur_naam = ?'); values.push(body.billit_factuur_naam) }
  if (body.contract_pdf !== undefined) { fields.push('contract_pdf = ?'); values.push(body.contract_pdf) }
  if (body.contract_pdf !== undefined || body.billit_factuur_pdf !== undefined) {
    const existingDocs = await queryOne<{ has_contract_pdf?: number; has_billit_factuur_pdf?: number }>(
      c.env,
      `SELECT
        CASE WHEN contract_pdf IS NOT NULL AND contract_pdf != '' THEN 1 ELSE 0 END AS has_contract_pdf,
        CASE WHEN billit_factuur_pdf IS NOT NULL AND billit_factuur_pdf != '' THEN 1 ELSE 0 END AS has_billit_factuur_pdf
       FROM bookings WHERE id = ?`,
      [id]
    )
    const contractPdfExists = body.contract_pdf !== undefined ? !!body.contract_pdf : !!existingDocs?.has_contract_pdf
    const invoicePdfExists = body.billit_factuur_pdf !== undefined ? !!body.billit_factuur_pdf : !!existingDocs?.has_billit_factuur_pdf
    if (contractPdfExists && invoicePdfExists) {
      await ensureVoorschotReadinessTable(c.env)
      await execute(c.env, `
        INSERT OR IGNORE INTO booking_document_readiness (booking_id, ready_at)
        VALUES (?, datetime('now'))
      `, [Number(id)])
    }
  }
  const updatesContractUnlock = body.contract_info_unlocked !== undefined
  if (fields.length === 0 && !updatesContractUnlock) return c.json({ error: 'No fields to update' }, 400)
  if (fields.length > 0) {
    fields.push("updated_at = datetime('now')")
    values.push(id)
    await execute(c.env, `UPDATE bookings SET ${fields.join(', ')} WHERE id = ?`, values)
  }
  if (updatesContractUnlock) await setContractUnlockState(c.env, id, body.contract_info_unlocked)
  return c.json({ success: true })
})

// Update basic booking info (DJ side - names, contact)
bookingsRoutes.patch('/:id/basisinfo', async (c) => {
  const id = c.req.param('id')
  const body = await c.req.json()
  if (!c.env.DB && c.env.STORAGE) {
    await patchCloudBooking(c.env, id, body)
    return c.json({ success: true, storage: 'r2' })
  }
  const fields: string[] = []
  const values: unknown[] = []
  if (body.naam_organisator !== undefined) { fields.push('naam_organisator = ?'); values.push(body.naam_organisator || null) }
  if (body.naam_partner1 !== undefined) { fields.push('naam_partner1 = ?'); values.push(body.naam_partner1 || null) }
  if (body.naam_partner2 !== undefined) { fields.push('naam_partner2 = ?'); values.push(body.naam_partner2 || null) }
  if (body.email !== undefined) { fields.push('email = ?'); values.push(body.email || null) }
  if (body.telefoon !== undefined) { fields.push('telefoon = ?'); values.push(body.telefoon || null) }
  if (body.feest_datum !== undefined) { fields.push('feest_datum = ?'); values.push(body.feest_datum || null) }
  if (body.created_at !== undefined) { fields.push('created_at = ?'); values.push(body.created_at || null) }
  if (body.type_feest !== undefined) { fields.push('type_feest = ?'); values.push(body.type_feest || 'Algemeen') }
  if (body.bedrijfsnaam !== undefined) { fields.push('bedrijfsnaam = ?'); values.push(body.bedrijfsnaam || null) }
  if (body.verjaardag_naam_leeftijd !== undefined) { fields.push('verjaardag_naam_leeftijd = ?'); values.push(body.verjaardag_naam_leeftijd || null) }
  if (body.venue_id !== undefined) {
    if (body.venue_id == null) { fields.push('venue_id = ?'); values.push(null) }
    else {
      const venue = await queryOne<{id:number;naam:string;adres:string}>(c.env, 'SELECT id,naam,adres FROM venues WHERE id = ?', [body.venue_id])
      if (!venue) return c.json({success:false,error:'Zaal niet gevonden.'},404)
      fields.push('venue_id = ?', 'locatie_naam = ?'); values.push(venue.id, venue.naam)
      if (venue.adres) {fields.push('locatie_adres = ?');values.push(venue.adres)}
    }
  }
  if (fields.length === 0) return c.json({ error: 'No fields to update' }, 400)
  fields.push("updated_at = datetime('now')")
  values.push(id)
  await execute(c.env, `UPDATE bookings SET ${fields.join(', ')} WHERE id = ?`, values)
  return c.json({ success: true })
})

// Delete booking
bookingsRoutes.delete('/:id', async (c) => {
  const id = c.req.param('id')
  if (!c.env.DB && c.env.STORAGE) {
    await deleteCloudBooking(c.env, id)
    return c.json({ success: true, storage: 'r2' })
  }
  // Ruim gekoppelde records eerst op, zodat oude D1 databases met FK constraints niet falen.
  try { await execute(c.env, 'DELETE FROM booking_files WHERE booking_id = ?', [id]) } catch { /* table may not exist */ }
  try { await execute(c.env, 'DELETE FROM booking_contract_info WHERE booking_id = ?', [id]) } catch { /* table may not exist */ }
  try { await execute(c.env, 'DELETE FROM gmail_intakes WHERE booking_id = ?', [id]) } catch { /* table may not exist */ }
  try { await execute(c.env, 'DELETE FROM booking_contract_unlocks WHERE booking_id = ?', [id]) } catch { /* table may not exist */ }
  try { await execute(c.env, 'DELETE FROM booking_contacts WHERE booking_id = ?', [id]) } catch { /* legacy database */ }
  await execute(c.env, 'DELETE FROM bookings WHERE id = ?', [id])
  return c.json({ success: true })
})
