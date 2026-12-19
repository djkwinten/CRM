import { useEffect, useState } from 'react'
import { Booking } from '../../../types/booking'
import { getContractInfo } from '../../../lib/api'
import { BookingContractInfo } from '../types'
import { ExtraContacts } from '../components/ExtraContacts'
import { ContractInfoForm } from '../components/ContractInfoForm'
import { getWeddingFormula, parseExtraPrices, WEDDING_FORMULA_EXTRA_KEY } from '../../../config/weddingFormulas'

export function ContractInfoTab({ booking, editing = false, onDirty, onSaved, onSavingChange }: { booking: Booking; editing?: boolean; onDirty?: () => void; onSaved?: () => void; onSavingChange?: (saving: boolean) => void }) {
  const [info, setInfo] = useState<BookingContractInfo | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let current = true
    setLoading(true)
    getContractInfo(booking.id).then(result => { if (current) { setInfo(result && (editing || !((booking.status_contract || booking.has_contract_pdf || booking.contract_pdf) && !booking.contract_info_unlocked)) ? {
        ...result,
        naam: booking.naam_organisator || result.naam,
        email: booking.email ?? '',
        gsm: booking.telefoon ?? '',
        klant_adres: booking.adres_organisator ?? '',
        event_type: booking.type_feest || result.event_type,
        event_datum: booking.feest_datum || result.event_datum,
      } : result); setLoading(false) } })
    return () => { current = false }
  }, [booking, editing])

  if (loading) return <div className="text-center py-12 text-gray-400 animate-pulse">Contract info laden...</div>
  if (!info) return <p className="p-4 text-sm text-gray-500">Contract Info niet beschikbaar.</p>
  const locked = !!((booking.status_contract || booking.has_contract_pdf || booking.contract_pdf) && !booking.contract_info_unlocked)
  if (editing) return <ContractInfoForm bookingId={booking.id} initial={info} readOnly={locked} enableAutosave={false} preserveManualBasisPrice onChange={onDirty} onSaved={onSaved} onSavingChange={onSavingChange} />

  const prices = parseExtraPrices(info.extra_prijzen)
  const formula = info.event_type === 'Trouw' ? getWeddingFormula(prices[WEDDING_FORMULA_EXTRA_KEY])?.label : (prices._aanwezig_vanaf_receptie === '1' ? 'Vanaf de receptie' : 'Vanaf het avondfeest')
  const groups: { title: string; fields: [string, React.ReactNode][] }[] = [
    { title: 'Contactgegevens', fields: [
      [booking.type_feest === 'Trouw' ? 'Partner 1 / hoofdcontact' : 'Hoofdcontact', booking.naam_partner1 || info.naam],
      ...(booking.type_feest === 'Trouw' && (booking.naam_partner1 || booking.naam_partner2) ? [['Partners', [booking.naam_partner1, booking.naam_partner2].filter(Boolean).join(' & ')] as [string, React.ReactNode]] : []),
      ['E-mail hoofdcontact', booking.email ? <a href={'mailto:' + booking.email} className="text-[#064C3D] hover:underline">{booking.email}</a> : '—'],
      ['Gsm hoofdcontact', booking.telefoon ? <a href={'tel:' + booking.telefoon} className="text-[#064C3D] hover:underline">{booking.telefoon}</a> : '—'],
      ['Adres', info.klant_adres],
      ...(booking.bedrijfsnaam ? [['Bedrijf', booking.bedrijfsnaam] as [string, React.ReactNode]] : []),
      ...(booking.backup_contact_naam ? [['Back-up contact', booking.backup_contact_naam] as [string, React.ReactNode]] : []),
      ...(booking.backup_contact_telefoon ? [['Back-up telefoon', <a href={'tel:' + booking.backup_contact_telefoon} className="text-[#064C3D] hover:underline">{booking.backup_contact_telefoon}</a>] as [string, React.ReactNode]] : []),
    ] },
    { title: 'Feest', fields: [['Feestsoort', info.event_type], ['Datum', info.event_datum], ['Locatie', info.locatie_naam], ['Locatieadres', info.locatie_adres], ['Aantal gasten', info.aantal_gasten], ['Start dansfeest', info.uur_dansfeest], ['Formule / aanwezigheid', formula]] },
    { title: 'Voorzieningen door DJ Kwinten', fields: [['Geluid', info.geluid_voorzien == null ? '—' : info.geluid_voorzien ? 'Ja' : 'Nee'], ['Licht', info.licht_voorzien == null ? '—' : info.licht_voorzien ? 'Ja' : 'Nee'], ['DJ-booth', info.dj_booth_nodig == null ? '—' : info.dj_booth_nodig ? 'Ja' : 'Nee']] },
  ]
  return <section className="bg-white border border-gray-200/80 rounded-2xl p-4 sm:p-5 space-y-5">
    <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-bold text-gray-900">Contract Info</h2>{locked && <span className="text-xs text-gray-500">Vergrendeld</span>}</div>
    {groups.map(group => <section key={group.title} className="border-t border-gray-100 pt-4">
      <h3 className="text-sm font-semibold text-gray-900 mb-3">{group.title}</h3>
      <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3">{group.fields.map(([label, value]) => <div key={label} className="min-w-0"><dt className="text-xs text-gray-500">{label}</dt><dd className="text-sm text-gray-900 mt-1 break-words">{value ?? '—'}</dd></div>)}</dl>
      {group.title === 'Contactgegevens' && <div className="mt-4"><ExtraContacts booking={booking}/></div>}
    </section>)}
  </section>
}
