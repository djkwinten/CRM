import { useEffect,useState } from 'react'
import { AdminGate,adminRequest } from '../admin/AdminSession'
export function VenueNotes({venueId}:{venueId:number}){return <div className="space-y-2"><h3 className="font-semibold text-sm text-[#064C3D]">Persoonlijke DJ-notities</h3><AdminGate><NotesEditor venueId={venueId}/></AdminGate></div>}
function NotesEditor({venueId}:{venueId:number}){
 const [note,setNote]=useState<string|null>(null),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[error,setError]=useState('')
 useEffect(()=>{let active=true;setNote(null);adminRequest<{note:string}>('/api/venue-media/'+venueId+'/notes').then(d=>{if(active)setNote(d.note)}).catch(e=>{if(active)setError(e.message)});return()=>{active=false}},[venueId])
 return <form className="space-y-2" onSubmit={async e=>{e.preventDefault();if(note===null||busy)return;setBusy(true);setError('');setMessage('');try{await adminRequest('/api/venue-media/'+venueId+'/notes',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({note})});setMessage('Notitie opgeslagen.')}catch(e){setError(e instanceof Error?e.message:'Opslaan mislukt.')}finally{setBusy(false)}}}>
 {note!==null?<><textarea aria-label="Persoonlijke DJ-notities" className="w-full bg-[#F8F7F2] border border-[#E9D7AC] rounded-xl p-3 text-sm" value={note} maxLength={10000} rows={4} onChange={e=>{setNote(e.target.value);setMessage('')}}/><button className="bg-[#064C3D] text-white rounded-xl px-3 py-2 text-sm font-semibold disabled:opacity-50" disabled={busy}>{busy?'Opslaan…':'Notities opslaan'}</button></>:<p className="text-sm text-gray-500">Notities laden…</p>}
 {message&&<p role="status" className="text-sm text-green-700">{message}</p>}{error&&<p role="alert" className="text-sm text-red-600">{error}</p>}</form>
}
