import { useEffect, useState } from 'react'
import { Booking } from '../../../types/booking'
import { AdminGate, adminRequest } from '../../admin/AdminSession'
export type ContactSettings={second_name:string;second_email:string;second_phone:string;whatsapp_group:string;preferred_channel:string;auto_mail:string}
export function whatsappUrl(value:string) {
  let phone=value.replace(/[^\d+]/g,'')
  if(phone.startsWith('00'))phone='+'+phone.slice(2)
  else if(phone.startsWith('0'))phone='+32'+phone.slice(1)
  else if(!phone.startsWith('+'))phone='+'+phone
  return /^\+[1-9]\d{7,14}$/.test(phone)?'https://wa.me/'+phone.slice(1):null
}
export function groupUrl(value:string) { return /^https:\/\/chat\.whatsapp\.com\/[A-Za-z0-9_-]+\/?$/.test(value)?value:null }
export function ExtraContacts({booking}:{booking:Booking}) {return <AdminGate><ContactEditor booking={booking}/></AdminGate>}
function ContactEditor({booking}:{booking:Booking}) {
  const [form,setForm]=useState<ContactSettings|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('')
  useEffect(()=>{let active=true;setForm(null);adminRequest<{contacts:ContactSettings}>('/api/contacts/'+booking.id).then(r=>{if(active)setForm(r.contacts)}).catch(e=>{if(active)setError(e.message)});return()=>{active=false}},[booking.id])
  const update=(k:keyof ContactSettings,v:string)=>{setForm(f=>f?{...f,[k]:v}:f);setNotice('')}
  const field=(k:keyof ContactSettings,label:string,type='text')=><label className="block text-xs text-gray-600">{label}<input type={type} className="mt-1 w-full border border-gray-200 rounded-xl px-3 py-2 text-sm" value={form?.[k]||''} onChange={e=>update(k,e.target.value)}/></label>
  return <div className="space-y-3 rounded-xl bg-[#F8F7F2] border border-[#E9D7AC] p-3 sm:p-4">
    <h4 className="font-semibold text-sm text-[#064C3D]">{booking.type_feest==='Trouw'?'Partner 2':'Extra contact'} <span className="font-normal text-gray-500">· optioneel</span></h4>
    {!form?<p className="text-sm text-gray-500">{error||'Contactgegevens laden…'}</p>:<form className="space-y-3" onSubmit={async e=>{e.preventDefault();if(busy)return;setBusy(true);setError('');setNotice('');try{const r=await adminRequest<{contacts:ContactSettings}>('/api/contacts/'+booking.id,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(form)});setForm(r.contacts);setNotice('Opgeslagen.')}catch(e){setError(e instanceof Error?e.message:'Opslaan mislukt.')}finally{setBusy(false)}}}>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">{field('second_name','Naam')}{field('second_email','E-mailadres','email')}{field('second_phone','Gsm-nummer','tel')}{field('whatsapp_group','WhatsApp-groepslink','url')}</div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
      <label className="text-xs text-gray-600">Automatische/template-mails<select className="mt-1 w-full border border-gray-200 rounded-xl px-3 py-2 text-sm" value={form.auto_mail} onChange={e=>update('auto_mail',e.target.value)}><option value="primary">Hoofdcontact</option><option value="both">Beide contacten</option><option value="secondary">Extra contact</option></select></label>
      <label className="text-xs text-gray-600">Voorkeurskanaal<select className="mt-1 w-full border border-gray-200 rounded-xl px-3 py-2 text-sm" value={form.preferred_channel} onChange={e=>update('preferred_channel',e.target.value)}><option value="email">E-mail</option><option value="whatsapp1">WhatsApp hoofdcontact</option><option value="whatsapp2">WhatsApp extra contact</option><option value="group">WhatsApp groep</option></select></label>
      </div>
      <p className="text-xs text-gray-500">De groepslink wordt privé bewaard. WhatsApp-berichten worden niet automatisch ingelezen.</p>
      <button type="submit" disabled={busy} className="bg-[#064C3D] text-white rounded-xl px-4 py-2 font-semibold text-sm disabled:opacity-50">{busy?'Opslaan…':'Contactgegevens opslaan'}</button>
      {notice&&<p role="status" className="text-sm text-green-700">{notice}</p>}
      {error&&<p role="alert" className="text-sm text-red-600">{error}</p>}
    </form>}
  </div>
}
