import { useState, useEffect, useCallback, type ReactNode } from 'react'

type Session = { trusted:boolean; unlocked:boolean }
export const adminHeaders = {'X-CRM-Communication':'1'}
export async function adminRequest<T>(path:string, init:RequestInit={}):Promise<T> {
  const res = await fetch(path,{...init,credentials:'same-origin',cache:'no-store',headers:{...adminHeaders,...init.headers}})
  const data = await res.json().catch(()=>({}))
  if (!res.ok) throw new Error(data.error || 'Aanvraag mislukt.')
  return data as T
}
export function useAdminSession() {
  const [session,setSession] = useState<Session|null>(null)
  const [error,setError] = useState('')
  const refresh = useCallback(async () => {
    try { setSession(await adminRequest<Session>('/api/communication/session/status'));setError('') }
    catch(e){setSession({trusted:false,unlocked:false});setError(e instanceof Error?e.message:'Aanmelden mislukt.')}
  },[])
  useEffect(()=>{
    void refresh()
    const channel=typeof BroadcastChannel !== 'undefined'?new BroadcastChannel('crm-communication-session'):null
    if(channel) channel.onmessage=()=>void refresh()
    const focus=()=>{if(document.visibilityState==='visible')void refresh()}
    document.addEventListener('visibilitychange',focus)
    return()=>{channel?.close();document.removeEventListener('visibilitychange',focus)}
  },[refresh])
  return {session,error,refresh}
}
export function AdminGate({children}:{children:ReactNode}) {
  const {session,error,refresh}=useAdminSession()
  const [pin,setPin]=useState(''),[password,setPassword]=useState(''),[confirmation,setConfirmation]=useState(''),[busy,setBusy]=useState(false),[failure,setFailure]=useState('')
  if(session?.unlocked)return <>{children}</>
  const valid=pin.length===4&&(session?.trusted||(password.length>=24&&pin===confirmation))
  return <form className="space-y-2 border rounded-xl p-3 border-gray-200" onSubmit={async e=>{e.preventDefault();if(!valid||busy)return;setBusy(true);setFailure('');try{await adminRequest('/api/communication/session/'+(session?.trusted?'unlock':'register'),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(session?.trusted?{pin}:{pin,password})});setPin('');setPassword('');setConfirmation('');await refresh()}catch(e){setFailure(e instanceof Error?e.message:'Aanmelden mislukt.');await refresh()}finally{setBusy(false)}}}>
    <p className="text-sm font-semibold text-[#064C3D]">Ontgrendel met je CRM-PIN</p>
    {session===null?<p className="text-sm text-gray-500">Aanmelding controleren…</p>:<>
      {!session.trusted&&<label className="block text-xs">Communicatie-wachtwoord<input className="w-full border border-gray-200 rounded-xl p-2 mt-1" type="password" autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)}/></label>}
      <label className="block text-xs">PIN<input className="w-full border border-gray-200 rounded-xl p-2 mt-1" type="password" inputMode="numeric" maxLength={4} value={pin} onChange={e=>setPin(e.target.value.replace(/\D/g,''))}/></label>
      {!session.trusted&&<label className="block text-xs">Herhaal PIN<input className="w-full border border-gray-200 rounded-xl p-2 mt-1" type="password" inputMode="numeric" maxLength={4} value={confirmation} onChange={e=>setConfirmation(e.target.value.replace(/\D/g,''))}/></label>}
      <button disabled={!valid||busy} className="rounded-xl bg-[#064C3D] text-white px-3 py-2 text-sm font-semibold disabled:opacity-50">{busy?'Bezig…':'Ontgrendelen'}</button>
    </>}
    {(failure||error)&&<p role="alert" className="text-sm text-red-600">{failure||error}</p>}
  </form>
}
