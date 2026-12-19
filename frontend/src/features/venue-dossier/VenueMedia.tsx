import { useCallback, useEffect, useRef, useState } from 'react'
import { Camera, FileText, ImagePlus, LockKeyhole, Plus, Trash2, Download, X, Image as ImageIcon } from 'lucide-react'

export type MediaKind = 'cover' | 'setup' | 'document'
type Item = { id: string; kind: MediaKind; name: string; size: number; type: string; date: string; previewUrl?: string }
type Session = { trusted: boolean; unlocked: boolean }
const base = '/api/venue-media/'
export const mediaUrl = (venueId: number, item: Item) => item.previewUrl?.startsWith('blob:') ? item.previewUrl : base + venueId + '/' + item.id
const button = 'inline-flex items-center justify-center gap-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-sm font-semibold px-4 py-2.5 disabled:opacity-50'
const field = 'w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm bg-white'

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { ...init, credentials: 'same-origin', cache: 'no-store', headers: { 'X-CRM-Communication': '1', ...init?.headers } })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw Object.assign(new Error(data.error || 'Bestand kon niet worden verwerkt.'), { status: res.status })
  return data as T
}

export function useVenueMedia(venueId: number) {
  const [items, setItems] = useState<Item[]>([])
  const [session, setSession] = useState<Session>({ trusted: false, unlocked: false })
  const [checking, setChecking] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const load = useCallback(async () => {
    try {
      const session = await request<Session>('/api/communication/session/status')
      setSession(session)
      if (session.unlocked) {
        const data = await request<{ items: Item[] }>(base + venueId)
        setItems(data.items || [])
      } else setItems([])
    } catch (e) {
      setItems([])
      if ((e as {status?: number}).status === 401) setSession(s => ({ ...s, unlocked: false }))
      setError(e instanceof Error ? e.message : 'Media ophalen mislukt.')
    } finally { setChecking(false) }
  }, [venueId])
  useEffect(() => {
    void load()
    const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('crm-communication-session') : null
    if (channel) channel.onmessage = event => {
      if (event.data === 'locked' || event.data === 'forgotten') { setItems([]); setSession(s => ({ trusted: event.data === 'forgotten' ? false : s.trusted, unlocked: false })) }
    }
    const onFocus = () => { if (document.visibilityState === 'visible') void load() }
    document.addEventListener('visibilitychange', onFocus)
    return () => { channel?.close(); document.removeEventListener('visibilitychange', onFocus) }
  }, [load])
  useEffect(() => () => { for (const item of items) if (item.previewUrl?.startsWith('blob:')) URL.revokeObjectURL(item.previewUrl) }, [items])
  async function unlock(pin: string, password: string) {
    setBusy(true); setError('')
    try {
      const result = await request<Session>('/api/communication/session/' + (session.trusted ? 'unlock' : 'register'), { method:'POST', headers:{ 'Content-Type': 'application/json' }, body: JSON.stringify(session.trusted ? { pin } : { pin, password }) })
      setSession(result); await load()
      return true
    } catch (e) { await load(); setError(e instanceof Error ? e.message : 'Ontgrendelen mislukt.'); return false }
    finally { setBusy(false) }
  }
  async function upload(kind: MediaKind, files: File[]) {
    setBusy(true); setError('')
    try {
      for (const file of files) {
        const fd = new FormData(); fd.append('kind',kind); fd.append('file',file)
        await request(base + venueId, { method:'POST', body:fd })
      }
    } catch (e) { setError(e instanceof Error ? e.message : 'Upload mislukt.') }
    finally { await load(); setBusy(false) }
  }
  async function remove(item: Item) {
    if (!confirm('“' + item.name + '” definitief verwijderen uit dit zaaldossier?')) return
    setBusy(true); setError('')
    try { await request(base + venueId + '/' + item.id, { method:'DELETE' }); await load() }
    catch (e) { setError(e instanceof Error ? e.message : 'Verwijderen mislukt.'); await load() }
    finally { setBusy(false) }
  }
  return { items, session, checking, busy, error, unlock, upload, remove }
}
type MediaState = ReturnType<typeof useVenueMedia>

