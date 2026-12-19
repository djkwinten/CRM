import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowLeft, FileText, Save, RefreshCw, Plus, Copy, Trash2 } from 'lucide-react'
import { BottomTabBar } from '../components/BottomTabBar'
import { EmailTemplate, getEmailTemplates, updateEmailTemplate, createEmailTemplate, deleteEmailTemplate } from '../lib/api'
import { defaultCategories, templateCategories, templateCategory, templateVariables } from '../../../shared/emailTemplates'

const empty = { name:'', category:'Overige', subject:'', body:'' }
const field = 'mt-1 w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-[#064C3D]'
const secondary = 'flex items-center gap-2 rounded-xl border border-[#D4B97D] px-3 py-2 text-sm font-semibold text-[#064C3D] disabled:opacity-50'
export function Templates() {
  const navigate = useNavigate()
  const [templates,setTemplates] = useState<EmailTemplate[]>([])
  const [key,setKey] = useState<string|null>(null)
  const [draft,setDraft] = useState(empty)
  const [loading,setLoading] = useState(true)
  const [saving,setSaving] = useState(false)
  const [error,setError] = useState('')
  const [notice,setNotice] = useState('')
  const subjectRef = useRef<HTMLInputElement>(null)
  const bodyRef = useRef<HTMLTextAreaElement>(null)
  const target = useRef<'subject'|'body'>('body')
  const baseline = useRef(empty)
  const dirty = JSON.stringify(draft)!==JSON.stringify(baseline.current)
  const patch = (value:Partial<typeof empty>) => setDraft(prev=>({...prev,...value}))
  function choose(t:EmailTemplate|null) {
    const next = t ? {name:t.name,category:templateCategory(t.key,t.category),subject:t.subject,body:t.body} : {...empty}
    setKey(t?.key||null); setDraft(next); baseline.current=next; setNotice('');setError('')
  }
  function mayLeave() {return !dirty || confirm('Niet-opgeslagen wijzigingen verlaten?')}
  async function load(selected?:string|null) {
    setLoading(true);setError('')
    try {
      const data=await getEmailTemplates();setTemplates(data)
      choose(data.find(t=>t.key===selected)||data[0]||null)
    } catch(e) {setError(e instanceof Error?e.message:'Templates laden mislukt.')}
    finally{setLoading(false)}
  }
  useEffect(()=>{void load()},[])
  async function save() {
    setSaving(true);setError('');setNotice('')
    try {
      const result=key?await updateEmailTemplate(key,draft):await createEmailTemplate(draft)
      await load(key||result.key);setNotice('Template opgeslagen.')
    }catch(e){setError(e instanceof Error?e.message:'Opslaan mislukt.')}
    finally{setSaving(false)}
  }
  async function remove() {
    if(!key||!confirm('Deze template definitief verwijderen?'))return
    setSaving(true)
    try {await deleteEmailTemplate(key);await load();setNotice('Template verwijderd.')}
    catch(e){setError(e instanceof Error?e.message:'Verwijderen mislukt.')}
    finally{setSaving(false)}
  }
  function insert(variable:string) {
    const name=target.current, el=name==='subject'?subjectRef.current:bodyRef.current
    const text='{{'+variable+'}}', start=el?.selectionStart??draft[name].length, end=el?.selectionEnd??start
    patch({[name]:draft[name].slice(0,start)+text+draft[name].slice(end)})
    requestAnimationFrame(()=>{el?.focus();el?.setSelectionRange(start+text.length,start+text.length)})
  }
  return <div className="min-h-screen bg-[#F8F7F2]">
    <header className="sticky top-0 z-40 bg-[#064C3D] text-white px-4 sm:px-6 pb-4 safe-top">
      <div className="max-w-6xl mx-auto flex items-center gap-3 pt-4">
        <button onClick={()=>{if(mayLeave())navigate('/')}} aria-label="Terug"><ArrowLeft size={20}/></button>
        <FileText size={22} className="text-[#D4B97D]"/>
        <h1 className="font-bold flex-1">E-mailtemplates</h1>
        <button disabled={saving||loading} onClick={()=>{if(mayLeave())void load(key)}} aria-label="Vernieuwen"><RefreshCw size={18}/></button>
      </div>
    </header>
    <main className="max-w-6xl mx-auto px-4 sm:px-6 py-6 pb-24 grid md:grid-cols-[270px_1fr] gap-5">
      <aside className="space-y-3">
        <button disabled={loading||saving} onClick={()=>{if(mayLeave())choose(null)}} className="w-full flex items-center justify-center gap-2 rounded-xl bg-[#064C3D] text-white px-4 py-3 font-semibold"><Plus size={18}/> Nieuwe template</button>
        {templateCategories.map(category=>{const list=templates.filter(t=>templateCategory(t.key,t.category)===category);return list.length>0&&<div key={category} className="space-y-1">
          <h2 className="text-xs uppercase tracking-wide text-[#766239] font-semibold px-1">{category}</h2>
          {list.map(t=><button disabled={saving} key={t.key} onClick={()=>{if(mayLeave())choose(t)}} className={`w-full text-left bg-white rounded-xl p-3 border ${key===t.key?'border-[#064C3D] ring-1 ring-[#064C3D]':'border-gray-100'}`}><div className="text-sm font-semibold">{t.name}</div><div className="text-xs truncate text-gray-500">{t.subject}</div></button>)}
        </div>})}
      </aside>
      <section className="bg-white rounded-2xl shadow-sm p-5 space-y-4">
        {error&&<p role="alert" className="rounded-xl bg-red-50 text-red-700 p-3 text-sm">{error}</p>}
        {notice&&<p role="status" className="rounded-xl bg-green-50 text-green-700 p-3 text-sm">{notice}</p>}
        {loading?<p className="text-sm text-gray-500">Templates laden…</p>:<>
          <div className="flex flex-wrap justify-between items-center gap-2"><h2 className="font-bold text-[#064C3D]">{key?'Template bewerken':'Nieuwe template'}</h2><div className="flex flex-wrap gap-2">
            {key&&<button disabled={saving} className={secondary} onClick={()=>{const copy={...draft,name:draft.name+' (kopie)'};choose(null);setDraft(copy)}}><Copy size={15}/> Dupliceren</button>}
            {key&&!defaultCategories[key]&&<button disabled={saving} className={secondary+' !text-red-700'} onClick={()=>void remove()}><Trash2 size={15}/> Verwijderen</button>}
          </div></div>
          <label className="block text-xs font-semibold text-gray-700">Naam<input className={field} maxLength={120} value={draft.name} onChange={e=>patch({name:e.target.value})}/></label>
          <label className="block text-xs font-semibold text-gray-700">Categorie<select className={field} value={draft.category} onChange={e=>patch({category:e.target.value})}>{templateCategories.map(c=><option key={c}>{c}</option>)}</select></label>
          <label className="block text-xs font-semibold text-gray-700">Onderwerp<input ref={subjectRef} onFocus={()=>target.current='subject'} className={field} maxLength={250} value={draft.subject} onChange={e=>patch({subject:e.target.value})}/></label>
          <label className="block text-xs font-semibold text-gray-700">Bericht<textarea ref={bodyRef} onFocus={()=>target.current='body'} className={field} rows={13} maxLength={30000} value={draft.body} onChange={e=>patch({body:e.target.value})}/></label>
          <div className="rounded-xl bg-[#F8F5EC] border border-[#D4B97D]/40 p-3"><h3 className="text-xs font-semibold text-[#064C3D] mb-2">Boekingsgegevens invoegen</h3><div className="flex flex-wrap gap-2">{Object.entries(templateVariables).map(([v,label])=><button key={v} onMouseDown={e=>e.preventDefault()} onClick={()=>insert(v)} className="rounded-lg bg-white border border-[#D4B97D]/50 px-2 py-1 text-xs text-[#064C3D]">+ {label}</button>)}</div></div>
          {key&&defaultCategories[key]&&<p className="text-xs text-gray-500">Deze standaardtemplate kan niet verwijderd worden, maar wel bewerkt of gedupliceerd worden.</p>}
          <button disabled={saving||!draft.name.trim()||!draft.subject.trim()||!draft.body.trim()} className="flex items-center gap-2 bg-[#064C3D] text-white px-4 py-2 rounded-xl font-semibold text-sm disabled:opacity-50" onClick={()=>void save()}><Save size={16}/>{saving?'Opslaan…':'Opslaan'}</button>
        </>}
      </section>
    </main><BottomTabBar/>
  </div>
}
