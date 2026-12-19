import { useState, useEffect, useCallback, useRef } from 'react'
import { useParams, useNavigate, useSearchParams } from 'react-router-dom'
import {
  ArrowLeft, Music2, Clock,
  Mic, Speaker, Lightbulb, CheckCircle2, XCircle,
  Printer, Copy, Volume2, Zap, Star,
  Upload, Euro, Save, Download, ExternalLink, RefreshCw, Pencil, X, Building2, ChevronRight
} from 'lucide-react'
import { getBooking, updateStatus, updateContractInfo, updateBasisInfo, updatePortalSettings, confirmBooking } from '../lib/api'
import { Booking } from '../types/booking'
import { format, parseISO, isValid } from 'date-fns'
import { nl } from 'date-fns/locale'
import { generateContractPDFBase64 } from '../lib/contractPDF'
import { BookingStatusPills } from '../features/event-workspace/components/BookingStatusPills'
import { WorkspaceTabs } from '../features/event-workspace/components/WorkspaceTabs'
import { ContractInfoTab } from '../features/event-workspace/tabs/ContractInfoTab'
import { EventWorkspace } from '../features/event-workspace/EventWorkspace'
import { WorkspaceTab } from '../features/event-workspace/types'
import { WEDDING_FORMULAS, WEDDING_FORMULA_EXTRA_KEY, DISCOUNT_NOTE_EXTRA_KEY, getWeddingFormula, parseExtraPrices, stringifyExtraPrices, formatEuro } from '../config/weddingFormulas'
import { calculateBookingPricing } from '../lib/bookingPricing'
import { getManualKilometervergoeding } from '../lib/kilometervergoeding'

function Section({ title, icon, children }: { title: string; icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <details className="group bg-white rounded-2xl shadow-[0_1px_3px_rgba(0,0,0,0.08),0_4px_16px_rgba(0,0,0,0.04)] p-5">
      <summary className="flex cursor-pointer list-none items-center gap-2 text-sm font-semibold text-gray-500 uppercase tracking-wider [&::-webkit-details-marker]:hidden">
        <span className="text-[#064C3D]">{icon}</span>
        <span className="flex-1">{title}</span>
        <span className="text-gray-400 transition-transform group-open:rotate-180" aria-hidden="true">⌄</span>
      </summary>
      <div className="pt-4">{children}</div>
    </details>
  )
}

function parseTweedeDans(raw?: string | null): string {
  if (!raw) return ''
  if (!raw.startsWith('MULTI:')) return raw
  try {
    const items = JSON.parse(raw.slice(6)) as { key: string; nummer: string }[]
    return items.map(i => {
      if (i.key === 'tweede_dans') return `Tweede dans (ouders)${i.nummer ? `: ${i.nummer}` : ''}`
      if (i.key === 'derde_dans') return `Derde dans (gasten)${i.nummer ? `: ${i.nummer}` : ''}`
      if (i.key === 'direct_feest') return 'Direct beginnen met het feest'
      if (i.key === 'dj_kiest') return 'DJ kiest zelf'
      if (i.key === 'eigen_nummer') return `Start feest met: ${i.nummer || '—'}`
      return i.nummer ? `${i.key}: ${i.nummer}` : i.key
    }).join(' · ')
  } catch { return raw }
}


function formatLeveranciers(raw?: string | null): string | null {
  if (!raw) return null
  try {
    const labels: Record<string, string> = {
      catering: 'Catering', fotograaf: 'Fotograaf', videograaf: 'Videograaf',
      ceremoniemeester: 'Ceremoniemeester', weddingplanner: 'Weddingplanner'
    }
    const parsed = JSON.parse(raw) as Record<string, string>
    const lines = Object.entries(parsed).filter(([, v]) => String(v || '').trim()).map(([k, v]) => `${labels[k] || k}: ${v}`)
    return lines.length ? lines.join('\n') : null
  } catch { return raw }
}

function Field({ label, value, mono }: { label: string; value?: string | number | null; mono?: boolean }) {
  if (!value && value !== 0) return null
  return (
    <div>
      <dt className="text-xs text-gray-500">{label}</dt>
      <dd className={`text-gray-900 break-words mt-0.5 ${mono ? 'font-mono text-sm' : 'text-sm'}`}>{value}</dd>
    </div>
  )
}

function BoolField({ label, value, icon }: { label: string; value?: number | null; icon?: React.ReactNode }) {
  return (
    <div className={`flex items-center gap-2 p-2.5 rounded-xl border text-sm ${
      value
        ? 'bg-green-50 border-green-200 text-green-700'
        : 'bg-gray-50 border-gray-200 text-gray-400'
    }`}>
      {icon && <span>{icon}</span>}
      {value ? <CheckCircle2 size={14} className="flex-shrink-0" /> : <XCircle size={14} className="flex-shrink-0" />}
      <span className="font-medium text-xs">{label}</span>
    </div>
  )
}

// Mapping van DB-veldnaam naar leesbare label
const FIELD_LABELS: Record<string, string> = {
  naam_organisator: 'Naam organisator', naam_partner1: 'Partner 1', naam_partner2: 'Partner 2',
  email: 'E-mail', telefoon: 'Telefoon', adres_organisator: 'Adres',
  locatie_naam: 'Locatienaam', locatie_adres: 'Locatieadres', aantal_gasten: 'Aantal gasten',
  thema: 'Thema', publiek_leeftijd: 'Publiek leeftijd', parkeren_info: 'Parkeren',
  backup_contact_naam: 'Backup contact naam', backup_contact_telefoon: 'Backup contact tel.',
  verzoeknummers: 'Verzoeknummers',
  uur_ceremonie: 'Uur ceremonie', uur_receptie: 'Uur receptie', uur_receptie_einde: 'Receptie einde',
  uur_receptie2: 'Receptie 2', uur_receptie2_einde: 'Receptie 2 einde',
  uur_diner: 'Uur diner', uur_dessert: 'Uur dessert', uur_dansfeest: 'Uur dansfeest',
  uur_midnightsnack: 'Midnight snack', einduur: 'Einduur', planning_extra: 'Planning extra', einde_feest: 'Einde feest',
  top_genres: 'Top genres', top_genres_extra: 'Top genres extra',
  flop_genres: 'Flop genres', flop_genres_extra: 'Flop genres extra',
  must_play: 'Must play', do_not_play: 'Do not play',
  spotify_link: 'Spotify link', muziek_receptie: 'Muziek receptie', muziek_receptie_extra: 'Receptie extra',
  muziek_diner: 'Muziek diner', muziek_diner_extra: 'Diner extra',
  intrede_zaal_nummer: 'Intrede zaal', intrede_eretafel_nummer: 'Intrede eretafel',
  intrede_bridesmaids_nummer: 'Intrede bridesmaids', intrede_groomsmen_nummer: 'Intrede groomsmen',
  intrede_koppel_nummer: 'Intrede koppel', intrede_anders_nummer: 'Intrede anders',
  intrede_taart_nummer: 'Intrede taart',
  openingsdans_nummer: 'Openingsdans', tweede_dans_nummer: 'Tweede dans',
  boeket_werpen_nummer: 'Boeket werpen', verjaardag_naam_leeftijd: 'Jarige',
  zaal_contact: 'Zaal contact', leveranciers_info: 'Leveranciers / partners', geluidsbeperking_info: 'Geluidsbeperking', wifi_code: 'Wifi code',
  speakers_aanwezig: 'Speakers aanwezig', licht_aanwezig: 'Licht aanwezig', micro_aanwezig: 'Micro aanwezig',
  dj_booth_aanwezig: 'DJ booth', uplights_aanwezig: 'Uplights', speakers_buiten: 'Speakers buiten',
  ceremonie_set: 'Ceremonie set', digital_booth: 'Digital booth', retro_booth: 'Retro booth',
  draadloze_speaker: 'Draadloze speaker', karaoke: 'Karaoke',
  toestemming_foto: 'Toestemming foto', opmerkingen: 'Opmerkingen',
}

function formatDiffVal(val: unknown): string {
  if (val === null || val === undefined || val === '') return '(leeg)'
  if (val === '0' || val === 0) return 'Nee'
  if (val === '1' || val === 1) return 'Ja'
  return String(val)
}