function Access({ media }: { media: MediaState }) {
  const [pin,setPin] = useState('')
  const [password,setPassword] = useState('')
  const [confirmation,setConfirmation] = useState('')
  const valid = /^\d{4}$/.test(pin) && (media.session.trusted || (!!password && confirmation === pin))
  return <div className="bg-white rounded-2xl border border-slate-200 p-6 max-w-md mx-auto text-center space-y-3">
    <div className="w-12 h-12 bg-teal-50 rounded-2xl mx-auto flex items-center justify-center text-teal-700"><LockKeyhole size={23}/></div>
    <h3 className="text-lg font-semibold text-slate-900">Privé zaalmedia</h3>
    <p className="text-sm text-slate-600">Ontgrendel met dezelfde PIN als bij Berichten. Je foto's en bestanden blijven intern.</p>
    <form className="space-y-2" onSubmit={async e => { e.preventDefault(); if (valid && await media.unlock(pin,password)) { setPin('');setPassword('');setConfirmation('') } }}>
      {!media.session.trusted && <input className={field} type="password" autoComplete="current-password" placeholder="Communicatie-wachtwoord" value={password} onChange={e=>setPassword(e.target.value)} aria-label="Communicatie-wachtwoord"/>}
      <input className={field+' text-center tracking-[.5em]'} type="password" inputMode="numeric" maxLength={4} value={pin} onChange={e=>setPin(e.target.value.replace(/\D/g,''))} placeholder="PIN" aria-label="PIN"/>
      {!media.session.trusted && <input className={field} type="password" inputMode="numeric" maxLength={4} value={confirmation} onChange={e=>setConfirmation(e.target.value.replace(/\D/g,''))} placeholder="Herhaal je nieuwe PIN" aria-label="Herhaal PIN"/>}
      <button className={button+' w-full'} disabled={!valid||media.busy}>{media.busy?'Ontgrendelen…':'Ontgrendelen'}</button>
    </form>
  </div>
}
function labelSize(bytes:number) { return bytes >= 1024*1024 ? (bytes/1024/1024).toFixed(1)+' MB' : Math.max(1,Math.round(bytes/1024))+' kB' }
function displayDate(date:string) { const d = new Date(date); return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('nl-BE', {day:'numeric', month:'short',year:'numeric'}) }
export function VenueMediaPanel({ venueId, media, mode, legacyPhotos }: { venueId:number; media:MediaState; mode:'photos'|'documents'; legacyPhotos:string[] }) {
  const input = useRef<HTMLInputElement>(null)
  const coverInput = useRef<HTMLInputElement>(null)
  const [preview,setPreview] = useState<{url:string;name:string}|null>(null)
  useEffect(() => { if (!media.session.unlocked) setPreview(null) }, [media.session.unlocked])
  const isPhotos = mode === 'photos'
  const photos = media.items.filter(i=>i.kind !== 'document')
  const cover = photos.find(i=>i.kind==='cover')
  const docs = media.items.filter(i=>i.kind==='document')
  const select = (kind:MediaKind, e:React.ChangeEvent<HTMLInputElement>) => { const files = Array.from(e.target.files || []); e.target.value=''; if(files.length) void media.upload(kind,files) }
  return <div className="space-y-5">
    {media.error && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-red-700 text-sm">{media.error}</div>}
    {media.checking ? <p className="text-center text-slate-500 py-8">Media laden…</p> : !media.session.unlocked ? <Access media={media}/> : <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-lg font-bold text-slate-900">{isPhotos?'Foto’s & opstellingen':'Bestanden & reglementen'}</h3>
          <p className="text-sm text-slate-500 mt-1">{isPhotos?'Bewaar een herkenbare omslagfoto en je eerdere opstellingen.':'Bewaar zaalreglementen, technische fiches en andere documenten.'}</p>
        </div>
        <input ref={input} type="file" className="hidden" multiple accept={isPhotos?'.jpg,.jpeg,.png,.webp,.gif':'.pdf,.docx,.xlsx,.txt'} onChange={e=>select(isPhotos?'setup':'document',e)}/>
        <button type="button" className={button} disabled={media.busy} onClick={()=>input.current?.click()}><Plus size={16}/>{media.busy?'Bezig…':isPhotos?'Foto’s toevoegen':'Bestanden toevoegen'}</button>
      </div>
      {isPhotos ? <>
        <div className="rounded-2xl border border-slate-200 bg-white p-3 sm:p-4 flex flex-col sm:flex-row gap-4 items-center">
          <div className="w-full sm:w-44 aspect-[16/9] rounded-xl overflow-hidden bg-slate-100 flex items-center justify-center shrink-0">{cover ? <img src={mediaUrl(venueId,cover)} className="w-full h-full object-cover" alt="Omslagfoto" /> : <Camera size={28} className="text-slate-400"/>}</div>
          <div className="flex-1 w-full">
            <h4 className="font-semibold text-slate-900">Omslagfoto</h4>
            <p className="text-sm text-slate-500 mt-0.5">{cover ? cover.name : 'Kies een overzichtsfoto van de zaal.'}</p>
            <input ref={coverInput} type="file" className="hidden" accept=".jpg,.jpeg,.png,.webp,.gif" onChange={e=>select('cover',e)}/>
            <button type="button" disabled={media.busy} onClick={()=>coverInput.current?.click()} className="mt-2 text-sm text-teal-700 font-semibold flex items-center gap-1"><ImagePlus size={15}/>{cover?'Omslag wijzigen':'Omslag toevoegen'}</button>
          </div>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          {photos.filter(i=>i!==cover).map(i=><div key={i.id} className="rounded-xl bg-white border border-slate-200 overflow-hidden">
            <button onClick={()=>setPreview({url:mediaUrl(venueId,i),name:i.name})} className="block w-full aspect-[4/3] bg-slate-100"><img src={mediaUrl(venueId,i)} alt={i.name} loading="lazy" className="w-full h-full object-cover"/></button>
            <div className="p-2 flex items-center gap-2"><div className="min-w-0 flex-1"><p className="text-sm font-medium truncate">{i.name}</p><p className="text-xs text-slate-500">{displayDate(i.date)}</p></div><button disabled={media.busy} onClick={()=>void media.remove(i)} aria-label={'Verwijder '+i.name} className="p-1 text-slate-400 hover:text-red-600"><Trash2 size={16}/></button></div>
          </div>)}
        </div>
        {!photos.filter(i=>i!==cover).length && <div className="rounded-2xl border border-dashed border-slate-300 text-center py-9 text-slate-500"><ImageIcon className="mx-auto mb-2 text-slate-400" size={27}/><p className="font-medium">Nog geen opstellingsfoto’s</p><p className="text-sm mt-1">Voeg foto's toe na een feest in deze zaal.</p></div>}
        {cover && <button className="text-xs text-red-600" disabled={media.busy} onClick={()=>void media.remove(cover)}>Omslagfoto verwijderen</button>}
      </> : docs.length ? <div className="rounded-2xl border border-slate-200 bg-white divide-y divide-slate-100">{docs.map(i=><div key={i.id} className="flex items-center gap-3 p-3 sm:p-4">
        <div className="shrink-0 p-3 rounded-xl bg-teal-50 text-teal-700"><FileText size={22}/></div><div className="flex-1 min-w-0"><p className="font-semibold text-sm text-slate-900 break-all">{i.name}</p><p className="text-xs text-slate-500 mt-1">{labelSize(i.size)} · {displayDate(i.date)}</p></div>
        <a href={mediaUrl(venueId,i)} download={i.name} aria-label={'Download '+i.name} className="p-2 text-teal-700 hover:bg-teal-50 rounded-lg"><Download size={19}/></a>
        <button disabled={media.busy} onClick={()=>void media.remove(i)} aria-label={'Verwijder '+i.name} className="p-2 text-slate-400 hover:text-red-600 rounded-lg"><Trash2 size={18}/></button>
      </div>)}</div> : <div className="rounded-2xl bg-white border border-dashed border-slate-300 text-center py-10"><FileText size={32} className="mx-auto text-slate-400 mb-3"/><h4 className="font-semibold text-slate-800">Nog geen documenten</h4><p className="text-sm text-slate-500 mt-1">PDF, Word, Excel of tekst · maximaal 10 MB per bestand</p></div>}
    </>}
    {isPhotos && legacyPhotos.length>0 && <div className="space-y-2"><h4 className="font-semibold text-slate-900">Bestaande zaalmedia</h4><div className="grid grid-cols-2 sm:grid-cols-3 gap-3">{legacyPhotos.map(key=>/\.pdf$/i.test(key) ? <a key={key} href={'/api/uploads/'+key} download className="p-4 rounded-xl border bg-white flex gap-2 items-center text-sm text-teal-700"><FileText size={20}/>PDF openen</a> : <button key={key} className="rounded-xl overflow-hidden bg-slate-100 aspect-[4/3]" onClick={()=>setPreview({url:'/api/uploads/'+key,name:'Bestaande zaalfoto'})}><img src={'/api/uploads/'+key} alt="Bestaande zaalfoto" className="w-full h-full object-cover"/></button>)}</div></div>}
    {preview && <div className="fixed inset-0 z-[70] bg-slate-950/90 flex items-center justify-center p-4" onClick={()=>setPreview(null)} role="dialog" aria-label={preview.name}><button aria-label="Sluiten" onClick={()=>setPreview(null)} className="absolute top-5 right-5 text-white p-3"><X size={25}/></button><img src={preview.url} alt={preview.name} className="max-w-full max-h-[85vh] object-contain" onClick={e=>e.stopPropagation()}/></div>}
  </div>
}
