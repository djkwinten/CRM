export const partnerNameKeys = ['partner1_voornaam','partner1_achternaam','partner2_voornaam','partner2_achternaam'] as const
export type PartnerNameKey = typeof partnerNameKeys[number]
export type PartnerNames = Partial<Record<PartnerNameKey, string | null>>
const text = (value: unknown) => typeof value === 'string' ? value.trim() : ''
export function normalizedPartnerNames(info: Record<string, unknown> | PartnerNames) {
  return Object.fromEntries(partnerNameKeys.map(k=>[k,text(info[k])])) as Record<PartnerNameKey,string>
}
export function completePartnerNames(info: PartnerNames | null | undefined) {
  return !!info && partnerNameKeys.every(k=>typeof info[k]==='string' && /\p{L}/u.test(info[k]!.trim()) && info[k]!.trim().length<=120 && !/[&\r\n\x00]/.test(info[k]!))
}
export function fullPartnerNames(info: PartnerNames) {
  const n=normalizedPartnerNames(info)
  return [n.partner1_voornaam+' '+n.partner1_achternaam,n.partner2_voornaam+' '+n.partner2_achternaam].map(v=>v.trim())
}
export function partnerPortalTitle(info: PartnerNames | null | undefined) {
  return completePartnerNames(info)?[text(info?.partner1_voornaam),text(info?.partner2_voornaam)].join(' & '):''
}
export function legacyContractComplete(info: Record<string,unknown> | null | undefined) {
  return !!info && ['naam','email','gsm','klant_adres','event_type','event_datum','locatie_naam','locatie_adres'].every(k=>!!text(info[k]))
}
export function previouslyUnlocked(booking: Record<string,unknown>) {
  return !!(Number(booking.status_contract)||Number(booking.has_contract_pdf)||booking.contract_pdf||Number(booking.status_vragenlijst)||booking.vragenlijst_updated_at||booking.vragenlijst_first_submitted_at)
}
export function needsPartnerNames(booking: Record<string,unknown>, stored: Record<string,unknown> | null, eventType=booking.type_feest) {
  if(eventType!=='Trouw')return false
  if(stored && completePartnerNames(stored))return true
  return !(previouslyUnlocked(booking)||(stored && (Number(stored.contract_ready)||legacyContractComplete(stored))))
}
// Prefill only unambiguous single-word names; never guess a surname from an old combined name.
export function prefillPartnerNames(booking: Record<string,unknown>) {
  const name=(v:unknown)=>{const s=text(v);return s&&!/\s|&/.test(s)?s:''}
  return {partner1_voornaam:name(booking.naam_partner1),partner1_achternaam:'',partner2_voornaam:name(booking.naam_partner2),partner2_achternaam:''}
}
