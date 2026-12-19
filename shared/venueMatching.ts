// Use only unambiguous venue matches. Never silently mix similarly named venues.
export type VenueIdentity = { id?: number; naam: string; adres?: string | null }
export type BookingLocation = { venue_id?: number | null; locatie_naam?: string | null; locatie_adres?: string | null }

export const normalizeVenueText = (value: unknown) => String(value ?? '').trim().toLocaleLowerCase('nl-BE').replace(/[,.]/g, ' ').replace(/\s+/g, ' ')
export const blankVenueField = (value: unknown) => value == null || (typeof value === 'string' && !value.trim())

export function matchVenue<T extends VenueIdentity>(booking: BookingLocation, venues: T[]): T | undefined {
  const name = normalizeVenueText(booking.locatie_naam)
  const address = normalizeVenueText(booking.locatie_adres)
  if (!name) return undefined
  const matches = venues.filter(v => normalizeVenueText(v.naam) === name && (
    !address || !normalizeVenueText(v.adres) || normalizeVenueText(v.adres) === address
  ))
  // If multiple venues have the same name, an exact address is required.
  if (matches.length > 1 && address) {
    const exact = matches.filter(v => normalizeVenueText(v.adres) === address)
    if (exact.length === 1) return exact[0]
  }
  return matches.length === 1 ? matches[0] : undefined
}

export function venueQuestionnaireDefaults(form: Record<string, unknown>, venue: Record<string, unknown>, useKnownAccess = false) {
  const patch: Record<string, unknown> = {}
  const contact = [venue.contact_naam, venue.contact_telefoon, venue.contact_email].filter(v => !blankVenueField(v)).join(' — ')
  const limit = venue.geluidsbeperking_db ? `Geluidslimiet: ${venue.geluidsbeperking_db} dB` : venue.geluidsbeperking ? 'Er is een geluidsbeperking van toepassing' : ''
  for (const [field, value] of Object.entries({ locatie_adres: venue.adres, zaal_contact: contact, geluidsbeperking_info: limit, wifi_code: venue.wifi_code, parkeren_info: venue.parkeren_info })) {
    if (blankVenueField(form[field]) && !blankVenueField(value)) patch[field] = value
  }
  if ((useKnownAccess || blankVenueField(form.gelijkvloers)) && (venue.gelijkvloers === 0 || venue.gelijkvloers === 1)) patch.gelijkvloers = venue.gelijkvloers
  return patch
}

export function venueEnrichment(venue: Record<string, unknown>, booking: Record<string, unknown>) {
  const patch: Record<string, unknown> = {}
  const fields: Record<string, string> = { adres: 'locatie_adres', parkeren_info: 'parkeren_info', wifi_code: 'wifi_code' }
  if (['contact_naam', 'contact_telefoon', 'contact_email'].every(key => blankVenueField(venue[key]))) fields.contact_naam = 'zaal_contact'
  for (const [key, field] of Object.entries(fields)) {
    const value = booking[field]
    if (blankVenueField(venue[key]) && typeof value === 'string' && value.trim()) patch[key] = value.trim()
  }
  const limits = String(booking.geluidsbeperking_info || '').match(/\b(\d{2,3})\s*dB\b/gi)
  if (blankVenueField(venue.geluidsbeperking_db) && limits?.length === 1) {
    const db = Number(limits[0].match(/\d+/)?.[0])
    if (db >= 40 && db <= 130) { patch.geluidsbeperking_db = db; patch.geluidsbeperking = 1 }
  }
  return patch
}

// Suggestions deliberately use looser matching than automatic linking.
const searchText = (value: unknown) => normalizeVenueText(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim()
const genericWords = new Set(['zaal', 'feestzaal', 'feestzalen', 'evenementenlocatie', 'eventlocatie', 'event', 'events', 'domein', 'kasteel', 'hoeve', 'de', 'het', 'een', 'den', 'van', 'te', 'the'])
const tokens = (s: string) => s.split(' ').filter(t => t && !genericWords.has(t))
function distance(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const row = [i]
    for (let j = 1; j <= b.length; j++) row[j] = Math.min(row[j - 1] + 1, prev[j] + 1, prev[j - 1] + Number(a[i - 1] !== b[j - 1]))
    prev = row
  }
  return prev[b.length]
}
function closeWord(a: string, b: string) {
  if (a === b) return true
  const length = Math.min(a.length, b.length)
  return length >= 4 && distance(a, b) <= (length >= 7 ? 2 : 1)
}
export function rankVenueSuggestions<T extends VenueIdentity>(query: string, venues: T[], limit = 8): T[] {
  const q = searchText(query).slice(0, 200)
  if (q.length < 2) return []
  const qt = tokens(q)
  return venues.map(v => {
    const name = searchText(v.naam)
    const nt = tokens(name)
    let score = 0
    if (q === name) score = 100
    else if (name.includes(q)) score = 85
    else if (q.includes(name) && name.length >= 4) score = 80
    else if (qt.length && nt.length) {
      const covered = qt.filter(t => nt.some(n => closeWord(t, n))).length
      const reverse = nt.filter(n => qt.some(t => closeWord(t, n))).length
      if (covered === qt.length || reverse === nt.length) score = 60 + 15 * Math.min(covered / qt.length, reverse / nt.length)
      else if (covered >= 2 && covered / qt.length >= .6) score = 45 + covered
    }
    if (!score && searchText(v.adres).includes(q)) score = 35
    return { v, score }
  }).filter(x => x.score > 0).sort((a,b) => b.score - a.score || a.v.naam.localeCompare(b.v.naam, 'nl')).slice(0,limit).map(x => x.v)
}
