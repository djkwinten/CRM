import { useMemo } from 'react'
import { Copy, ExternalLink, CheckCircle2, XCircle } from 'lucide-react'
import { Booking } from '../../../types/booking'

type AnswerField = { key: keyof Booking; label: string }
type AnswerGroup = { title: string; fields: AnswerField[] }

const GROUPS: AnswerGroup[] = [
  { title: 'Contact & koppel', fields: [
    { key: 'naam_organisator', label: 'Naam organisator' },
    { key: 'naam_partner1', label: 'Partner 1' }, { key: 'naam_partner2', label: 'Partner 2' },
    { key: 'bedrijfsnaam', label: 'Bedrijfsnaam' }, { key: 'btw_nr', label: 'BTW-nummer' },
    { key: 'email', label: 'E-mailadres' }, { key: 'telefoon', label: 'Telefoonnummer' },
    { key: 'adres_organisator', label: 'Adres' },
    { key: 'werk_partner1', label: 'Werk partner 1' }, { key: 'werk_partner2', label: 'Werk partner 2' },
    { key: 'leeftijd_partner1', label: 'Leeftijd partner 1' }, { key: 'leeftijd_partner2', label: 'Leeftijd partner 2' },
    { key: 'hobbys_interesses', label: 'Hobby’s & interesses' }, { key: 'extra_koppel_info', label: 'Extra info over het koppel' },
  ]},
  { title: 'Feest & gasten', fields: [
    { key: 'aantal_gasten', label: 'Aantal gasten' }, { key: 'publiek_leeftijd', label: 'Leeftijd publiek' },
    { key: 'thema', label: 'Thema / dresscode' }, { key: 'anderstalige_gasten', label: 'Anderstalige gasten' },
    { key: 'anderstalige_talen', label: 'Talen' }, { key: 'verjaardag_naam_leeftijd', label: 'Naam / leeftijd jarige' },
  ]},
  { title: 'Zaal, logistiek & techniek', fields: [
    { key: 'locatie_naam', label: 'Naam feestlocatie' }, { key: 'locatie_adres', label: 'Adres feestlocatie' },
    { key: 'zaal_contact', label: 'Contactpersoon zaal' }, { key: 'leveranciers_info', label: 'Leveranciers / partners' },
    { key: 'parkeren_info', label: 'Parkeren' }, { key: 'gelijkvloers', label: 'Gelijkvloers' },
    { key: 'backup_contact_naam', label: 'Back-up contactpersoon' }, { key: 'backup_contact_telefoon', label: 'Telefoon back-up contact' },
    { key: 'verzoeknummers', label: 'Verzoeknummers' }, { key: 'vroeger_aanwezig_receptie', label: 'DJ vroeger aanwezig voor receptie' },
    { key: 'geluidsbeperking_info', label: 'Geluidsbeperking' }, { key: 'wifi_code', label: 'Wifi-code' },
    { key: 'speakers_aanwezig', label: 'Muziekinstallatie aanwezig' }, { key: 'licht_aanwezig', label: 'Lichtshow aanwezig' },
    { key: 'micro_aanwezig', label: 'Microfoon aanwezig' }, { key: 'dj_booth_aanwezig', label: 'DJ-booth aanwezig' },
    { key: 'uplights_aanwezig', label: 'Uplights aanwezig' }, { key: 'speakers_buiten', label: 'Speakers buiten' },
    { key: 'ceremonie_set', label: 'Ceremonieset' }, { key: 'digital_booth', label: 'Digitale photobooth' },
    { key: 'retro_booth', label: 'Photobooth met prints' }, { key: 'draadloze_speaker', label: 'Extra draadloze speaker' },
    { key: 'karaoke', label: 'Karaoke' },
  ]},
  { title: 'Planning', fields: [
    { key: 'uur_ceremonie', label: 'Uur ceremonie' }, { key: 'uur_receptie', label: 'Uur receptie' },
    { key: 'uur_receptie_einde', label: 'Einde receptie' }, { key: 'uur_receptie2', label: 'Tweede receptie' },
    { key: 'uur_receptie2_einde', label: 'Einde tweede receptie' }, { key: 'uur_diner', label: 'Uur diner' },
    { key: 'uur_dessert', label: 'Uur dessert' }, { key: 'uur_dansfeest', label: 'Start dansfeest' },
    { key: 'uur_midnightsnack', label: 'Midnight snack' }, { key: 'einduur', label: 'Einduur' },
    { key: 'einde_feest', label: 'Einde feest' }, { key: 'planning_extra', label: 'Extra planning / momenten' },
  ]},
  { title: 'Muziek & dansmomenten', fields: [
    { key: 'top_genres', label: 'Favoriete muziekgenres' }, { key: 'top_genres_extra', label: 'Extra favoriete genres' },
    { key: 'flop_genres', label: 'Muziek die niet gewenst is' }, { key: 'flop_genres_extra', label: 'Extra genres niet gewenst' },
    { key: 'must_play', label: 'Must-play nummers' }, { key: 'do_not_play', label: 'Niet draaien' },
    { key: 'spotify_link', label: 'Spotify-link' }, { key: 'muziek_receptie', label: 'Muziek receptie' },
    { key: 'muziek_receptie_extra', label: 'Extra muziek receptie' }, { key: 'muziek_diner', label: 'Muziek diner' },
    { key: 'muziek_diner_extra', label: 'Extra muziek diner' }, { key: 'intrede_zaal_nummer', label: 'Intrede zaal' },
    { key: 'intrede_eretafel_nummer', label: 'Intrede eretafel' }, { key: 'intrede_bridesmaids_nummer', label: 'Intrede bridesmaids' },
    { key: 'intrede_groomsmen_nummer', label: 'Intrede groomsmen' }, { key: 'intrede_koppel_nummer', label: 'Intrede koppel' },
    { key: 'intrede_anders_nummer', label: 'Andere intrede' }, { key: 'intrede_taart_nummer', label: 'Intrede taart' },
    { key: 'openingsdans_nummer', label: 'Openingsdans' }, { key: 'tweede_dans_nummer', label: 'Tweede dans' },
    { key: 'boeket_werpen_nummer', label: 'Boeket werpen' },
  ]},
  { title: 'Bevestiging', fields: [
    { key: 'toestemming_foto', label: 'Toestemming foto/video' }, { key: 'opmerkingen', label: 'Opmerkingen' },
    { key: 'feedback_vragenlijst', label: 'Feedback over de vragenlijst' }, { key: 'feedback_herkomst', label: 'Hoe klant bij DJ Kwinten terechtkwam' },
    { key: 'zaal_fotos', label: 'Foto’s van de zaal' }, { key: 'uitnodiging_files', label: 'Uitnodiging / draaiboek' },
    { key: 'handtekening_klant', label: 'Handtekening' },
  ]},
]

