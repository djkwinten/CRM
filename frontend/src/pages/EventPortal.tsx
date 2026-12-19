import { CustomerAppInstall } from '../components/CustomerAppInstall'
import { partnerPortalTitle } from '../../../shared/contractPartnerNames'
import { TipsSlideshow, type PublicTip } from '../features/party-tips/TipsSlideshow'
import { useEffect, useState } from 'react'
import { useParams, useSearchParams } from 'react-router-dom'
import { Calendar, CheckCircle2, ClipboardList, FileText, FolderOpen, MessageSquare, ExternalLink, Download, Lock, X } from 'lucide-react'
import { bookingFileDownloadUrl, BookingFile, getBooking, getBookingFiles, getContractInfo, getBookingPDF } from '../lib/api'
import { getContractGateState } from '../lib/contractGate'
import { Booking } from '../types/booking'
import { BookingContractInfo } from '../features/event-workspace/types'
import { parseExtraPrices, stringifyExtraPrices } from '../config/weddingFormulas'

type QuestionnaireUpload = { naam: string; type: string; key: string; category?: 'uitnodiging' | 'zaal_foto' | 'grondplan' }
function parseQuestionnaireUploads(raw?: string): QuestionnaireUpload[] {
  if (!raw) return []
  try { const parsed = JSON.parse(raw); return Array.isArray(parsed) ? parsed.filter(f => f?.naam && f?.key) : [] } catch { return [] }
}
function categoryLabel(category?: string) {
  if (category === 'uitnodiging') return 'Uitnodiging'
  if (category === 'grondplan') return 'Grondplan'
  if (category === 'zaal_foto') return 'Zaalfoto'
  return 'Vragenlijst-upload'
}

async function openRemoteFile(url: string, name: string) {
  const win = window.open('', '_blank', 'noopener,noreferrer')
  try {
    const res = await fetch(url)
    const contentType = res.headers.get('content-type') || ''
    if (!res.ok || contentType.includes('text/html')) throw new Error('Bestand kon niet worden geopend')
    const blob = await res.blob()
    const objectUrl = URL.createObjectURL(blob)
    if (win) {
      win.location.href = objectUrl
      setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000)
    } else {
      const a = document.createElement('a')
      a.href = objectUrl
      a.target = '_blank'
      a.rel = 'noopener noreferrer'
      a.download = name
      document.body.appendChild(a)
      a.click()
      a.remove()
      setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000)
    }
  } catch (e) {
    if (win) win.close()
    alert(e instanceof Error ? e.message : 'Bestand kon niet worden geopend')
  }
}
import { ContractInfoForm } from '../features/event-workspace/components/ContractInfoForm'

