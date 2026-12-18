import { useEffect, useRef, useState } from 'react'
import { Mail, MessageSquare } from 'lucide-react'
import { Booking } from '../../../types/booking'

type Message = { id: string; threadId: string; sent: boolean; from: string; to: string; subject: string; date: number; body: string; canReply: boolean }
type Page = { messages: Message[]; nextPage: string | null; contact: string }

// Kept only in memory while this CRM tab is open; never written to browser storage.
let unlockedPassword = ''
const field = 'w-full rounded-xl border border-gray-200 px-3 py-2 text-sm text-gray-900'
const primary = 'rounded-xl bg-[#007AFF] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50'
const secondary = 'rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm font-semibold text-gray-700 disabled:opacity-50'

function whatsappUrl(value: string) {
  let phone = value.trim().replace(/[\s().-]/g, '')
  if (phone.startsWith('00')) phone = '+' + phone.slice(2)
  if (phone.startsWith('0')) phone = '+32' + phone.slice(1)
  return /^\+[1-9]\d{7,14}$/.test(phone) ? 'https://wa.me/' + phone.slice(1) : null
}

async function request<T>(path: string, password: string, init?: RequestInit): Promise<T> {
  const res = await fetch('/api/communication/' + path, {
    ...init, cache: 'no-store',
    headers: { Authorization: 'Bearer ' + password, ...(init?.body ? { 'Content-Type': 'application/json' } : {}) },
  })
  const data = await res.json().catch(() => ({})) as T & { error?: string }
  if (!res.ok) {
    if (res.status === 401) unlockedPassword = ''
    throw new Error(data.error || 'Communicatie niet beschikbaar.')
  }
  return data
}

export function CommunicationTab({ booking }: { booking: Booking }) {
  return <CommunicationContent key={booking.id} booking={booking} />
}