function VragenlijstOverzichtModal({ booking, onClose }: { booking: Booking; onClose: () => void }) {
  // Probeer diff te parsen (aanwezig vanaf de tweede aanpassing)
  let diff: Record<string, { oud: unknown; nieuw: unknown }> | null = null
  if (booking.vragenlijst_diff) {
    try { diff = JSON.parse(booking.vragenlijst_diff) } catch { diff = null }
  }

  const hasDiff = diff && Object.keys(diff).length > 0

  return (
    <div className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-start justify-center z-50 p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl w-full max-w-lg shadow-[0_8px_40px_rgba(0,0,0,0.20)] my-8">
        <div className="flex items-center justify-between p-5 border-b border-gray-100">
          <div>
            <h2 className="text-base font-bold text-gray-900 flex items-center gap-2">
              <span className="w-6 h-6 rounded-full bg-amber-500 text-white flex items-center justify-center text-xs font-bold">!</span>
              Vragenlijst aangepast
            </h2>
            <p className="text-xs text-gray-400 mt-0.5">
              {booking.vragenlijst_updated_at
                ? `Gewijzigd op ${new Date(booking.vragenlijst_updated_at).toLocaleString('nl-BE')}`
                : 'Overzicht van aanpassingen'}
            </p>
          </div>
          <button onClick={onClose} className="p-1.5 hover:bg-gray-100 rounded-xl text-gray-400 hover:text-gray-600 transition-colors">
            <XCircle size={18} />
          </button>
        </div>

        <div className="p-5 max-h-[65vh] overflow-y-auto">
          {hasDiff ? (
            // ── Diff-weergave: enkel gewijzigde velden ──
            <div className="space-y-3">
              <p className="text-xs font-semibold text-amber-700 uppercase tracking-wider mb-3">
                {Object.keys(diff!).length} veld{Object.keys(diff!).length !== 1 ? 'en' : ''} gewijzigd
              </p>
              {Object.entries(diff!).map(([field, { oud, nieuw }]) => (
                <div key={field} className="rounded-xl border border-amber-100 bg-amber-50/50 overflow-hidden">
                  <div className="px-3 py-1.5 bg-amber-100/60 border-b border-amber-100">
                    <span className="text-xs font-semibold text-amber-800">{FIELD_LABELS[field] || field}</span>
                  </div>
                  <div className="px-3 py-2 space-y-1.5">
                    {oud !== null && oud !== '' ? (
                      <div className="flex items-start gap-2">
                        <span className="text-xs font-medium text-red-400 w-8 flex-shrink-0 pt-0.5">Oud</span>
                        <span className="text-sm text-red-600 line-through break-words flex-1">{formatDiffVal(oud)}</span>
                      </div>
                    ) : (
                      <div className="flex items-start gap-2">
                        <span className="text-xs font-medium text-gray-300 w-8 flex-shrink-0 pt-0.5">Oud</span>
                        <span className="text-sm text-gray-300 italic">leeg</span>
                      </div>
                    )}
                    <div className="flex items-start gap-2">
                      <span className="text-xs font-medium text-green-500 w-8 flex-shrink-0 pt-0.5">Nieuw</span>
                      <span className="text-sm text-green-700 font-medium break-words flex-1">{formatDiffVal(nieuw)}</span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            // ── Fallback: geen diff beschikbaar (eerste aanpassing vóór deze feature) ──
            <div className="text-center py-6 space-y-2">
              <p className="text-sm text-gray-500">Geen gedetailleerde wijzigingen beschikbaar.</p>
              <p className="text-xs text-gray-400">De diff wordt bijgehouden vanaf de volgende aanpassing.</p>
            </div>
          )}
        </div>

        <div className="p-4 border-t border-gray-100">
          <a
            href={`/event/${booking.slug || booking.id}?section=vragenlijst`}
            target="_blank"
            rel="noopener noreferrer"
            className="w-full flex items-center justify-center gap-2 bg-amber-500 hover:bg-amber-600 text-white py-2.5 rounded-xl font-semibold text-sm transition-colors">
            Bekijk via klantpagina →
          </a>
        </div>
      </div>
    </div>
  )
}

function StatusToggle({ label, value, onToggle }: { label: string; value: number; onToggle: () => void }) {
  return (
    <button onClick={onToggle}
      className={`flex-1 flex items-center justify-center gap-2 py-3 rounded-xl border font-semibold text-sm transition-all ${
        value
          ? 'bg-green-50 border-green-200 text-green-700 hover:bg-green-100'
          : 'bg-red-50 border-red-200 text-red-500 hover:bg-red-100'
      }`}>
      {value ? <CheckCircle2 size={16} /> : <XCircle size={16} />}
      {label}
    </button>
  )
}

export function BookingDetail() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const [booking, setBooking] = useState<Booking | null>(null)
  const [loading, setLoading] = useState(true)
  const [showVragenlijstModal, setShowVragenlijstModal] = useState(false)
  const [contractForm, setContractForm] = useState({ totaalprijs: '', basisprijs: '', extra_prijzen: '{}', adres_organisator: '', voorschot_instructies: '' })
  const [contractSaving, setContractSaving] = useState(false)
  const [contractGenerating, setContractGenerating] = useState(false)
  const [factuurUploading, setFactuurUploading] = useState(false)
  const [basisInfoSaving, setBasisInfoSaving] = useState(false)
  const [basisInfoForm, setBasisInfoForm] = useState({ naam_organisator: '', naam_partner1: '', naam_partner2: '', email: '', telefoon: '', feest_datum: '', created_at: '', type_feest: 'Algemeen', bedrijfsnaam: '', verjaardag_naam_leeftijd: '' })
  const [portalTitle, setPortalTitle] = useState('')
  const [editSection, setEditSection] = useState<'basis' | 'prijs' | 'contract' | 'status' | null>(null)
  const [editDirty, setEditDirty] = useState(false)
  const [statusSaving, setStatusSaving] = useState(false)
  const [contractInfoSaving, setContractInfoSaving] = useState(false)
  const dialogRef = useRef<HTMLElement>(null)
  const editTriggerRef = useRef<HTMLButtonElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const DEFAULT_EXTRA_PRIJZEN: Record<string, number> = {
    digital_booth: 175,
    draadloze_speaker: 25,
    karaoke: 150,
  }

  const resetDrafts = useCallback((data: Booking) => {
      // Auto-fill standaardprijzen voor geselecteerde extra's zonder prijs
      let extraPrijzen: Record<string, string> = parseExtraPrices(data.extra_prijzen)
      for (const [key, defaultPrijs] of Object.entries(DEFAULT_EXTRA_PRIJZEN)) {
        const isGeselecteerd = !!(data as unknown as Record<string, unknown>)[key]
        if (isGeselecteerd && !extraPrijzen[key]) {
          extraPrijzen[key] = String(defaultPrijs)
        }
      }
      const extraPrijzenStr = JSON.stringify(extraPrijzen)

      setPortalTitle(data.portal_title || '')
      setContractForm({
        totaalprijs: data.totaalprijs != null ? String(data.totaalprijs) : '',
        basisprijs: data.basisprijs != null ? String(data.basisprijs) : '',
        extra_prijzen: extraPrijzenStr,
        adres_organisator: data.adres_organisator || '',
        voorschot_instructies: data.voorschot_instructies || '',
      })
      setBasisInfoForm({
        naam_organisator: data.naam_organisator || '',
        naam_partner1: data.naam_partner1 || '',
        naam_partner2: data.naam_partner2 || '',
        email: data.email || '',
        telefoon: data.telefoon || '',
        feest_datum: data.feest_datum || '',
        created_at: data.created_at ? data.created_at.slice(0, 10) : '',
        type_feest: data.type_feest || 'Algemeen',
        bedrijfsnaam: data.bedrijfsnaam || '',
        verjaardag_naam_leeftijd: data.verjaardag_naam_leeftijd || '',
      })
  }, [])
  const load = useCallback(async () => {
    if (!id) return
    setLoading(true)
    const data = await getBooking(id)
    setBooking(data)
    if (data) resetDrafts(data)
    setLoading(false)
  }, [id, resetDrafts])

  useEffect(() => { load() }, [load])

  const toggleStatus = async (field: 'status_contract' | 'status_voorschot') => {
    if (!booking) return
    const newVal = booking[field] ? 0 : 1
    setStatusSaving(true)
    const result = await updateStatus(booking.id, { [field]: newVal })
    if (result?.success === false) { alert('Status opslaan mislukt'); setStatusSaving(false); return }
    // Bij contract bevestigen (0→1): PDF genereren en opslaan in DB
    setBooking(prev => prev ? { ...prev, [field]: newVal } : prev)
    try {
      if (field === 'status_contract' && newVal === 1) {
        const pdfBase64 = await generateContractPDFBase64(booking)
        const saved = await updateContractInfo(booking.id, { contract_pdf: pdfBase64 })
        if (!saved?.success) throw new Error(saved?.error || 'Contract opslaan mislukt')
        setBooking(prev => prev ? { ...prev, contract_pdf: pdfBase64, has_contract_pdf: 1 } : prev)
      }
    } catch (e) { alert('Status is aangepast, maar het contract kon niet worden opgeslagen. ' + (e instanceof Error ? e.message : '')) }
    finally { setStatusSaving(false) }
  }

  const saveContractInfo = async () => {
    if (!booking) return
    if (contractForm.basisprijs && (!Number.isFinite(Number(contractForm.basisprijs)) || Number(contractForm.basisprijs) < 0)) { alert('Vul een geldige basisprijs in.'); return }
    setContractSaving(true)
    const basisprijs = contractForm.basisprijs ? parseFloat(contractForm.basisprijs) : 0
    const totaalprijs = calculateBookingPricing({
      ...booking,
      basisprijs,
      extra_prijzen: contractForm.extra_prijzen,
    }).totaalprijs
    const payload = {
      basisprijs,
      extra_prijzen: contractForm.extra_prijzen,
      totaalprijs,
      adres_organisator: contractForm.adres_organisator,
      voorschot_instructies: contractForm.voorschot_instructies ||
        'Voor de bevestiging van uw boeking vragen wij een vast voorschot van € 100,00. U kunt dit eenvoudig betalen via de QR-code op de bijgevoegde Billit-factuur.',
    }
    const result = await updateContractInfo(booking.id, payload)
    if (!result?.success) { alert(result?.error || 'Prijs opslaan mislukt'); setContractSaving(false); return }
    setEditDirty(false)
    setContractForm(prev => ({ ...prev, totaalprijs: String(totaalprijs) }))
    setBooking(prev => prev ? { ...prev, ...payload } : prev)
    setContractSaving(false)
    setEditSection(null)
  }

  const openContractInfoForCustomer = async () => {
    if (!booking) return
    const code = prompt('Voer de code in om Contract Info opnieuw open te zetten:')
    if (code !== '7777') { if (code !== null) alert('Ongeldige code.'); return }
    const res = await updateContractInfo(booking.id, { contract_info_unlocked: 1 })
    if (res?.error) { alert('Openzetten mislukt: ' + res.error); return }
    const fresh = await getBooking(String(booking.id))
    setBooking(fresh ? { ...fresh, contract_info_unlocked: 1 } : { ...booking, contract_info_unlocked: 1 })
    alert('Contract Info staat opnieuw open. Je kan de gegevens nu wijzigen in dit bewerkvenster of via de klantpagina.')
  }

  const closeContractInfoForCustomer = async () => {
    if (!booking) return
    const res = await updateContractInfo(booking.id, { contract_info_unlocked: 0 })
    if (res?.error) { alert('Sluiten mislukt: ' + res.error); return }
    const fresh = await getBooking(String(booking.id))
    setBooking(fresh ? { ...fresh, contract_info_unlocked: 0 } : { ...booking, contract_info_unlocked: 0 })
  }

  const saveBasisInfo = async () => {
    if (!booking || basisInfoSaving) return
    if (basisInfoForm.feest_datum && !/^\d{4}-\d{2}-\d{2}$/.test(basisInfoForm.feest_datum)) {
      alert('Vul een geldige feestdatum in.')
      return
    }
    setBasisInfoSaving(true)
    try {
      // Only send changed basis fields; preserve original precise import timestamp.
      const changed = Object.fromEntries(Object.entries(basisInfoForm).filter(([key, value]) => {
        const original = booking[key as keyof Booking]
        return value !== (key === 'created_at' ? String(original || '').slice(0, 10) : String(original || (key === 'type_feest' ? 'Algemeen' : '')))
      }))
      if (Object.keys(changed).length) {
        const result = await updateBasisInfo(booking.id, changed)
        if (result?.success === false || result?.local) throw new Error(result.error || 'Geen bevestiging van de server.')
        setBooking(prev => prev ? { ...prev, ...changed } : prev)
      }
      if (contractForm.adres_organisator !== (booking.adres_organisator || '')) {
        const result = await updateContractInfo(booking.id, { adres_organisator: contractForm.adres_organisator })
        if (!result?.success) throw new Error(result?.error || 'Adres opslaan mislukt')
        setBooking(prev => prev ? { ...prev, adres_organisator: contractForm.adres_organisator } : prev)
      }
      if (portalTitle !== (booking.portal_title || '')) {
        const result = await updatePortalSettings(booking.id, { portal_title: portalTitle })
        if (!result.success) throw new Error(result.error || 'Klantpaginatitel opslaan mislukt')
        setBooking(prev => prev ? { ...prev, portal_title: portalTitle } : prev)
      }
      setEditDirty(false)
      setEditSection(null)
    } catch (error) {
      alert('Niet alle wijzigingen zijn opgeslagen. ' + (error instanceof Error ? error.message : 'Probeer opnieuw.'))
    } finally { setBasisInfoSaving(false) }
  }

  const handleFactuurUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!booking || !e.target.files?.[0]) return
    const file = e.target.files[0]
    if (!file.name.toLowerCase().endsWith('.pdf')) { alert('Alleen PDF-bestanden toegestaan'); return }
    if (file.size > 5 * 1024 * 1024) { alert('Bestand mag max 5MB zijn'); return }
    setFactuurUploading(true)
    const reader = new FileReader()
    reader.onload = async (ev) => {
      const base64 = (ev.target?.result as string).split(',')[1]
      const result = await updateContractInfo(booking.id, { billit_factuur_pdf: base64, billit_factuur_naam: file.name })
      if (!result?.success) { alert(result?.error || 'Upload mislukt'); setFactuurUploading(false); return }
      setBooking(prev => prev ? { ...prev, billit_factuur_pdf: base64, billit_factuur_naam: file.name } : prev)
      setFactuurUploading(false)
    }
    reader.onerror = () => { setFactuurUploading(false); alert('Bestand kon niet worden gelezen') }
    reader.readAsDataURL(file)
  }

  const openFactuur = async () => {
    if (!booking) return
    const pdfBase64 = await import('../lib/api').then(m => m.getBookingPDF(String(booking.id), 'factuur'))
    if (!pdfBase64) { alert('Factuur niet beschikbaar'); return }
    const byteStr = atob(pdfBase64)
    const bytes = new Uint8Array(byteStr.length).map((_, i) => byteStr.charCodeAt(i))
    const blob = new Blob([bytes], { type: 'application/pdf' })
    window.open(URL.createObjectURL(blob), '_blank')
  }

  const portalUrl = () => `${window.location.origin}/event/${booking?.slug || id}`

  const copyPortalLink = () => {
    const url = portalUrl()
    navigator.clipboard.writeText(url)
    alert(`Klantpagina-link gekopieerd!\n\nStuur deze link naar je klant:\n${url}`)
  }

  const changeEditSection = (next: typeof editSection) => {
    if (basisInfoSaving || contractSaving || statusSaving || contractInfoSaving) return
    if (next === editSection) return
    if (editDirty && !confirm('Niet-opgeslagen wijzigingen verwerpen?')) return
    if (booking) resetDrafts(booking)
    setEditDirty(false)
    setEditSection(next)
    if (!next) requestAnimationFrame(() => editTriggerRef.current?.focus())
  }

  useEffect(() => {
    if (!editSection) return
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Tab' && dialogRef.current) {
        const focusable = Array.from(dialogRef.current.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), select:not([disabled]), a[href], textarea:not([disabled]), summary')).filter(el => el.getClientRects().length > 0)
        if (focusable.length) {
          const first = focusable[0]
          const last = focusable[focusable.length - 1]
          if (event.shiftKey && (document.activeElement === first || !dialogRef.current.contains(document.activeElement))) { event.preventDefault(); last.focus() }
          else if (!event.shiftKey && (document.activeElement === last || !dialogRef.current.contains(document.activeElement))) { event.preventDefault(); first.focus() }
        }
      }
      if (event.key === 'Escape') {
        event.preventDefault()
        changeEditSection(null)
      }
    }
    document.addEventListener('keydown', handleKey)
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = overflow
      document.removeEventListener('keydown', handleKey)
    }
  }, [editSection, editDirty, basisInfoSaving, contractSaving, statusSaving, contractInfoSaving, booking])

  if (loading) return (
    <div className="min-h-screen bg-[#F8F7F2] flex items-center justify-center">
      <div className="text-gray-400 animate-pulse">Laden...</div>
    </div>
  )

  if (!booking) return (
    <div className="min-h-screen bg-[#F8F7F2] flex items-center justify-center">
      <div className="text-center">
        <p className="text-gray-500 mb-4">Boeking niet gevonden</p>
        <button onClick={() => navigate('/')} className="text-[#064C3D] hover:text-[#043B30]">← Terug</button>
      </div>
    </div>
  )

  const isTrouw = booking.type_feest === 'Trouw'
  const isAanvraag = !!booking.is_aanvraag
  const workspaceTabs: WorkspaceTab[] = ['overzicht', 'contract', 'bestanden', 'communicatie']
  const activeWorkspaceTab = workspaceTabs.includes(searchParams.get('tab') as WorkspaceTab)
    ? (searchParams.get('tab') as WorkspaceTab)
    : 'overzicht'
  const setActiveWorkspaceTab = (tab: WorkspaceTab) => {
    const next = new URLSearchParams(searchParams)
    if (tab === 'overzicht') next.delete('tab')
    else next.set('tab', tab)
    setSearchParams(next)
  }

  const handleConfirmBooking = async () => {
    if (!confirm('Aanvraag bevestigen als boeking? Contract en voorschot opvolging wordt geactiveerd.')) return
    const result = await confirmBooking(booking.id)
    if (result?.success === false) { alert('Boeking bevestigen mislukt'); return }
    setBooking(prev => prev ? { ...prev, is_aanvraag: 0 } : prev)
  }


  const bookingName = isTrouw && (booking.naam_partner1 || booking.naam_partner2)
    ? [booking.naam_partner1, booking.naam_partner2].filter(Boolean).join(' & ')
    : booking.naam_organisator || 'Boeking'
  const dateLabel = booking.feest_datum && isValid(parseISO(booking.feest_datum)) ? format(parseISO(booking.feest_datum), 'EEEE d MMMM yyyy', { locale: nl }) : 'Datum onbekend'
  const pricingSummary = calculateBookingPricing(booking)
  // Reuse the original event-specific colors, with darker shades for readable white text.
  const headerColor = isAanvraag
    ? 'from-amber-800 to-orange-700'
    : isTrouw
      ? 'from-[#77561F] to-[#9A7536]'
      : 'from-[#064C3D] via-[#126C59] to-[#064C3D]'
  const card = 'bg-white border border-gray-200/80 rounded-2xl p-4 sm:p-5'
  const action = 'min-w-0 flex flex-col lg:flex-row items-center justify-center lg:justify-start gap-1 lg:gap-2 rounded-xl px-1 lg:px-3 py-2.5 text-[10px] sm:text-xs lg:text-sm font-medium hover:bg-gray-100 text-gray-700'
  const inputStyle = 'mt-1 block w-full min-w-0 rounded-xl border border-gray-200 bg-gray-50 px-3 py-2.5 text-base sm:text-sm text-gray-900'
  const basisField = (label: string, key: keyof typeof basisInfoForm, type = 'text') => (
    <label className="min-w-0 text-sm font-medium text-gray-600">{label}
      <input type={type} className={inputStyle} value={basisInfoForm[key]} onChange={e => setBasisInfoForm(p => ({ ...p, [key]: e.target.value }))} />
    </label>
  )
  const editTabs = [
    { key: 'basis' as const, label: 'Basisgegevens' },
    { key: 'prijs' as const, label: 'Prijs' },
    { key: 'contract' as const, label: 'Contract Info' },
    { key: 'status' as const, label: 'Status' },
  ]

  return (<>
    <div className="min-h-screen bg-[#F8F7F2]">
      <header className={`sticky top-0 z-30 bg-gradient-to-r ${headerColor} text-white shadow-sm safe-top`}>
        <div className="max-w-6xl mx-auto flex items-center gap-3 px-3 sm:px-6 py-3">
          <button onClick={() => navigate('/')} aria-label="Terug naar boekingen" className="shrink-0 p-2 rounded-xl hover:bg-white/20 text-white"><ArrowLeft size={20} /></button>
          <div className="min-w-0 flex-1">
            <h1 className="text-base sm:text-xl font-bold text-white truncate">{bookingName}</h1>
            <p className="text-xs sm:text-sm text-white/95 truncate">{dateLabel} · {booking.type_feest === 'Trouw' ? 'Trouwfeest' : booking.type_feest}</p>
          </div>
          <button ref={editTriggerRef} onClick={() => changeEditSection(activeWorkspaceTab === 'contract' ? 'contract' : 'basis')} className="shrink-0 flex items-center gap-1.5 bg-white hover:bg-white/90 text-gray-900 rounded-xl px-3 sm:px-4 py-2.5 text-sm font-semibold shadow-sm"><Pencil size={15} /> Bewerken</button>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-3 sm:px-6 py-4 sm:py-6 pb-[calc(6rem+env(safe-area-inset-bottom))] lg:pb-6 grid grid-cols-1 lg:grid-cols-[230px_minmax(0,1fr)] items-start gap-5">
        <aside className="lg:sticky lg:top-24 space-y-3">
          <WorkspaceTabs active={activeWorkspaceTab} onChange={(tab) => { setActiveWorkspaceTab(tab); window.scrollTo({ top: 0 }) }} />
          <div className="bg-white rounded-2xl border border-gray-200/80 p-2 grid grid-cols-4 lg:grid-cols-1 gap-1">
            <a href={portalUrl()} target="_blank" rel="noopener noreferrer" className={action}><ExternalLink size={16} /> Klantpagina</a>
            <button onClick={copyPortalLink} className={action} aria-label="Kopieer klantlink"><Copy size={16} /> <span>Kopieer link</span></button>
            <button onClick={() => navigate(`/gigsheet/${id}`)} className={action}><Printer size={16} /> DJ Sheet</button>
            <button onClick={() => navigate(`/prijs/${id}`)} className={action}><Euro size={16} /> Prijsoverzicht</button>
          </div>
        </aside>

        <div className="min-w-0 space-y-4">
          {isAanvraag && <div className="flex flex-wrap items-center gap-3 bg-amber-50 border border-amber-200 rounded-xl p-3">
            <div className="flex-1 min-w-[140px]"><p className="text-sm font-semibold text-amber-800">Nieuwe aanvraag</p>{booking.created_at && <p className="text-xs text-amber-700">Ontvangen op {booking.created_at.slice(0,10).split('-').reverse().join('/')}</p>}</div>
            <button onClick={handleConfirmBooking} className="flex items-center gap-2 bg-[#064C3D] text-white rounded-xl px-3 py-2 text-sm font-semibold"><CheckCircle2 size={15} /> Bevestig als boeking</button>
          </div>}
          {activeWorkspaceTab === 'overzicht' ? <>
            {!isAanvraag && <BookingStatusPills booking={booking} />}
            {booking.vragenlijst_updated_at && booking.vragenlijst_first_submitted_at && <button onClick={() => setShowVragenlijstModal(true)} className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">Vragenlijst aangepast · Bekijk wijzigingen</button>}
            <section className={card}>
              <h2 className="text-base font-bold text-gray-900 mb-4">Feestgegevens</h2>
              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-4">
                <Field label="Feestsoort" value={booking.type_feest === 'Trouw' ? 'Trouwfeest' : booking.type_feest} />
                <Field label="Datum" value={dateLabel} />
                <Field label="Locatie" value={booking.locatie_naam || 'Nog niet bekend'} />
                <Field label="Adres locatie" value={booking.locatie_adres} />
                <Field label="Aantal gasten" value={booking.aantal_gasten} />
                <Field label="Formule" value={pricingSummary.formule?.label} />
                <Field label="Thema" value={booking.thema} />
                <Field label="Jarige" value={booking.verjaardag_naam_leeftijd} />
              </dl>
            </section>
            {booking.vroeger_aanwezig_receptie_na_contract ? <p role="status" className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">Prijswijziging na contract: controleer het bestaande contract.</p> : null}
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
          {/* Planning */}
          <Section title="Planning" icon={<Clock size={15} />}>
            <div className="space-y-2">
              {[
                { label: 'Ceremonie', value: booking.uur_ceremonie },
                { label: 'Receptie', value: booking.uur_receptie },
                { label: 'Diner', value: booking.uur_diner },
                { label: 'Dessert', value: booking.uur_dessert },
                { label: 'Dansfeest', value: booking.uur_dansfeest },
                { label: 'Midnight Snack', value: booking.uur_midnightsnack },
                { label: 'Einduur', value: booking.einduur },
              ].filter(x => x.value).map(x => (
                <div key={x.label} className="flex items-center justify-between py-1.5 border-b border-gray-100 last:border-0">
                  <span className="text-sm text-gray-500">{x.label}</span>
                  <span className="font-mono text-gray-900 font-medium">{x.value}</span>
                </div>
              ))}
              {!booking.uur_receptie && !booking.uur_diner && (
                <p className="text-sm text-gray-400 italic">Nog niet ingevuld door klant</p>
              )}
            </div>
          </Section>

          {/* Muziek */}
          <Section title="Muziek" icon={<Music2 size={15} />}>
            <dl className="grid grid-cols-1 gap-3">
              <Field label="Top Genres" value={booking.top_genres} />
              <Field label="Flop Genres" value={booking.flop_genres} />
              <Field label="Must Play" value={booking.must_play} />
              <Field label="Do Not Play" value={booking.do_not_play} />
              {booking.spotify_link && (
                <div>
                  <dt className="text-xs text-gray-400 uppercase tracking-wider">Spotify</dt>
                  <dd className="mt-0.5">
                    <a href={booking.spotify_link} target="_blank" rel="noopener noreferrer"
                      className="text-green-600 hover:text-green-700 text-sm underline break-all">
                      {booking.spotify_link}
                    </a>
                  </dd>
                </div>
              )}
              <Field label="Muziek Diner" value={booking.muziek_diner} />
              {booking.verzoeknummers && (
                <div>
                  <dt className="text-xs text-gray-400 uppercase tracking-wider">Verzoeknummers</dt>
                  <dd className={`text-sm mt-0.5 font-medium ${
                    booking.verzoeknummers === 'Ja' ? 'text-green-600' :
                    booking.verzoeknummers === 'Nee' ? 'text-red-500' : 'text-amber-500'
                  }`}>🎤 {booking.verzoeknummers}</dd>
                </div>
              )}
              {isTrouw && <>
                <Field label="Intrede Zaal" value={booking.intrede_zaal_nummer} />
                <Field label="Intrede Taart" value={booking.intrede_taart_nummer} />
                <Field label="Openingsdans" value={booking.openingsdans_nummer} />
                <Field label="Tweede Dans" value={parseTweedeDans(booking.tweede_dans_nummer)} />
                <Field label="Boeket Werpen" value={booking.boeket_werpen_nummer} />
              </>}
              {booking.verjaardag_naam_leeftijd && (
                <Field label="Verjaardag" value={booking.verjaardag_naam_leeftijd} />
              )}
            </dl>
          </Section>

          {/* Voorzieningen */}
          <button type="button" onClick={() => navigate('/zalen?' + new URLSearchParams({
            booking: String(booking.id), venue: String(booking.venue_id || ''), naam: booking.locatie_naam || '', adres: booking.locatie_adres || '',
          }).toString())} className="w-full flex items-center gap-3 text-left bg-white rounded-2xl shadow-sm border border-teal-100 p-4 hover:border-teal-300 transition-colors">
            <span className="flex items-center justify-center w-10 h-10 rounded-xl bg-teal-100 text-teal-700 shrink-0"><Building2 size={20} /></span>
            <span className="flex-1 min-w-0">
              <span className="block font-semibold text-gray-900">Zaal</span>
              <span className="block text-sm text-gray-500 truncate">{booking.locatie_naam || 'Zoek een zaal in het register'}</span>
            </span>
            <ChevronRight className="text-teal-600 shrink-0" size={20} />
          </button>
          <Section title="Benodigdheden en zaalafspraken" icon={<Speaker size={15} />}>
            <dl className="grid grid-cols-1 gap-3 mb-4">
              <Field label="Naam Zaal" value={booking.locatie_naam} />
              <Field label="📍 Adres Zaal" value={booking.locatie_adres} />
              <Field label="Zaal Contact" value={booking.zaal_contact} />
              <Field label="Leveranciers / partners" value={formatLeveranciers(booking.leveranciers_info)} />
              <Field label="Geluidsbeperking" value={booking.geluidsbeperking_info} />
              <Field label="Wifi Code" value={booking.wifi_code} mono />
              <Field label="🚗 Parkeren / Laden" value={booking.parkeren_info} />
              {booking.gelijkvloers !== undefined && booking.gelijkvloers !== null && (
                <div>
                  <dt className="text-xs text-gray-400 uppercase tracking-wider">Toegankelijkheid</dt>
                  <dd className="text-sm text-gray-900 mt-0.5">
                    {booking.gelijkvloers ? '🏠 Gelijkvloers' : '🏢 Verdieping / Lift'}
                  </dd>
                </div>
              )}
            </dl>
            <p className="text-xs text-gray-500 mb-2">Voorziet de DJ</p>
            <div className="grid grid-cols-2 gap-2">
              <BoolField label="Muziekinstallatie" value={booking.speakers_aanwezig} icon={<Speaker size={12} />} />
              <BoolField label="Lichtshow" value={booking.licht_aanwezig} icon={<Lightbulb size={12} />} />
              <BoolField label="Microfoon" value={booking.micro_aanwezig} icon={<Mic size={12} />} />
              <BoolField label="DJ-BOOTH / DJ-TAFEL" value={booking.dj_booth_aanwezig} icon={<Music2 size={12} />} />
              <BoolField label="Uplights" value={booking.uplights_aanwezig} icon={<Zap size={12} />} />
            </div>
          </Section>

            {/* Extra's */}
          <Section title="Extra's" icon={<Star size={15} />}>
            <div className="grid grid-cols-2 gap-2">
              <BoolField label="Digitale Photobooth" value={booking.digital_booth} icon={<Star size={12} />} />
              <BoolField label="Photobooth met Prints" value={booking.retro_booth} icon={<Star size={12} />} />
              <BoolField label="Extra Luidspreker voor Receptie" value={booking.draadloze_speaker} icon={<Volume2 size={12} />} />
              <BoolField label="Karaoke" value={booking.karaoke} icon={<Mic size={12} />} />
            </div>
          </Section>
        </div>

        {/* Klant feedback */}
        {(booking.feedback_vragenlijst || booking.feedback_herkomst) && (
          <Section title="Feedback klant" icon={<span>💬</span>}>
            <div className="space-y-3">
              {booking.feedback_vragenlijst && (
                <div>
                  <p className="text-[11px] font-semibold text-gray-400 uppercase tracking-wider mb-1">Hoe vond de klant de vragenlijst?</p>
                  <span className="inline-flex items-center px-3 py-1.5 rounded-full text-sm font-medium bg-blue-50 text-blue-700 border border-blue-200">
                    {booking.feedback_vragenlijst}
                  </span>
                </div>
              )}
              {booking.feedback_herkomst && (
                <div>
                  <p className="text-[11px] font-semibold text-gray-400 uppercase tracking-wider mb-1">Hoe gevonden?</p>
                  <span className="inline-flex items-center px-3 py-1.5 rounded-full text-sm font-medium bg-purple-50 text-purple-700 border border-purple-200">
                    {booking.feedback_herkomst}
                  </span>
                </div>
              )}
            </div>
          </Section>
        )}

        {/* Zaalfoto's */}
        {(() => {
                    type ZaalFoto = { naam: string; type: string; key: string; category?: string }
          let fotos: ZaalFoto[] = []
          try {
            const parsed = booking.zaal_fotos ? JSON.parse(booking.zaal_fotos) : []
            fotos = Array.isArray(parsed)
              ? parsed.filter((f): f is ZaalFoto => !!f && typeof f.naam === 'string' && typeof f.type === 'string' && typeof f.key === 'string' && f.category !== 'uitnodiging')
              : []
          } catch {}
          if (fotos.length === 0) return null
          return (
            <Section title="Zaalfoto's & Plattegrond" icon={<span>📸</span>}>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {fotos.map((f, i) => (
                  <a
                    key={i}
                    href={`/api/uploads/${f.key}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex flex-col items-center gap-2 bg-gray-50 border border-gray-200 hover:border-[#064C3D] rounded-xl p-3 transition-colors group"
                  >
                    <span className="text-3xl">{f.type.startsWith('image/') ? '🖼️' : '📄'}</span>
                    <span className="text-xs text-gray-600 group-hover:text-[#064C3D] text-center truncate w-full transition-colors">{f.naam}</span>
                    <span className="text-[10px] text-[#064C3D] font-medium">Openen →</span>
                  </a>
                ))}
              </div>
            </Section>
          )
        })()}

          </> : <>
            <EventWorkspace booking={booking} activeTab={activeWorkspaceTab} />
            {activeWorkspaceTab === 'contract' && !isAanvraag && <section className={card}>
              <h2 className="text-base font-bold text-gray-900 mb-4">Contract & factuur</h2>
          {/* Betalingsinstructies */}
          <div className="mb-4">
            <label className="text-xs font-medium text-gray-500 uppercase tracking-wider">Betalingsinstructies (zichtbaar voor klant)</label>
            <div className="mt-1 w-full bg-gray-50 border border-gray-200 text-gray-700 rounded-xl px-3 py-2 text-sm">
              Voor de bevestiging van uw boeking vragen wij een vast voorschot van € 100,00. U krijgt hiervan binnenkort een Billit factuur via mail.
            </div>
          </div>

          {/* Billit Factuur upload + acties */}
          <div className="flex flex-wrap items-center gap-3">
            {/* Factuur status */}
            <div className={`flex items-center gap-2 px-3 py-2 rounded-xl border text-sm font-medium ${
              booking.has_billit_factuur_pdf || booking.billit_factuur_naam
                ? 'bg-green-50 border-green-200 text-green-700'
                : 'bg-gray-50 border-gray-200 text-gray-400'
            }`}>
              {booking.has_billit_factuur_pdf || booking.billit_factuur_naam
                ? <><CheckCircle2 size={14} /> {booking.billit_factuur_naam || 'Factuur geüpload'}</>
                : <><XCircle size={14} /> Geen factuur</>
              }
            </div>

            {/* Upload knop */}
            <input ref={fileInputRef} type="file" accept=".pdf" className="hidden" onChange={handleFactuurUpload} />
            <button
              onClick={() => fileInputRef.current?.click()}
              disabled={factuurUploading}
              className="flex items-center gap-2 bg-gray-100 hover:bg-gray-200 disabled:opacity-50 text-gray-900 px-3 py-2 rounded-xl text-sm font-medium transition-colors"
            >
              <Upload size={14} /> {factuurUploading ? 'Uploaden...' : 'Billit PDF Uploaden'}
            </button>

            {/* Factuur bekijken */}
            {(booking.has_billit_factuur_pdf || booking.billit_factuur_naam) && (
              <button
                onClick={openFactuur}
                className="flex items-center gap-2 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 px-3 py-2 rounded-xl text-sm font-medium transition-colors"
              >
                <ExternalLink size={14} /> Factuur Bekijken
              </button>
            )}

            <div className="flex-1" />

            {/* Contract genereren — slechts 1x, vernieuwen met code 7777 */}
            {(booking.has_contract_pdf || booking.contract_pdf) ? (
              <div className="flex flex-wrap items-center gap-2">
                <span className="flex items-center gap-1.5 text-xs text-green-700 bg-green-50 border border-green-200 px-3 py-2 rounded-xl font-medium">
                  <CheckCircle2 size={13} /> Contract aangemaakt
                </span>
                <button
                  onClick={async () => {
                    const naam = (booking.naam_organisator || 'boeking').replace(/[^a-z0-9]/gi, '-').toLowerCase()
                    const datum = booking.feest_datum || 'datum'
                    // Gebruik lokale copy indien zojuist gegenereerd, anders haal op via API
                    const pdfBase64 = booking.contract_pdf
                      || await import('../lib/api').then(m => m.getBookingPDF(String(booking.id), 'contract'))
                    if (!pdfBase64) { alert('Contract niet beschikbaar'); return }
                    const bytes = Uint8Array.from(atob(pdfBase64), c => c.charCodeAt(0))
                    const blob = new Blob([bytes], { type: 'application/pdf' })
                    const url = URL.createObjectURL(blob)
                    const a = document.createElement('a')
                    a.href = url
                    a.download = `contract-djkwinten-${naam}-${datum}.pdf`
                    document.body.appendChild(a)
                    a.click()
                    document.body.removeChild(a)
                    setTimeout(() => URL.revokeObjectURL(url), 10000)
                  }}
                  className="flex items-center gap-1.5 text-xs text-[#064C3D] bg-blue-50 border border-blue-200 px-3 py-2 rounded-xl font-medium hover:bg-blue-100 transition-colors"
                >
                  <Download size={13} /> Downloaden
                </button>
                <button
                  onClick={async () => {
                    const code = prompt('Voer de code in om het contract te hernieuwen:')
                    if (code !== '7777') { if (code !== null) alert('Ongeldige code.'); return }
                    setContractGenerating(true)
                    try {
                      const contractDraft = { ...booking,
                        extra_prijzen: booking.extra_prijzen,
                        basisprijs: booking.basisprijs,
                        adres_organisator: booking.adres_organisator,
                        voorschot_instructies: booking.voorschot_instructies
                      }
                      const contractBooking = { ...contractDraft, totaalprijs: calculateBookingPricing(contractDraft).totaalprijs }
                      const pdfBase64 = await generateContractPDFBase64(contractBooking)
                      const saved = await updateContractInfo(booking.id, { contract_pdf: pdfBase64 })
                      if (!saved?.success) throw new Error(saved?.error || 'Contract opslaan mislukt')
                      setBooking(prev => prev ? { ...prev, contract_pdf: pdfBase64, has_contract_pdf: 1 } : prev)
                      const naam = (contractBooking.naam_organisator || 'boeking').replace(/[^a-z0-9]/gi, '-').toLowerCase()
                      const datum = contractBooking.feest_datum || 'datum'
                      const bytes = Uint8Array.from(atob(pdfBase64), c => c.charCodeAt(0))
                      const blob = new Blob([bytes], { type: 'application/pdf' })
                      const url = URL.createObjectURL(blob)
                      const a = document.createElement('a')
                      a.href = url
                      a.download = `contract-djkwinten-${naam}-${datum}.pdf`
                      document.body.appendChild(a)
                      a.click()
                      document.body.removeChild(a)
                      setTimeout(() => URL.revokeObjectURL(url), 10000)
                    } catch (err) {
                      const msg = err instanceof Error ? err.message : String(err)
                      alert('Contract genereren mislukt:\n' + msg)
                    } finally {
                      setContractGenerating(false)
                    }
                  }}
                  disabled={contractGenerating}
                  className="flex items-center gap-1.5 text-xs text-orange-700 bg-orange-50 border border-orange-200 px-3 py-2 rounded-xl font-medium hover:bg-orange-100 transition-colors disabled:opacity-60"
                >
                  <RefreshCw size={13} /> {contractGenerating ? '...' : 'Hernieuwen'}
                </button>
              </div>
            ) : (
              <button
                disabled={contractGenerating}
                onClick={async () => {
                  setContractGenerating(true)
                  try {
                    const contractDraft = { ...booking,
                      extra_prijzen: booking.extra_prijzen,
                      basisprijs: booking.basisprijs,
                      adres_organisator: booking.adres_organisator,
                      voorschot_instructies: booking.voorschot_instructies
                    }
                    const contractBooking = { ...contractDraft, totaalprijs: calculateBookingPricing(contractDraft).totaalprijs }
                    const pdfBase64 = await generateContractPDFBase64(contractBooking)
                    const saved = await updateContractInfo(booking.id, { contract_pdf: pdfBase64 })
                      if (!saved?.success) throw new Error(saved?.error || 'Contract opslaan mislukt')
                    setBooking(prev => prev ? { ...prev, contract_pdf: pdfBase64, has_contract_pdf: 1 } : prev)
                    const naam = (contractBooking.naam_organisator || 'boeking').replace(/[^a-z0-9]/gi, '-').toLowerCase()
                    const datum = contractBooking.feest_datum || 'datum'
                    const bytes = Uint8Array.from(atob(pdfBase64), c => c.charCodeAt(0))
                    const blob = new Blob([bytes], { type: 'application/pdf' })
                    const url = URL.createObjectURL(blob)
                    const a = document.createElement('a')
                    a.href = url
                    a.download = `contract-djkwinten-${naam}-${datum}.pdf`
                    document.body.appendChild(a)
                    a.click()
                    document.body.removeChild(a)
                    setTimeout(() => URL.revokeObjectURL(url), 10000)
                  } catch (err) {
                    const msg = err instanceof Error ? err.message : String(err)
                    console.error('Contract generatie mislukt:', err)
                    alert('Contract genereren mislukt:\n' + msg)
                  } finally {
                    setContractGenerating(false)
                  }
                }}
                className="flex items-center gap-2 bg-[#064C3D] hover:bg-[#043B30] disabled:opacity-60 text-white px-3 py-2 rounded-xl text-sm font-semibold transition-colors"
              >
                <Download size={14} /> {contractGenerating ? 'Genereren...' : 'Contract Genereren'}
              </button>
            )}
          </div>

            </section>}
          </>}
        </div>
      </main>
    </div>

    {editSection && <div className="fixed inset-0 z-50 bg-black/40 flex justify-center items-end sm:items-center sm:p-4" onClick={e => { if (e.target === e.currentTarget) changeEditSection(null) }}>
      <section ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="booking-edit-title" className="bg-white w-full sm:max-w-3xl max-h-[92dvh] sm:max-h-[88dvh] rounded-t-2xl sm:rounded-2xl shadow-2xl flex flex-col overflow-hidden">
        <header className="shrink-0 px-4 sm:px-6 pt-4 border-b border-gray-200">
          <div className="flex items-center justify-between gap-3 mb-4">
            <div className="min-w-0"><h2 id="booking-edit-title" className="text-lg font-bold text-gray-900">Boeking bewerken</h2><p className="text-xs text-gray-500 truncate">{bookingName}</p></div>
            <button autoFocus onClick={() => changeEditSection(null)} className="p-2 rounded-xl hover:bg-gray-100 text-gray-500" aria-label="Bewerkvenster sluiten"><X size={20} /></button>
          </div>
          <nav aria-label="Bewerkonderdelen" className="flex gap-1 overflow-x-auto">
            {editTabs.filter(t => t.key !== 'status' || !isAanvraag).map(t => <button key={t.key} onClick={() => changeEditSection(t.key)} className={`shrink-0 px-3 py-2.5 text-sm font-semibold border-b-2 ${editSection === t.key ? 'text-[#064C3D] border-[#064C3D]' : 'text-gray-500 border-transparent'}`}>{t.label}</button>)}
          </nav>
        </header>
        <div className="overflow-y-auto overscroll-contain p-4 sm:p-6" onChange={() => { if (editSection !== 'status') setEditDirty(true) }}>
          {editSection === 'basis' && <div className="space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label className="text-sm font-medium text-gray-600">Feestsoort
                <select value={basisInfoForm.type_feest} onChange={e => setBasisInfoForm(p => ({...p, type_feest: e.target.value}))} className={inputStyle}>
                  {Array.from(new Set(['Algemeen','Trouw','Verjaardag','Personeelsfeest','Jubileum','Communie',basisInfoForm.type_feest])).filter(Boolean).map(type => <option key={type} value={type}>{type === 'Trouw' ? 'Trouwfeest' : type}</option>)}
                </select>
              </label>
              {basisField('Feestdatum','feest_datum','date')}
              {basisField('Naam organisator / klant','naam_organisator')}
              {basisField('Bedrijf','bedrijfsnaam')}
              {basisInfoForm.type_feest === 'Trouw' && <>{basisField('Partner 1','naam_partner1')}{basisField('Partner 2','naam_partner2')}</>}
              {basisInfoForm.type_feest === 'Verjaardag' && basisField('Naam en leeftijd jarige','verjaardag_naam_leeftijd')}
              {basisField('E-mail','email','email')}
              {basisField('Telefoon','telefoon','tel')}
              {isAanvraag && basisField('Ontvangen op','created_at','date')}
              <label className="text-sm font-medium text-gray-600 sm:col-span-2">Adres organisator<input value={contractForm.adres_organisator} onChange={e => setContractForm(p => ({...p, adres_organisator: e.target.value}))} className={inputStyle} /></label>
              <label className="text-sm font-medium text-gray-600 sm:col-span-2">Titel klantpagina<input value={portalTitle} onChange={e => setPortalTitle(e.target.value)} placeholder={bookingName} className={inputStyle} /></label>
            </div>
            <button onClick={saveBasisInfo} disabled={basisInfoSaving} className="flex w-full sm:w-auto justify-center gap-2 items-center bg-[#064C3D] text-white px-4 py-3 rounded-xl font-semibold text-sm disabled:opacity-50"><Save size={16} />{basisInfoSaving ? 'Opslaan…' : 'Basisgegevens opslaan'}</button>
          </div>}
          {editSection === 'prijs' && <div>
          {/* Prijsopbouw */}
          {(() => {
            const EXTRA_LABELS: Record<string, string> = {
              digital_booth: 'Digitale Photobooth',
              retro_booth: 'Photobooth met Prints',
              draadloze_speaker: 'Extra Luidspreker',
              karaoke: 'Karaoke',
            }
            const extraPrijzen: Record<string, string> = parseExtraPrices(contractForm.extra_prijzen)
            const gekozenFormule = getWeddingFormula(extraPrijzen[WEDDING_FORMULA_EXTRA_KEY])
            const isTrouwfeest = booking.type_feest === 'Trouw'
            const basisVal = contractForm.basisprijs ? parseFloat(contractForm.basisprijs) : 0
            const pricing = calculateBookingPricing({
              ...booking,
              basisprijs: basisVal,
              extra_prijzen: contractForm.extra_prijzen,
            })
            const kortingVal = pricing.korting
            const extrasTotal = pricing.extrasTotaal + pricing.kilometervergoeding
            const earlyReceptionLine = pricing.extras.find(extra => extra.key === 'vroeger_aanwezig_receptie')
            const overigeExtrasTotal = extrasTotal - (earlyReceptionLine?.amount || 0)
            const totaal = pricing.totaalprijs

            const recalc = (basis: string, prijzen: Record<string, string>) => String(calculateBookingPricing({
              ...booking,
              basisprijs: parseFloat(basis) || 0,
              extra_prijzen: stringifyExtraPrices(prijzen),
            }).totaalprijs)

            const updateExtraPreis = (key: string, val: string) => {
              const updated = { ...extraPrijzen, [key]: val }
              setContractForm(p => ({ ...p, extra_prijzen: stringifyExtraPrices(updated), totaalprijs: recalc(p.basisprijs, updated) }))
            }

            const updateBasis = (val: string) => {
              setContractForm(p => ({ ...p, basisprijs: val, totaalprijs: recalc(val, extraPrijzen) }))
            }

            const updateKorting = (val: string) => {
              const updated = { ...extraPrijzen, _korting: val }
              setContractForm(p => ({ ...p, extra_prijzen: stringifyExtraPrices(updated), totaalprijs: recalc(p.basisprijs, updated) }))
            }

            const updateKortingUitleg = (val: string) => {
              const updated = { ...extraPrijzen, [DISCOUNT_NOTE_EXTRA_KEY]: val }
              setContractForm(p => ({ ...p, extra_prijzen: stringifyExtraPrices(updated) }))
            }

            const updateWeddingFormula = (formulaKey: string) => {
              setEditDirty(true)
              const formula = getWeddingFormula(formulaKey)
              if (!formula) return
              const updated: Record<string, string> = { ...extraPrijzen, [WEDDING_FORMULA_EXTRA_KEY]: formula.key }
              delete updated.ceremonie_set
              setContractForm(p => ({
                ...p,
                basisprijs: String(formula.price),
                extra_prijzen: stringifyExtraPrices(updated),
                totaalprijs: recalc(String(formula.price), updated),
              }))
            }

            const updateKmVergoeding = (val: string) => {
              const updated: Record<string, string> = { ...extraPrijzen }
              if (val === '') delete updated._km_vergoeding
              else updated._km_vergoeding = String(getManualKilometervergoeding(val))
              setContractForm(p => ({ ...p, extra_prijzen: stringifyExtraPrices(updated), totaalprijs: recalc(p.basisprijs, updated) }))
            }

            return (
              <div className="mb-4 space-y-3">
                {earlyReceptionLine?.addedAfterContract && (
                  <div className="rounded-xl border-2 border-amber-300 bg-amber-50 p-3">
                    <p className="text-sm font-black text-amber-800">Prijswijziging na contract</p>
                    <p className="mt-1 text-xs leading-relaxed text-amber-700">
                      De klant koos via de vragenlijst voor “Vroeger aanwezig vanaf receptie”. Hierdoor komt er €75 bij. Het bestaande contract is niet automatisch aangepast; controleer en bevestig de nieuwe prijs.
                    </p>
                  </div>
                )}
                {isTrouwfeest && (
                  <div className="bg-pink-50 border border-pink-200 rounded-xl p-3 space-y-3">
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <label className="text-xs font-bold text-pink-700 uppercase tracking-wider">Trouwformule</label>
                        <p className="text-[11px] text-pink-600 mt-0.5">Bepaalt automatisch de basisprijs. Manueel aanpassen blijft mogelijk.</p>
                      </div>
                      {gekozenFormule && <span className="text-xs font-bold text-pink-700 bg-white border border-pink-200 rounded-full px-2.5 py-1">{formatEuro(gekozenFormule.price)}</span>}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      {WEDDING_FORMULAS.map(formule => (
                        <button
                          key={formule.key}
                          type="button"
                          onClick={() => updateWeddingFormula(formule.key)}
                          className={`text-left rounded-xl border p-3 transition-all ${
                            gekozenFormule?.key === formule.key
                              ? 'bg-white border-pink-500 ring-2 ring-pink-200'
                              : 'bg-white/70 border-pink-100 hover:border-pink-300'
                          }`}
                        >
                          <div className="text-lg">{formule.emoji}</div>
                          <div className="text-xs font-bold text-gray-900 mt-1 leading-tight">{formule.shortLabel}</div>
                          <div className="text-xs text-pink-600 font-semibold mt-1">{formatEuro(formule.price)}</div>
                        </button>
                      ))}
                    </div>
                    {gekozenFormule && (
                      <details className="bg-white rounded-xl border border-pink-100 px-3 py-2">
                        <summary className="cursor-pointer text-xs font-bold text-gray-700">Inbegrepen in {gekozenFormule.label}</summary>
                        <ul className="mt-2 space-y-1.5 text-xs text-gray-600 list-disc pl-4">
                          {gekozenFormule.includes.map(item => <li key={item}>{item}</li>)}
                        </ul>
                      </details>
                    )}
                    {!gekozenFormule && (
                      <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                        Oude trouwofferte zonder formule. Kies hierboven een formule om het nieuwe systeem te gebruiken; de huidige basisprijs blijft intussen behouden.
                      </p>
                    )}
                  </div>
                )}

                {/* Basisprijs + Korting rij */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="bg-blue-50 border border-blue-200 rounded-xl p-3">
                    <label className="text-xs font-bold text-[#064C3D] uppercase tracking-wider">Basisprijs</label>
                    <div className="flex items-center gap-1.5 mt-1.5">
                      <span className="text-gray-400 text-sm">€</span>
                      <input
                        type="number" min="0" step="0.01" placeholder="0.00"
                        value={contractForm.basisprijs}
                        onChange={e => updateBasis(e.target.value)}
                        className="min-w-0 flex-1 bg-white border border-blue-200 text-gray-900 rounded-xl px-2 py-2 text-sm focus:outline-none focus:border-[#064C3D] focus:ring-2 focus:ring-[#064C3D]/20 transition-all"
                      />
                    </div>
                  </div>
                  <div className="bg-green-50 border border-green-200 rounded-xl p-3">
                    <label className="text-xs font-bold text-green-700 uppercase tracking-wider">Korting</label>
                    <div className="flex items-center gap-1.5 mt-1.5">
                      <span className="text-gray-400 text-sm">- €</span>
                      <input
                        type="number" min="0" step="0.01" placeholder="0.00"
                        value={extraPrijzen['_korting'] || ''}
                        onChange={e => updateKorting(e.target.value)}
                        className="min-w-0 flex-1 bg-white border border-green-200 text-gray-900 rounded-xl px-2 py-2 text-sm focus:outline-none focus:border-green-400 focus:ring-2 focus:ring-green-400/20 transition-all"
                      />
                    </div>
                    <label className="block text-[11px] font-semibold text-green-700 mt-3 mb-1">Omschrijving korting (optioneel)</label>
                    <input
                      type="text"
                      maxLength={120}
                      placeholder="Bijv. Vriendenkorting of commerciële geste"
                      value={extraPrijzen[DISCOUNT_NOTE_EXTRA_KEY] || ''}
                      onChange={e => updateKortingUitleg(e.target.value)}
                      className="w-full bg-white border border-green-200 text-gray-900 rounded-xl px-2 py-2 text-sm focus:outline-none focus:border-green-400 focus:ring-2 focus:ring-green-400/20 transition-all"
                    />
                  </div>
                </div>

                {/* Extra's meerprijs */}
                <div className="border border-gray-200 rounded-xl overflow-hidden">
                  <div className="bg-gray-50 px-3 py-2 border-b border-gray-200">
                    <p className="text-xs font-bold text-gray-500 uppercase tracking-wider">Meerprijs per Extra</p>
                    <p className="text-[11px] text-gray-400 mt-0.5">Standaardprijzen worden automatisch ingevuld voor geselecteerde extra's</p>
                  </div>
                  <div className="divide-y divide-gray-100">
                    {Object.entries(EXTRA_LABELS).map(([key, label]) => {
                      const isActive = booking[key as keyof typeof booking]
                      return (
                        <div key={key} className="flex items-center gap-3 px-3 py-2.5">
                          <span className="text-xs text-gray-700 flex-1">{label}</span>
                          {isActive
                            ? <span className="text-[10px] text-green-600 font-medium bg-green-50 px-1.5 py-0.5 rounded">geselecteerd</span>
                            : <span className="text-[10px] text-gray-400 bg-gray-100 px-1.5 py-0.5 rounded">niet gekozen</span>
                          }
                          <div className="flex items-center gap-1">
                            <span className="text-gray-400 text-xs">+ €</span>
                            <input
                              type="number" min="0" step="0.01" placeholder="0"
                              value={extraPrijzen[key] || ''}
                              onChange={e => updateExtraPreis(key, e.target.value)}
                              className="w-20 bg-gray-50 border border-gray-200 text-gray-900 rounded-lg px-2 py-1 text-xs focus:outline-none focus:border-[#064C3D] transition-all"
                            />
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </div>

                {/* Kilometervergoeding */}
                <div className="border border-amber-200 bg-amber-50 rounded-xl overflow-hidden">
                  <div className="px-3 py-2 border-b border-amber-200">
                    <p className="text-xs font-bold text-amber-700 uppercase tracking-wider">Kilometervergoeding</p>
                    <p className="text-[11px] text-amber-700 mt-0.5">Vul het afgesproken bedrag handmatig in. Leeg laten is € 0.</p>
                  </div>
                  <div className="p-3">
                    <label className="text-[10px] font-bold text-amber-700 uppercase">Bedrag</label>
                    <div className="flex items-center gap-1.5 mt-1">
                      <span className="text-amber-700 text-sm">€</span>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={extraPrijzen._km_vergoeding ?? ''}
                        onChange={e => updateKmVergoeding(e.target.value)}
                        className="w-full sm:w-40 bg-white border border-amber-200 rounded-lg px-2 py-1.5 text-xs"
                        placeholder="0,00"
                      />
                    </div>
                  </div>
                </div>

                {/* Totaal berekend */}
                <div className="bg-gray-900 rounded-xl px-4 py-3">
                  <div className="flex items-start justify-between mb-2">
                    <div>
                      <p className="text-xs text-gray-400">Totaalprijs (berekend)</p>
                      <p className="text-2xl font-bold text-white mt-0.5">€ {totaal.toFixed(2)}</p>
                    </div>
                    <div className="text-right">
                      <p className="text-xs text-gray-400">Restbedrag na voorschot</p>
                      <p className="text-lg font-semibold text-[#34C759]">€ {Math.max(0, totaal - 100).toFixed(2)}</p>
                    </div>
                  </div>
                  <div className="text-[11px] text-gray-500 space-y-0.5 border-t border-gray-700 pt-2">
                    <div className="flex justify-between"><span>DJ + materiaal</span><span>€ {basisVal.toFixed(2)}</span></div>
                    {earlyReceptionLine && <div className="flex justify-between text-amber-300"><span>Vroeger aanwezig vanaf receptie{earlyReceptionLine.addedAfterContract ? ' (later toegevoegd)' : ''}</span><span>+ € {earlyReceptionLine.amount.toFixed(2)}</span></div>}
                    {overigeExtrasTotal !== 0 && <div className="flex justify-between"><span>Overige extra's incl. km</span><span>+ € {overigeExtrasTotal.toFixed(2)}</span></div>}
                    {kortingVal > 0 && <div className="flex justify-between text-green-400"><span>Korting</span><span>- € {kortingVal.toFixed(2)}</span></div>}
                  </div>
                </div>

              </div>
            )
          })()}


            <button onClick={saveContractInfo} disabled={contractSaving} className="flex w-full sm:w-auto justify-center gap-2 items-center bg-[#064C3D] text-white px-4 py-3 rounded-xl font-semibold text-sm disabled:opacity-50"><Save size={16} />{contractSaving ? 'Opslaan…' : 'Prijs opslaan'}</button>
          </div>}
          {editSection === 'contract' && <div className="space-y-3">
            {(booking.status_contract || booking.has_contract_pdf) ? <div className="flex justify-end">                {booking.contract_info_unlocked ? (
                  <button
                    onClick={closeContractInfoForCustomer}
                    className="flex items-center gap-1.5 text-xs text-amber-700 bg-amber-50 border border-amber-200 px-3 py-2 rounded-xl font-medium hover:bg-amber-100 transition-colors"
                  >
                    Contract Info sluiten
                  </button>
                ) : (
                  <button
                    onClick={openContractInfoForCustomer}
                    className="flex items-center gap-1.5 text-xs text-amber-700 bg-amber-50 border border-amber-200 px-3 py-2 rounded-xl font-medium hover:bg-amber-100 transition-colors"
                  >
                    Contract Info openzetten
                  </button>
                )}
</div> : null}
            <ContractInfoTab booking={booking} editing onDirty={() => setEditDirty(true)} onSavingChange={setContractInfoSaving} onSaved={async () => { setEditDirty(false); setEditSection(null); await load(); requestAnimationFrame(() => editTriggerRef.current?.focus()) }} />
          </div>}
          {editSection === 'status' && <div className="space-y-3">
            <p className="text-sm text-gray-500">Statuswijzigingen worden direct opgeslagen.</p>
            <div className="flex flex-wrap gap-3">
              <StatusToggle label="Contract" value={booking.status_contract} onToggle={() => { if (!statusSaving) toggleStatus('status_contract') }} />
              <StatusToggle label="Voorschot" value={booking.status_voorschot} onToggle={() => { if (!statusSaving) toggleStatus('status_voorschot') }} />
            </div>
          </div>}
        </div>
        <footer className="shrink-0 border-t border-gray-200 p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] flex justify-end"><button onClick={() => changeEditSection(null)} className="text-sm font-semibold rounded-xl px-4 py-2 text-gray-700 hover:bg-gray-100">Sluiten</button></footer>
      </section>
    </div>}
    {showVragenlijstModal && <VragenlijstOverzichtModal booking={booking} onClose={() => setShowVragenlijstModal(false)} />}
  </>)
}