const BOOLEAN_FIELDS = new Set<keyof Booking>([
  'gelijkvloers', 'vroeger_aanwezig_receptie', 'speakers_aanwezig', 'licht_aanwezig',
  'micro_aanwezig', 'dj_booth_aanwezig', 'uplights_aanwezig', 'speakers_buiten',
  'ceremonie_set', 'digital_booth', 'retro_booth', 'draadloze_speaker', 'karaoke',
])

function displayValue(key: keyof Booking, value: unknown): string {
  if (key === 'zaal_fotos' || key === 'uitnodiging_files') return 'Bestand(en) toegevoegd'
  if (key === 'handtekening_klant') return 'Handtekening ontvangen'
  if (BOOLEAN_FIELDS.has(key)) return value ? 'Ja' : 'Nee'
  if (key === 'toestemming_foto') {
    if (value === 1 || value === '1') return 'Ja'
    if (value === 0 || value === '0') return 'Nee'
  }
  if (key === 'leveranciers_info' && typeof value === 'string') {
    try {
      const parsed = JSON.parse(value) as Record<string, string>
      const names: Record<string, string> = { catering: 'Catering', fotograaf: 'Fotograaf', videograaf: 'Videograaf', ceremoniemeester: 'Ceremoniemeester', weddingplanner: 'Weddingplanner', andere: 'Andere' }
      return Object.entries(parsed).filter(([, v]) => String(v || '').trim()).map(([k, v]) => `${names[k] || k}: ${v}`).join('\n') || '—'
    } catch { return value }
  }
  return String(value)
}

function hasAnswer(key: keyof Booking, value: unknown): boolean {
  if (BOOLEAN_FIELDS.has(key) || key === 'toestemming_foto') return value !== undefined && value !== null
  return value !== undefined && value !== null && String(value).trim() !== ''
}