export function EventPortal() {
  const { slug } = useParams<{ slug: string }>()
  const [searchParams] = useSearchParams()
  const [booking, setBooking] = useState<Booking | null>(null)
  const [contractInfo, setContractInfo] = useState<BookingContractInfo | null>(null)
  const [loading, setLoading] = useState(true)
  const [pdfLoading, setPdfLoading] = useState<'contract' | 'factuur' | null>(null)
  const [tips,setTips]=useState<PublicTip[]>([])
  const [activeSection, setActiveSection] = useState<'contract' | 'vragenlijst' | 'bestanden' | 'communicatie' | 'feesttips' | null>(null)
  const [showFirstContractPopup, setShowFirstContractPopup] = useState(false)
  const [manualFiles, setManualFiles] = useState<BookingFile[]>([])
  const [contractInfoSubmitted, setContractInfoSubmitted] = useState(false)

  useEffect(() => {
    const section = searchParams.get('section')
    if (section === 'contract' || section === 'vragenlijst' || section === 'bestanden' || section === 'communicatie' || section === 'feesttips') {
      setActiveSection(section)
    }
  }, [searchParams])

  useEffect(() => {
    if (!slug) return
    setLoading(true)
    setTips([])
    let cancelled = false
    fetch('/api/party-tips/public/'+encodeURIComponent(slug),{cache:'no-store'}).then(r=>r.ok?r.json():{tips:[]}).then(data=>{if(!cancelled)setTips(data.tips||[])}).catch(()=>{})
    getBooking(slug).then(async b => {
      setBooking(b)
      if (b) {
        const info = await getContractInfo(b.id)
        if (info) {
          const prices = parseExtraPrices(b.extra_prijzen ?? info.extra_prijzen)
          if (b.type_feest !== 'Trouw' && prices._aanwezig_vanaf_receptie === undefined) {
            prices._aanwezig_vanaf_receptie = b.vroeger_aanwezig_receptie ? '1' : '0'
          }
          setContractInfo({
            ...info,
            basisprijs: b.basisprijs ?? info.basisprijs,
            extra_prijzen: stringifyExtraPrices(prices),
            afgesproken_prijs: b.totaalprijs ?? info.afgesproken_prijs,
          })
        } else setContractInfo(null)
        setManualFiles(await getBookingFiles(b.id))
        const gate = getContractGateState(b, info)
        setContractInfoSubmitted(gate.contractCompleted)
        setShowFirstContractPopup(!gate.canAccessQuestionnaire)
        if (!gate.canAccessQuestionnaire) setActiveSection('contract')
      }
      setLoading(false)
    })
    return () => { cancelled = true }
  }, [slug])

  if (loading) return <div className="min-h-screen bg-[#F8F7F2] flex items-center justify-center text-gray-400 animate-pulse">Eventpagina laden...</div>
  if (!booking) return <div className="min-h-screen bg-[#F8F7F2] flex items-center justify-center text-gray-500">Eventpagina niet gevonden</div>

  const title = booking.portal_title || (booking.type_feest==='Trouw' && contractInfo?.contract_ready ? partnerPortalTitle(contractInfo) : '') || booking.naam_organisator || 'Jullie eventpagina'
  const questionnairePath = booking.slug ? `/vragenlijst/${booking.slug}?direct=1` : `/formulier/${booking.id}?direct=1`
  const hasContract = !!(booking.contract_pdf || booking.has_contract_pdf)
  const hasFactuur = !!(booking.billit_factuur_pdf || booking.has_billit_factuur_pdf)
  const contractGate = getContractGateState(booking, contractInfo, contractInfoSubmitted)
  const contractInfoComplete = contractGate.contractInfoComplete
  const questionnaireFiles = parseQuestionnaireUploads(booking.zaal_fotos)
  const contractLocked = contractGate.contractLocked
  const customerTabsUnlocked = contractGate.canAccessQuestionnaire
  const handleContractSaved = (info: BookingContractInfo) => {
    setContractInfo(info)
    const firstNames=info.event_type==='Trouw'?partnerPortalTitle(info):''
    if(firstNames)setBooking(current=>current?{...current,portal_title:firstNames}:current)
    const nextGate = getContractGateState(booking, info, true)
    setContractInfoSubmitted(nextGate.contractCompleted)
    setShowFirstContractPopup(false)
    setActiveSection(null)
  }
  const logQuestionnaireGate = (source: string) => {
    console.info('[EventPortal] questionnaire gate', {
      source,
      bookingId: booking.id,
      phase: contractGate.phase,
      contractCompleted: contractGate.contractCompleted,
      contractLocked: contractGate.contractLocked,
      contractCreated: contractGate.contractCreated,
      questionnaireUnlocked: contractGate.questionnaireUnlocked,
      contractInfoComplete: contractGate.contractInfoComplete,
      contractInfoSubmitted,
      status_contract: booking.status_contract,
      has_contract_pdf: booking.has_contract_pdf,
      contract_info_unlocked: booking.contract_info_unlocked,
    })
  }
  const openQuestionnaireSection = () => {
    logQuestionnaireGate('portal-tab-click')
    if (contractGate.canAccessQuestionnaire) setActiveSection(activeSection === 'vragenlijst' ? null : 'vragenlijst')
    else openLockedSection()
  }
  const openLockedSection = () => {
    setActiveSection('contract')
    setShowFirstContractPopup(true)
  }

  const openBase64PDF = (base64: string) => {
    const byteStr = atob(base64)
    const bytes = new Uint8Array(byteStr.length).map((_, i) => byteStr.charCodeAt(i))
    const blob = new Blob([bytes], { type: 'application/pdf' })
    window.open(URL.createObjectURL(blob), '_blank')
  }

  const openPDF = async (type: 'contract' | 'factuur') => {
    setPdfLoading(type)
    try {
      const direct = type === 'contract' ? booking.contract_pdf : booking.billit_factuur_pdf
      if (direct) openBase64PDF(direct)
      else {
        const pdf = await getBookingPDF(String(booking.id), type)
        if (pdf) openBase64PDF(pdf)
        else alert('Document nog niet beschikbaar.')
      }
    } finally {
      setPdfLoading(null)
    }
  }


  return (
    <div className="min-h-screen bg-[#F8F7F2]">
      <header className="bg-gradient-to-r from-[#064C3D] via-[#126C59] to-[#064C3D] px-4 sm:px-6 pb-8 pt-6 text-white">
        <div className="max-w-3xl mx-auto">
          <p className="text-xs uppercase tracking-wider text-[#E9D7AC] font-semibold">DJ Kwinten · Eventpagina</p>
          <h1 className="text-2xl sm:text-3xl font-bold mt-2">{title}</h1>
          <p className="text-sm text-white/75 mt-1 flex items-center gap-2">
            <Calendar size={14} /> {booking.feest_datum || 'Datum nog aan te vullen'} · {booking.type_feest}
          </p>
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-4 sm:px-6 py-6 -mt-4 space-y-5 pb-12">
        <div className="bg-white rounded-2xl shadow-sm p-5">
          <h2 className="font-bold text-gray-900 flex items-center gap-2"><CheckCircle2 size={18} className="text-green-600" /> Welkom</h2>
          <p className="text-sm text-gray-500 mt-2">Hier verzamelen we alle info voor jullie feest. Gebruik de knoppen hieronder om snel naar het juiste onderdeel te gaan.</p>
        </div>

        {slug && <CustomerAppInstall key={slug} slug={slug} canInvite={customerTabsUnlocked && !showFirstContractPopup} />}

        <div className="grid grid-cols-2 gap-3">
          <button onClick={() => setActiveSection(activeSection === 'contract' ? null : 'contract')} className="text-left bg-white rounded-2xl p-4 shadow-sm border border-transparent hover:border-[#064C3D] transition-colors">
            <FileText size={20} className="text-[#064C3D] mb-2" />
            <p className="font-bold text-gray-900 text-sm">Contract Info</p>
            <p className="text-xs text-gray-400 mt-0.5">Korte basisinfo</p>
          </button>
          {customerTabsUnlocked ? (
            <button onClick={openQuestionnaireSection} className="text-left bg-white rounded-2xl p-4 shadow-sm border border-transparent hover:border-[#064C3D] transition-colors">
              <ClipboardList size={20} className="text-[#064C3D] mb-2" />
              <p className="font-bold text-gray-900 text-sm">Vragenlijst</p>
              <p className="text-xs text-gray-400 mt-0.5 leading-relaxed">Kan vanaf nu ingevuld en later aangepast worden. Een maand voor het feest maken we intern een opvolgtaak aan.</p>
            </button>
          ) : (
            <div className="bg-gray-100 rounded-2xl p-4 shadow-sm opacity-70">
              <ClipboardList size={20} className="text-gray-400 mb-2" />
              <p className="font-bold text-gray-500 text-sm">Vragenlijst</p>
              <p className="text-xs text-gray-400 mt-0.5">Eerst Contract Info invullen</p>
            </div>
          )}
          {customerTabsUnlocked ? (
            <button onClick={() => setActiveSection(activeSection === 'bestanden' ? null : 'bestanden')} className="text-left bg-white rounded-2xl p-4 shadow-sm border border-transparent hover:border-[#064C3D] transition-colors">
              <FolderOpen size={20} className="text-[#064C3D] mb-2" />
              <p className="font-bold text-gray-900 text-sm">Bestanden</p>
              <p className="text-xs text-gray-400 mt-0.5">Contract, factuur & bijlagen</p>
            </button>
          ) : (
            <button type="button" onClick={openLockedSection} className="text-left bg-gray-100 rounded-2xl p-4 shadow-sm opacity-70">
              <Lock size={20} className="text-gray-400 mb-2" />
              <p className="font-bold text-gray-500 text-sm">Bestanden</p>
              <p className="text-xs text-gray-400 mt-0.5">Eerst Contract Info invullen</p>
            </button>
          )}
          {customerTabsUnlocked ? (
            <button onClick={() => setActiveSection(activeSection === 'communicatie' ? null : 'communicatie')} className="text-left bg-white rounded-2xl p-4 shadow-sm border border-transparent hover:border-[#064C3D] transition-colors">
              <MessageSquare size={20} className="text-[#064C3D] mb-2" />
              <p className="font-bold text-gray-900 text-sm">Communicatie</p>
              <p className="text-xs text-gray-400 mt-0.5">Later beschikbaar</p>
            </button>
          ) : (
            <button type="button" onClick={openLockedSection} className="text-left bg-gray-100 rounded-2xl p-4 shadow-sm opacity-70">
              <Lock size={20} className="text-gray-400 mb-2" />
              <p className="font-bold text-gray-500 text-sm">Communicatie</p>
              <p className="text-xs text-gray-400 mt-0.5">Eerst Contract Info invullen</p>
            </button>
          )}
          {tips.length > 0 && <button onClick={() => setActiveSection(activeSection === 'feesttips' ? null : 'feesttips')} className="text-left bg-white rounded-2xl p-4 shadow-sm border border-[#E9D7AC] hover:border-[#C5A059] transition-colors"><span className="text-[#92703A] text-xl">✦</span><p className="font-bold text-[#064C3D] text-sm">Feesttips</p><p className="text-xs text-gray-500 mt-1">Haal alles uit jullie feest</p></button>}
        </div>
        {activeSection === 'feesttips' && tips.length > 0 && <TipsSlideshow tips={tips} wedding={booking.type_feest==='Trouw'}/>}

        {activeSection === 'contract' && (
        <section id="contract-info">
          <div className="flex items-center gap-2 mb-2 px-1">
            <FileText size={16} className="text-[#064C3D]" />
            <h2 className="text-sm font-bold text-gray-500 uppercase tracking-wider">Contract Info</h2>
          </div>
          {contractInfoSubmitted && contractInfoComplete && !contractLocked && !booking.contract_info_unlocked ? (
            <div className="bg-white rounded-2xl shadow-sm p-5 border border-green-100 space-y-3">
              <div className="flex items-start gap-3">
                <CheckCircle2 size={20} className="text-green-600 mt-0.5" />
                <div className="flex-1">
                  <p className="font-bold text-gray-900">Contract Info is volledig ingevuld.</p>
                  <p className="text-sm text-gray-500 mt-1">De uitgebreide vragenlijst is nu beschikbaar via de knop hieronder.</p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <button onClick={() => setShowFirstContractPopup(true)} className="inline-flex items-center gap-2 bg-gray-100 hover:bg-gray-200 text-gray-700 px-4 py-2.5 rounded-xl text-sm font-semibold transition-colors">
                  <FileText size={15} /> Bekijk contractinfo
                </button>
                <button onClick={openQuestionnaireSection} className="inline-flex items-center gap-2 bg-[#064C3D] hover:bg-[#043B30] text-white px-4 py-2.5 rounded-xl text-sm font-semibold transition-colors">
                  <ClipboardList size={15} /> Naar vragenlijst
                </button>
              </div>
            </div>
          ) : contractInfo ? <ContractInfoForm bookingId={booking.id} initial={contractInfo} readOnly={contractLocked} onChange={setContractInfo} requireCompleteBeforeSave notifyOnComplete onSaved={handleContractSaved} saveLabel="Opslaan" enableAutosave={false} /> : <div className="text-gray-400">Contract info laden...</div>}
          {!contractGate.canAccessQuestionnaire && (
            <div className="mt-3 bg-amber-50 border border-amber-200 text-amber-700 rounded-xl p-3 text-sm">
              Vul eerst alle verplichte Contract Info velden in. Daarna wordt de vragenlijst beschikbaar.
            </div>
          )}
        </section>
        )}

        {activeSection === 'vragenlijst' && customerTabsUnlocked && (
        <section className="bg-white rounded-2xl shadow-sm p-5 space-y-3">
          <h2 className="font-bold text-gray-900 flex items-center gap-2"><ClipboardList size={18} className="text-[#064C3D]" /> Uitgebreide vragenlijst</h2>
          <p className="text-sm text-gray-500 leading-relaxed">
            De info uit Contract Info wordt automatisch overgenomen in de vragenlijst. Deze lijst kan vanaf nu ingevuld worden en blijft daarna aanpasbaar.
            Een maand voor het feest maken we intern een opvolgtaak aan om de vragenlijst nog eens te controleren en eventueel aan te passen.
            Nadien overlopen we de vragenlijst samen, zodat alle praktische details en muziekwensen duidelijk zijn.
          </p>
          {customerTabsUnlocked ? (
            <a href={questionnairePath} className="inline-flex items-center gap-2 bg-[#064C3D] hover:bg-[#043B30] text-white px-4 py-2.5 rounded-xl text-sm font-semibold transition-colors">
              <ExternalLink size={15} /> Open vragenlijst
            </a>
          ) : (
            <button disabled className="inline-flex items-center gap-2 bg-gray-200 text-gray-400 px-4 py-2.5 rounded-xl text-sm font-semibold cursor-not-allowed">
              <ExternalLink size={15} /> Eerst Contract Info invullen
            </button>
          )}
        </section>
        )}

        {activeSection === 'bestanden' && customerTabsUnlocked && (
        <section id="bestanden" className="bg-white rounded-2xl shadow-sm p-5">
          <h2 className="font-bold text-gray-900 flex items-center gap-2"><FolderOpen size={18} className="text-[#064C3D]" /> Bestanden</h2>
          <p className="text-sm text-gray-400 mt-2">Hier staan documenten zoals overeenkomst, voorschotfactuur en extra bestanden van DJ Kwinten.</p>
          <div className="space-y-2 mt-4">
            {hasContract ? (
              <button onClick={() => openPDF('contract')} disabled={pdfLoading === 'contract'} className="w-full flex items-center gap-3 p-3 rounded-xl border border-blue-200 bg-blue-50 hover:bg-blue-100 transition-colors text-left disabled:opacity-60">
                <FileText size={18} className="text-blue-600" />
                <div className="flex-1"><p className="text-sm font-semibold text-blue-700">Overeenkomst</p><p className="text-xs text-blue-500">{pdfLoading === 'contract' ? 'Laden...' : 'Openen/downloaden'}</p></div>
                <Download size={15} className="text-blue-500" />
              </button>
            ) : <div className="text-sm text-gray-400 bg-gray-50 rounded-xl p-3">Overeenkomst nog niet beschikbaar.</div>}
            {hasFactuur ? (
              <button onClick={() => openPDF('factuur')} disabled={pdfLoading === 'factuur'} className="w-full flex items-center gap-3 p-3 rounded-xl border border-green-200 bg-green-50 hover:bg-green-100 transition-colors text-left disabled:opacity-60">
                <FileText size={18} className="text-green-600" />
                <div className="flex-1"><p className="text-sm font-semibold text-green-700">Voorschotfactuur</p><p className="text-xs text-green-500">{pdfLoading === 'factuur' ? 'Laden...' : 'Openen/downloaden'}</p></div>
                <Download size={15} className="text-green-500" />
              </button>
            ) : <div className="text-sm text-gray-400 bg-gray-50 rounded-xl p-3">Voorschotfactuur nog niet beschikbaar.</div>}
            {questionnaireFiles.length > 0 && (
              <div className="pt-2 space-y-2">
                <p className="text-xs font-bold text-gray-400 uppercase tracking-wider">Uploads uit vragenlijst</p>
                {questionnaireFiles.map(file => (
                  <button key={`${file.key}-${file.category}`} type="button" onClick={() => openRemoteFile(`/api/uploads/${file.key}`, file.naam)} className="w-full flex items-center gap-3 p-3 rounded-xl border border-indigo-100 bg-indigo-50 hover:bg-indigo-100 transition-colors text-left">
                    <FileText size={18} className="text-indigo-600" />
                    <div className="flex-1 min-w-0"><p className="text-sm font-semibold text-gray-800 truncate"><span className="text-indigo-700">{categoryLabel(file.category)} · </span>{file.naam}</p><p className="text-xs text-indigo-500">Openen/downloaden</p></div>
                    <Download size={15} className="text-indigo-500" />
                  </button>
                ))}
              </div>
            )}
            {manualFiles.length > 0 && (
              <div className="pt-2 space-y-2">
                <p className="text-xs font-bold text-gray-400 uppercase tracking-wider">Extra bestanden</p>
                {manualFiles.map(file => (
                  <button key={file.id} type="button" onClick={() => openRemoteFile(bookingFileDownloadUrl(file.id), file.name)} className="w-full flex items-center gap-3 p-3 rounded-xl border border-gray-200 bg-gray-50 hover:bg-gray-100 transition-colors text-left">
                    <FileText size={18} className="text-gray-600" />
                    <div className="flex-1 min-w-0"><p className="text-sm font-semibold text-gray-800 truncate">{file.name}</p><p className="text-xs text-gray-400">Downloaden</p></div>
                    <Download size={15} className="text-gray-500" />
                  </button>
                ))}
              </div>
            )}
          </div>
        </section>
        )}

        {activeSection === 'communicatie' && customerTabsUnlocked && (
        <section id="communicatie" className="bg-white rounded-2xl shadow-sm p-5">
          <h2 className="font-bold text-gray-900 flex items-center gap-2"><MessageSquare size={18} className="text-[#064C3D]" /> Communicatie</h2>
          <p className="text-sm text-gray-400 mt-2">Binnenkort verschijnt hier een eenvoudige communicatie-timeline.</p>
        </section>
        )}

        {!activeSection && (
          <div className="text-center text-xs text-gray-400 py-4">Kies hierboven een onderdeel om de inhoud te openen.</div>
        )}
      </main>

      {showFirstContractPopup && contractInfo && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-start justify-center p-4 overflow-y-auto">
          <div className="w-full max-w-2xl my-6">
            <div className="bg-white rounded-2xl shadow-2xl overflow-hidden">
              <div className="flex items-start justify-between gap-3 p-4 border-b border-gray-100">
                <div>
                  <h2 className="font-bold text-gray-900">Eerst even Contract Info controleren</h2>
                  <p className="text-xs text-gray-400 mt-0.5">Vul eerst alle verplichte velden in en klik expliciet op Opslaan.</p>
                </div>
                <button type="button" onClick={() => setShowFirstContractPopup(false)} className="p-2 rounded-xl text-gray-400 hover:text-gray-700 hover:bg-gray-100" aria-label="Sluiten">
                  <X size={18} />
                </button>
              </div>
              <div className="p-4">
                <ContractInfoForm
                  bookingId={booking.id}
                  initial={contractInfo}
                  readOnly={contractLocked}
                  onChange={setContractInfo}
                  requireCompleteBeforeSave
                  notifyOnComplete
                  onSaved={handleContractSaved}
                  saveLabel="Opslaan"
                  enableAutosave={false}
                />
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
