import type { Booking } from '../src/types/booking'

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message)
}

const memory = new Map<string, string>()
Object.defineProperty(globalThis, 'window', { value: globalThis, configurable: true })
Object.defineProperty(globalThis, 'localStorage', {
  value: {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: (key: string, value: string) => memory.set(key, value),
    removeItem: (key: string) => memory.delete(key),
    clear: () => memory.clear(),
  },
  configurable: true,
})

const { submitQuestionnaire } = await import('../src/lib/api')
const { localBookings } = await import('../src/lib/localStore')

const localBooking: Booking = {
  id: 77,
  access_token: 'synthetic-submit-token',
  slug: 'synthetic-submit',
  feest_datum: '2033-05-14',
  type_feest: 'Trouw',
  is_aanvraag: 0,
  status_contract: 0,
  status_voorschot: 0,
  status_vragenlijst: 0,
  naam_organisator: 'Synthetische klant',
  email: 'synthetic@example.invalid',
  telefoon: '0000000000',
}
localStorage.setItem('dj-crm-local-bookings-v1', JSON.stringify([localBooking]))

Object.defineProperty(globalThis, 'fetch', {
  value: async () => { throw new Error('synthetische netwerkuitval') },
  configurable: true,
  writable: true,
})
const failed = await submitQuestionnaire('synthetic-submit-token', { werk_partner1: 'synthetisch beroep' })
assert(failed.success === false, 'Netwerkuitval werd ten onrechte als succesvolle opslag gemeld')
assert(Number(localBookings()[0].status_vragenlijst) === 0, 'Lokale status werd vóór serverbevestiging voltooid')
assert(!localBookings()[0].werk_partner1, 'Niet-bevestigde invoer werd als definitieve boekingsdata gemarkeerd')

Object.defineProperty(globalThis, 'fetch', {
  value: async () => new Response(JSON.stringify({ success: true }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  }),
  configurable: true,
  writable: true,
})
const saved = await submitQuestionnaire('synthetic-submit-token', { werk_partner1: 'synthetisch beroep' })
assert(saved.success === true, 'Echte serverbevestiging werd niet aanvaard')
assert(Number(localBookings()[0].status_vragenlijst) === 1, 'Bevestigde inzending kreeg geen ingediend-status')
assert(localBookings()[0].werk_partner1 === 'synthetisch beroep', 'Bevestigde invoer werd niet lokaal gesynchroniseerd')

console.log(JSON.stringify({
  success: true,
  networkFailureRejected: true,
  serverConfirmationRequired: true,
}))

const {getContractGateState}=await import('../src/lib/contractGate')
const {partnerPortalTitle}=await import('../../shared/contractPartnerNames')
const baseInfo={booking_id:77,naam:'Alex & Sam',email:'alex@example.com',gsm:'0471234567',klant_adres:'Teststraat',event_type:'Trouw',event_datum:'2033-05-14',locatie_naam:'Testzaal',locatie_adres:'Testlaan',geluid_voorzien:1,licht_voorzien:1,dj_booth_nodig:1,afgesproken_prijs:null,voorschot_bedrag:null,requires_partner_names:true,contract_ready:0}
const names={partner1_voornaam:'Alex Marie',partner1_achternaam:'Van den Berg',partner2_voornaam:'Sam',partner2_achternaam:'De Smet'}
assert(!getContractGateState(localBooking,baseInfo).questionnaireUnlocked,'Nieuwe incomplete namen mogen de vragenlijst niet openen')
assert(!getContractGateState(localBooking,{...baseInfo,...names}).questionnaireUnlocked,'Nog niet opgeslagen namen mogen de vragenlijst niet openen')
assert(getContractGateState(localBooking,{...baseInfo,...names,contract_ready:1}).questionnaireUnlocked,'Volledige opgeslagen namen moeten de vragenlijst openen')
assert(getContractGateState(localBooking,{...baseInfo,requires_partner_names:false}).questionnaireUnlocked,'Oud compleet contract mag niet opnieuw vergrendeld worden')
assert(getContractGateState({...localBooking,status_vragenlijst:1},baseInfo).questionnaireUnlocked,'Eerder geopende vragenlijst mag niet opnieuw vergrendeld worden')
assert(partnerPortalTitle(names)==='Alex Marie & Sam','Klantenpagina moet beide voornamen inclusief samengestelde voornamen tonen')
console.log('Contract gate and first-name portal title OK.')