export function QuestionnaireTab({ booking, onShowChanges }: { booking: Booking; onShowChanges: () => void }) {
  const path = `/event/${booking.slug || booking.id}?section=vragenlijst`
  const groups = useMemo(() => GROUPS.map(group => ({
    ...group,
    fields: group.fields.filter(field => hasAnswer(field.key, booking[field.key])),
  })).filter(group => group.fields.length > 0), [booking])
  const answeredCount = groups.reduce((sum, group) => sum + group.fields.length, 0)
  const copy = () => {
    const url = `${window.location.origin}${path}`
    navigator.clipboard.writeText(url)
    alert(`Klantpagina-link gekopieerd!\n\nDe vragenlijst-sectie opent automatisch.\n\n${url}`)
  }

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-2xl shadow-[0_1px_3px_rgba(0,0,0,0.08),0_4px_16px_rgba(0,0,0,0.04)] p-5 space-y-4">
        <div>
          <h2 className="font-bold text-gray-900">Volledige vragenlijst</h2>
          <p className="text-xs text-gray-400 mt-0.5">Alle antwoorden die bij de boeking zijn opgeslagen, ook de gegevens die niet op de DJ Sheet verschijnen.</p>
        </div>
        <div className={`flex items-center gap-2 p-3 rounded-xl border ${booking.status_vragenlijst ? 'bg-green-50 border-green-200 text-green-700' : booking.questionnaire_draft_updated_at ? 'bg-blue-50 border-blue-200 text-blue-700' : 'bg-gray-50 border-gray-200 text-gray-500'}`}>
          {booking.status_vragenlijst || booking.questionnaire_draft_updated_at ? <CheckCircle2 size={16} /> : <XCircle size={16} />}
          <span className="text-sm font-semibold">{booking.status_vragenlijst ? 'Vragenlijst bevestigd' : booking.questionnaire_draft_updated_at ? 'Concept automatisch opgeslagen — nog niet bevestigd' : 'Vragenlijst nog niet bevestigd'}</span>
          <span className="ml-auto text-xs font-medium">{answeredCount} ingevulde velden</span>
        </div>
        {(booking.questionnaire_draft_updated_at || booking.vragenlijst_updated_at || booking.vragenlijst_first_submitted_at) && <p className="text-xs text-gray-400">Laatst opgeslagen: {new Date(booking.questionnaire_draft_updated_at || booking.vragenlijst_updated_at || booking.vragenlijst_first_submitted_at || '').toLocaleString('nl-BE')}</p>}
        <div className="flex flex-col sm:flex-row gap-2">
          <a href={path} target="_blank" rel="noopener noreferrer" className="flex items-center justify-center gap-2 bg-[#007AFF] hover:bg-[#0066CC] text-white px-4 py-2.5 rounded-xl text-sm font-semibold transition-colors">
            <ExternalLink size={15} /> Open klantpagina
          </a>
          <button onClick={copy} className="flex items-center justify-center gap-2 bg-gray-100 hover:bg-gray-200 text-gray-800 px-4 py-2.5 rounded-xl text-sm font-semibold transition-colors">
            <Copy size={15} /> Kopieer klantlink
          </button>
          {booking.vragenlijst_updated_at && booking.vragenlijst_first_submitted_at && (
            <button onClick={onShowChanges} className="flex items-center justify-center gap-2 bg-amber-50 hover:bg-amber-100 text-amber-700 border border-amber-200 px-4 py-2.5 rounded-xl text-sm font-semibold transition-colors">
              ! Bekijk wijzigingen
            </button>
          )}
        </div>
      </div>
      {groups.length ? groups.map(group => (
        <section key={group.title} className="bg-white rounded-2xl shadow-[0_1px_3px_rgba(0,0,0,0.08),0_4px_16px_rgba(0,0,0,0.04)] p-5">
          <h3 className="text-sm font-bold text-gray-700 mb-4">{group.title}</h3>
          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-4">
            {group.fields.map(field => (
              <div key={String(field.key)} className="min-w-0">
                <dt className="text-xs text-gray-400 uppercase tracking-wider">{field.label}</dt>
                <dd className="text-sm text-gray-900 mt-1 whitespace-pre-wrap break-words">{displayValue(field.key, booking[field.key])}</dd>
              </div>
            ))}
          </dl>
        </section>
      )) : (
        <div className="bg-white rounded-2xl p-6 text-sm text-gray-500 text-center">Er zijn nog geen ingevulde antwoorden beschikbaar.</div>
      )}
    </div>
  )
}