function CommunicationContent({ booking }: { booking: Booking }) {
  const [password, setPassword] = useState('')
  const [unlocked, setUnlocked] = useState(false)
  const [messages, setMessages] = useState<Message[]>([])
  const [contact, setContact] = useState('')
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
  const whatsapp = whatsappUrl(booking.telefoon || '')

  async function load(secret: string, page?: string) {
    controller.current?.abort()
    const active = new AbortController()
    controller.current = active
    setBusy(true); setError('')
    try {
      const result = await request<Page>(booking.id + '/messages' + (page ? '?page=' + encodeURIComponent(page) : ''), secret, { signal: active.signal })
      if (active.signal.aborted) return
      unlockedPassword = secret
      setPassword(''); setUnlocked(true); setContact(result.contact); setNextPage(result.nextPage)
      setMessages(previous => {
        if (!page) return result.messages
        return [...new Map([...previous, ...result.messages].map(mail => [mail.id, mail])).values()].sort((a, b) => b.date - a.date)
      })
    } catch (e) {
      if (!active.signal.aborted) {
        setError(e instanceof Error ? e.message : 'Ophalen mislukt.')
        if (!unlockedPassword) { setUnlocked(false); setMessages([]); setContact('') }
      }
    } finally { if (!active.signal.aborted) setBusy(false) }
  }
  useEffect(() => {
    if (unlockedPassword) void load(unlockedPassword)
    return () => controller.current?.abort()
  }, [booking.id])

  function compose(message: Message | null) {
    setReply(message)
    setSubject(message ? 'Re: ' + message.subject.replace(/^(Re:\s*)+/i, '') : '')
    setBody(''); setError(''); setNotice(''); setComposer(true)
  }

  async function send() {
    if (!unlockedPassword || sending || !body.trim() || !subject.trim()) return
    if (!window.confirm('E-mail versturen naar ' + contact + '?')) return
    setSending(true); setError(''); setNotice('')
    try {
      await request(booking.id + '/send', unlockedPassword, { method: 'POST', body: JSON.stringify({ contact, subject, body, replyId: reply?.id }) })
      setComposer(false); setBody(''); setReply(null); setNotice('E-mail verzonden via Gmail.')
      await load(unlockedPassword)
    } catch (e) {
      setError((e instanceof Error ? e.message : 'Verzending mislukt.') + ' Controleer zo nodig eerst je Gmail-map Verzonden.')
      if (!unlockedPassword) { setUnlocked(false); setMessages([]); setContact(''); setComposer(false); setBody(''); setReply(null) }
    } finally { setSending(false) }
  }

  function lock() {
    controller.current?.abort(); unlockedPassword = ''
    setPassword(''); setUnlocked(false); setMessages([]); setContact(''); setNextPage(null); setBusy(false)
    setComposer(false); setBody(''); setSubject(''); setReply(null); setError(''); setNotice('')
  }

  return (
    <div className="space-y-4">
      <section className="bg-white rounded-2xl shadow-[0_1px_3px_rgba(0,0,0,0.08),0_4px_16px_rgba(0,0,0,0.04)] p-5">
        <h2 className="font-bold text-gray-900 flex items-center gap-2"><MessageSquare size={18} className="text-[#007AFF]" /> Communicatie</h2>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          {whatsapp && <a className="rounded-xl bg-green-50 px-4 py-2 text-sm font-semibold text-green-700" href={whatsapp} target="_blank" rel="noopener noreferrer">Open WhatsApp</a>}
          {unlocked && <><button className={primary} onClick={() => compose(null)} disabled={busy || sending}>Nieuwe e-mail</button><button className={secondary} onClick={() => void load(unlockedPassword)} disabled={busy || sending}>Vernieuwen</button><button className={secondary} onClick={lock} disabled={sending}>Vergrendelen</button></>}
        </div>
        {whatsapp && <p className="mt-2 text-xs text-gray-500">WhatsApp opent het gesprek; berichten worden hier nog niet ingelezen.</p>}
        <h3 className="mt-5 flex items-center gap-2 font-semibold text-gray-900"><Mail size={17} className="text-[#007AFF]" /> Gmail</h3>
        {!unlocked && <form className="mt-3 space-y-3" onSubmit={e => { e.preventDefault(); void load(password) }}>
          <p className="text-sm text-gray-500">Log in met je persoonlijke communicatie-wachtwoord om klantmails te bekijken en te beantwoorden.</p>
          <label className="block text-xs font-semibold text-gray-700">Communicatie-wachtwoord<input className={field + ' mt-1'} type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} required /></label>
          <button type="submit" className={primary} disabled={busy || !password}>{busy ? 'Verbinden…' : 'Gmail openen'}</button>
        </form>}
        {error && <p role="alert" className="mt-3 rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
        {notice && <p role="status" className="mt-3 rounded-xl bg-green-50 p-3 text-sm text-green-700">{notice}</p>}
        {unlocked && <>
          <p className="mt-2 text-xs text-gray-500">Ontvangen en verzonden via Gmail · {contact}</p>
          {composer && <form onSubmit={e => { e.preventDefault(); void send() }} className="mt-4 space-y-3 rounded-2xl border border-blue-100 bg-blue-50/40 p-4">
            <h4 className="font-semibold text-gray-900">{reply ? 'E-mail beantwoorden' : 'Nieuwe e-mail'}</h4>
            <p className="text-xs text-gray-600">Aan: {contact}</p>
            <label className="block text-xs font-semibold text-gray-700">Onderwerp<input className={field + ' mt-1'} required maxLength={250} value={subject} onChange={e => setSubject(e.target.value)} readOnly={!!reply} /></label>
            <label className="block text-xs font-semibold text-gray-700">Bericht<textarea className={field + ' mt-1 min-h-40'} required maxLength={30000} value={body} onChange={e => setBody(e.target.value)} /></label>
            <div className="flex flex-wrap gap-2"><button className={primary} disabled={sending || !body.trim() || !subject.trim()}>{sending ? 'Versturen…' : 'Versturen'}</button><button type="button" className={secondary} disabled={sending} onClick={() => setComposer(false)}>Annuleren</button></div>
          </form>}
          {busy && <p role="status" className="mt-4 text-sm text-gray-500">E-mails ophalen…</p>}
          {!busy && !messages.length && <p className="mt-4 text-sm text-gray-500">Geen Gmail-berichten gevonden voor dit e-mailadres.</p>}
          <div className="mt-4 space-y-2">
            {messages.map(mail => <article key={mail.id} className="rounded-xl border border-gray-200 overflow-hidden">
              <button type="button" aria-expanded={expanded === mail.id} className="w-full p-3 text-left" onClick={() => setExpanded(expanded === mail.id ? null : mail.id)}>
                <div className="flex flex-wrap justify-between gap-1 text-xs"><span className={mail.sent ? 'text-green-700' : 'text-blue-700'}>{mail.sent ? 'Verzonden' : 'Ontvangen'}</span><span className="text-gray-500">{mail.date ? new Date(mail.date).toLocaleString('nl-BE') : ''}</span></div>
                <div className="mt-1 break-words font-semibold text-sm text-gray-900">{mail.subject}</div>
                <div className="mt-1 truncate text-xs text-gray-500">{mail.sent ? mail.to : mail.from}</div>
              </button>
              {expanded === mail.id && <div className="border-t border-gray-100 p-3">
                <p className="whitespace-pre-wrap break-words text-sm text-gray-700">{mail.body || 'Geen tekstinhoud beschikbaar.'}</p>
                {mail.canReply && <button className={secondary + ' mt-3'} onClick={() => compose(mail)} disabled={sending}>Beantwoorden</button>}
              </div>}
            </article>)}
          </div>
          {nextPage && <button className={secondary + ' mt-3'} disabled={busy || sending} onClick={() => void load(unlockedPassword, nextPage)}>Oudere e-mails laden</button>}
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
