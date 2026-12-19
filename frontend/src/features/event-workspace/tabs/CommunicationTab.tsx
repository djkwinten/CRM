import { useEffect, useRef, useState } from 'react'
import { Mail, MessageSquare } from 'lucide-react'
import { ContactSettings, whatsappUrl, groupUrl } from '../components/ExtraContacts'
import { adminRequest } from '../../admin/AdminSession'
import { Booking } from '../../../types/booking'

type Message = { id: string; threadId: string; sent: boolean; from: string; to: string; subject: string; date: number; body: string; canReply: boolean }
type Page = { messages: Message[]; nextPage: string | null; contact: string; contacts?: string[] }

type Session = { trusted: boolean; unlocked: boolean }
class CommunicationError extends Error {
  constructor(message: string, public readonly status: number) { super(message) }
}
const field = 'w-full rounded-xl border border-gray-200 px-3 py-2 text-sm text-gray-900'
const primary = 'rounded-xl bg-[#064C3D] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50'
const secondary = 'rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm font-semibold text-gray-700 disabled:opacity-50'


async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch('/api/communication/' + path, {
    ...init, cache: 'no-store', credentials: 'same-origin',
    headers: { 'X-CRM-Communication': '1', ...(init?.body ? { 'Content-Type': 'application/json' } : {}) },
  })
  const data = await res.json().catch(() => ({})) as T & { error?: string }
  if (!res.ok) {
    throw new CommunicationError(data.error || 'Communicatie niet beschikbaar.', res.status)
  }
  return data
}

export function CommunicationTab({ booking }: { booking: Booking }) {
  return <CommunicationContent key={booking.id} booking={booking} />
}

function CommunicationContent({ booking }: { booking: Booking }) {
  const [password, setPassword] = useState('')
  const [pin, setPin] = useState('')
  const [confirmPin, setConfirmPin] = useState('')
  const [trusted, setTrusted] = useState(false)
  const [checking, setChecking] = useState(true)
  const [authBusy, setAuthBusy] = useState(false)
  const [unlocked, setUnlocked] = useState(false)
  const [messages, setMessages] = useState<Message[]>([])
  const [contact, setContact] = useState('')
  const [contacts, setContacts] = useState<string[]>([])
  const [recipients, setRecipients] = useState<string[]>([])
  const [settings, setSettings] = useState<ContactSettings|null>(null)
  const [nextPage, setNextPage] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [expanded, setExpanded] = useState<string | null>(null)
  const [composer, setComposer] = useState(false)
  const [reply, setReply] = useState<Message | null>(null)
  const [subject, setSubject] = useState('')
  const [body, setBody] = useState('')
  const controller = useRef<AbortController | null>(null)
  const sessionChannel = useRef<BroadcastChannel | null>(null)
  const whatsapp = whatsappUrl(booking.telefoon || '')
  const whatsapp2 = settings && whatsappUrl(settings.second_phone)
  const group = settings && groupUrl(settings.whatsapp_group)
  useEffect(() => {
    if (!unlocked) { setSettings(null); return }
    let active = true
    adminRequest<{contacts:ContactSettings}>('/api/contacts/' + booking.id).then(r => {if(active)setSettings(r.contacts)}).catch(()=>{})
    return () => {active=false}
  }, [booking.id, unlocked])

  async function load(page?: string) {
    controller.current?.abort()
    const active = new AbortController()
    controller.current = active
    setBusy(true); setError('')
    try {
      const result = await request<Page>(booking.id + '/messages' + (page ? '?page=' + encodeURIComponent(page) : ''), { signal: active.signal })
      if (active.signal.aborted) return
      setUnlocked(true); setContact(result.contact); setContacts(result.contacts || [result.contact]); setNextPage(result.nextPage)
      setMessages(previous => {
        if (!page) return result.messages
        return [...new Map([...previous, ...result.messages].map(mail => [mail.id, mail])).values()].sort((a, b) => b.date - a.date)
      })
    } catch (e) {
      if (!active.signal.aborted) {
        setError(e instanceof Error ? e.message : 'Ophalen mislukt.')
        if (e instanceof CommunicationError && e.status === 401) { clearMail(); await checkSession(false) }
      }
    } finally { if (!active.signal.aborted) setBusy(false) }
  }
  function clearMail() {
    setUnlocked(false); setMessages([]); setContact(''); setContacts([]); setRecipients([]); setSettings(null); setNextPage(null); setExpanded(null)
    setComposer(false); setBody(''); setSubject(''); setReply(null); setNotice('')
  }

  async function checkSession(loadMessages = true) {
    try {
      const session = await request<Session>('session/status')
      setTrusted(session.trusted)
      if (session.unlocked && loadMessages) { setUnlocked(true); await load() }
      if (!session.unlocked) clearMail()
    } catch (e) {
      clearMail()
      setError(e instanceof Error ? e.message : 'Aanmeldstatus ophalen mislukt.')
    } finally { setChecking(false) }
  }
  useEffect(() => {
    void checkSession()
    const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('crm-communication-session') : null
    sessionChannel.current = channel
    if (channel) channel.onmessage = event => {
      if (event.data === 'locked' || event.data === 'forgotten') {
        controller.current?.abort()
        setBusy(false); clearMail()
        if (event.data === 'forgotten') setTrusted(false)
      }
    }
    const checkOnFocus = () => { if (document.visibilityState === 'visible') void checkSession(false) }
    document.addEventListener('visibilitychange', checkOnFocus)
    return () => {
      controller.current?.abort()
      channel?.close()
      sessionChannel.current = null
      document.removeEventListener('visibilitychange', checkOnFocus)
    }
  }, [booking.id])

  async function openGmail() {
    if (authBusy || pin.length !== 4) return
    if (!trusted && pin !== confirmPin) { setError('De twee PIN-codes komen niet overeen.'); return }
    setAuthBusy(true); setError('')
    try {
      const session = await request<Session>(trusted ? 'session/unlock' : 'session/register', {
        method: 'POST', body: JSON.stringify(trusted ? { pin } : { password, pin }),
      })
      setPassword(''); setPin(''); setConfirmPin('')
      setTrusted(session.trusted); setUnlocked(session.unlocked)
      if (session.unlocked) await load()
    } catch (e) {
      const message = e instanceof Error ? e.message : 'Aanmelden mislukt.'
      setPin(''); setConfirmPin('')
      await checkSession(false)
      setError(message)
    } finally { setAuthBusy(false) }
  }

  function compose(message: Message | null) {
    setReply(message)
    const matching = message ? contacts.filter(email => Array.from((message.sent ? message.to : message.from).toLowerCase().matchAll(/[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9.-]+\.[a-z]{2,}/g), m=>m[0]).includes(email)) : []
    setRecipients(matching.length ? matching : settings?.auto_mail === 'both' ? contacts : settings?.auto_mail === 'secondary' && contacts[1] ? [contacts[1]] : [contacts[0] || contact].filter(Boolean))
    setSubject(message ? 'Re: ' + message.subject.replace(/^(Re:\s*)+/i, '') : '')
    setBody(''); setError(''); setNotice(''); setComposer(true)
  }

  async function send() {
    if (!unlocked || sending || !body.trim() || !subject.trim() || !recipients.length) return
    if (!window.confirm('E-mail versturen naar ' + recipients.join(', ') + '?')) return
    setSending(true); setError(''); setNotice('')
    try {
      await request(booking.id + '/send', { method: 'POST', body: JSON.stringify({ contact: recipients.join(', '), subject, body, replyId: reply?.id }) })
      setComposer(false); setBody(''); setReply(null); setNotice('E-mail verzonden via Gmail.')
      await load()
    } catch (e) {
      setError((e instanceof Error ? e.message : 'Verzending mislukt.') + ' Controleer zo nodig eerst je Gmail-map Verzonden.')
      if (e instanceof CommunicationError && e.status === 401) { clearMail(); await checkSession(false) }
    } finally { setSending(false) }
  }

  async function lock(forget = false) {
    if (authBusy) return
    setAuthBusy(true)
    controller.current?.abort(); setBusy(false); setError('')
    try {
      const session = await request<Session>(forget ? 'session/forget' : 'session/lock', { method: 'POST', body: '{}' })
      clearMail(); setTrusted(session.trusted); setPassword(''); setPin(''); setConfirmPin('')
      sessionChannel.current?.postMessage(forget ? 'forgotten' : 'locked')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Vergrendelen mislukt.')
    } finally { setAuthBusy(false) }
  }

  return (
    <div className="space-y-4">
      <section className="bg-white rounded-2xl shadow-[0_1px_3px_rgba(0,0,0,0.08),0_4px_16px_rgba(0,0,0,0.04)] p-5">
        <h2 className="font-bold text-gray-900 flex items-center gap-2"><MessageSquare size={18} className="text-[#064C3D]" /> Communicatie</h2>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          {whatsapp && <a className="rounded-xl bg-green-50 px-4 py-2 text-sm font-semibold text-green-700" href={whatsapp} target="_blank" rel="noopener noreferrer">WhatsApp · {booking.naam_partner1 || 'Hoofdcontact'}</a>}
          {whatsapp2 && <a className="rounded-xl bg-green-50 px-4 py-2 text-sm font-semibold text-green-700" href={whatsapp2} target="_blank" rel="noopener noreferrer">WhatsApp · {settings?.second_name || booking.naam_partner2 || 'Extra contact'}</a>}
          {group && <a className="rounded-xl bg-green-50 px-4 py-2 text-sm font-semibold text-green-700" href={group} target="_blank" rel="noopener noreferrer">WhatsApp-groep</a>}
          {settings && settings.preferred_channel !== 'email' && (settings.preferred_channel === 'group' ? group : settings.preferred_channel === 'whatsapp2' ? whatsapp2 : whatsapp) && <a className="rounded-xl bg-[#064C3D] text-white px-4 py-2 text-sm font-semibold" href={(settings.preferred_channel === 'group' ? group : settings.preferred_channel === 'whatsapp2' ? whatsapp2 : whatsapp) || undefined} target="_blank" rel="noopener noreferrer">Open voorkeursgesprek</a>}
          {unlocked && <><button className={primary} onClick={() => compose(null)} disabled={busy || sending}>Nieuwe e-mail</button><button className={secondary} onClick={() => void load()} disabled={busy || sending}>Vernieuwen</button><button className={secondary} onClick={() => void lock()} disabled={sending || authBusy}>Vergrendelen</button><button className={secondary} onClick={() => void lock(true)} disabled={sending || authBusy}>Apparaat vergeten</button></>}
        </div>
        {(whatsapp || whatsapp2 || group) && <p className="mt-2 text-xs text-gray-500">WhatsApp opent het gesprek; berichten worden hier nog niet ingelezen.</p>}
        <h3 className="mt-5 flex items-center gap-2 font-semibold text-gray-900"><Mail size={17} className="text-[#064C3D]" /> Gmail</h3>
        {checking && <p className="mt-3 text-sm text-gray-500">Aanmelding controleren…</p>}
        {!checking && !unlocked && <form className="mt-3 space-y-3" onSubmit={e => { e.preventDefault(); void openGmail() }}>
          <p className="text-sm text-gray-500">{trusted ? 'Ontgrendel Gmail met je viercijferige PIN.' : 'Meld dit apparaat eenmalig aan met je lange wachtwoord en kies een PIN van vier cijfers. Dit apparaat blijft 30 dagen vertrouwd.'}</p>
          {!trusted && <label className="block text-xs font-semibold text-gray-700">Communicatie-wachtwoord<input className={field + ' mt-1'} type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} required /></label>}
          <label className="block text-xs font-semibold text-gray-700">{trusted ? 'PIN-code' : 'Kies een PIN-code'}<input className={field + ' mt-1 max-w-36 text-center tracking-[0.3em]'} type="password" inputMode="numeric" pattern="[0-9]{4}" maxLength={4} autoComplete="off" value={pin} onChange={e => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))} required /></label>
          {!trusted && <label className="block text-xs font-semibold text-gray-700">Bevestig PIN-code<input className={field + ' mt-1 max-w-36 text-center tracking-[0.3em]'} type="password" inputMode="numeric" pattern="[0-9]{4}" maxLength={4} autoComplete="off" value={confirmPin} onChange={e => setConfirmPin(e.target.value.replace(/\D/g, '').slice(0, 4))} required /></label>}
          <div className="flex flex-wrap gap-2">
            <button type="submit" className={primary} disabled={authBusy || pin.length !== 4 || (!trusted && (!password || confirmPin.length !== 4))}>{authBusy ? 'Verbinden…' : 'Gmail openen'}</button>
            {trusted && <button type="button" className={secondary} disabled={authBusy} onClick={() => void lock(true)}>PIN vergeten?</button>}
          </div>
        </form>}
        {error && <p role="alert" className="mt-3 rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
        {notice && <p role="status" className="mt-3 rounded-xl bg-green-50 p-3 text-sm text-green-700">{notice}</p>}
        {unlocked && <>
          <p className="mt-2 text-xs text-gray-500">Ontvangen en verzonden via Gmail · {contacts.join(', ')}</p>
          {composer && <form onSubmit={e => { e.preventDefault(); void send() }} className="mt-4 space-y-3 rounded-2xl border border-blue-100 bg-blue-50/40 p-4">
            <h4 className="font-semibold text-gray-900">{reply ? 'E-mail beantwoorden' : 'Nieuwe e-mail'}</h4>
            <fieldset className="space-y-1"><legend className="text-xs font-semibold text-gray-600">Aan</legend>{contacts.map(email=><label key={email} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={recipients.includes(email)} onChange={e=>setRecipients(list=>e.target.checked?[...new Set([...list,email])]:list.filter(v=>v!==email))}/>{email}</label>)}</fieldset>
            <label className="block text-xs font-semibold text-gray-700">Onderwerp<input className={field + ' mt-1'} required maxLength={250} value={subject} onChange={e => setSubject(e.target.value)} readOnly={!!reply} /></label>
            <label className="block text-xs font-semibold text-gray-700">Bericht<textarea className={field + ' mt-1 min-h-40'} required maxLength={30000} value={body} onChange={e => setBody(e.target.value)} /></label>
            <div className="flex flex-wrap gap-2"><button className={primary} disabled={sending || !body.trim() || !subject.trim() || !recipients.length}>{sending ? 'Versturen…' : 'Versturen'}</button><button type="button" className={secondary} disabled={sending} onClick={() => setComposer(false)}>Annuleren</button></div>
          </form>}
          {busy && <p role="status" className="mt-4 text-sm text-gray-500">E-mails ophalen…</p>}
          {!busy && !messages.length && <p className="mt-4 text-sm text-gray-500">Geen Gmail-berichten gevonden voor dit e-mailadres.</p>}
          <div className="mt-4 space-y-2">
            {messages.map(mail => <article key={mail.id} className="rounded-xl border border-gray-200 overflow-hidden">
              <button type="button" aria-expanded={expanded === mail.id} className="w-full p-3 text-left" onClick={() => setExpanded(expanded === mail.id ? null : mail.id)}>
                <div className="flex flex-wrap justify-between gap-1 text-xs"><span className={mail.sent ? 'text-green-700' : 'text-blue-700'}>{mail.sent ? 'E-mail verzonden' : 'E-mail ontvangen'}</span><span className="text-gray-500">{mail.date ? new Date(mail.date).toLocaleString('nl-BE') : ''}</span></div>
                <div className="mt-1 break-words font-semibold text-sm text-gray-900">{mail.subject}</div>
                <div className="mt-1 truncate text-xs text-gray-500">{mail.sent ? mail.to : mail.from}</div>
              </button>
              {expanded === mail.id && <div className="border-t border-gray-100 p-3">
                <p className="whitespace-pre-wrap break-words text-sm text-gray-700">{mail.body || 'Geen tekstinhoud beschikbaar.'}</p>
                {mail.canReply && <button className={secondary + ' mt-3'} onClick={() => compose(mail)} disabled={sending}>Beantwoorden</button>}
              </div>}
            </article>)}
          </div>
          {nextPage && <button className={secondary + ' mt-3'} disabled={busy || sending} onClick={() => void load(nextPage)}>Oudere e-mails laden</button>}
        </>}
      </section>
      {booking.source_original_message && <section className="bg-white rounded-2xl shadow-sm p-5">
        <h3 className="font-semibold text-gray-900">Origineel bericht via website</h3>
        <dl className="mt-2 grid gap-1 text-xs text-gray-600">
          <div><dt className="inline font-semibold">Van: </dt><dd className="inline">{booking.source_sender || '—'}</dd></div>
          <div><dt className="inline font-semibold">Onderwerp: </dt><dd className="inline">{booking.source_subject || '—'}</dd></div>
          <div><dt className="inline font-semibold">Ontvangen: </dt><dd className="inline">{booking.source_received_at ? new Date(booking.source_received_at).toLocaleString('nl-BE') : '—'}</dd></div>
        </dl>
        <div className="mt-3 whitespace-pre-wrap break-words rounded-xl border border-gray-200 bg-white p-3 text-sm leading-relaxed text-gray-700">{booking.source_original_message}</div>
      </section>}
    </div>
  )
}
