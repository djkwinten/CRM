import { useState,useRef,useEffect } from 'react'
import { ChevronLeft,ChevronRight,MessageCircle } from 'lucide-react'
import { starterImagePath } from '../../../../shared/weddingTips'
export type PublicTip={id:string;title:string;body:string;image:string;shareMessage?:string}
export const tipImage=(id:string)=>starterImagePath(id)||'/api/party-tips/image/'+id
export function TipsSlideshow({tips,wedding=false}:{tips:PublicTip[];wedding?:boolean}) {
  const [index,setIndex]=useState(0),start=useRef<number|null>(null)
  useEffect(()=>setIndex(0),[tips])
  const step=(delta:number)=>setIndex(i=>Math.max(0,Math.min(tips.length-1,i+delta)))
  const tip=tips[Math.min(index,tips.length-1)]
  const [message,setMessage]=useState('')
  useEffect(()=>setMessage(tip?.shareMessage||''),[tip?.id,tip?.shareMessage])
  if(!tip)return null
  return <section aria-label="Feesttips" className="rounded-2xl bg-white border border-[#E9D7AC] overflow-hidden shadow-sm" tabIndex={0} onKeyDown={e=>{if(e.target!==e.currentTarget)return;if(e.key==='ArrowRight')step(1);if(e.key==='ArrowLeft')step(-1)}} onTouchStart={e=>{start.current=(e.target as HTMLElement).closest('textarea,input,select,button,a,summary')?null:e.touches[0].clientX}} onTouchEnd={e=>{if(start.current!==null){const dx=e.changedTouches[0].clientX-start.current;if(Math.abs(dx)>50)step(dx<0?1:-1);start.current=null}}}>
    <div className="space-y-3 p-4 bg-[#064C3D] text-[#E9D7AC]">
      {wedding&&<div><h2 className="font-bold text-lg">DJ Kwinten's Wedding Tips</h2><p className="text-xs text-white/80">Kleine tips, groot verschil op jullie trouwfeest!</p></div>}
      <select aria-label="Kies een tip" className="block w-full rounded-lg bg-[#064C3D] border border-[#C5A059] px-2 py-2 text-sm" value={index} onChange={e=>setIndex(Number(e.target.value))}>{tips.map((t,i)=><option key={t.id} value={i}>{i+1}. {t.title}</option>)}</select>
      <div role="progressbar" aria-label="Voortgang" aria-valuemin={0} aria-valuemax={tips.length} aria-valuenow={index+1} className="h-1 rounded-full bg-white/25"><div className="h-full rounded-full bg-[#C5A059]" style={{width:((index+1)/tips.length*100)+'%'}}/></div>
    </div>
    {tip.image&&<img key={tip.image} src={tipImage(tip.image)} alt="" className="w-full aspect-[4/3] sm:aspect-video object-cover bg-[#E9D7AC] animate-[fade-in_.25s_ease-out]"/>}
    <div className="p-5 sm:p-7 space-y-3" aria-live="polite"><p className="text-xs font-semibold tracking-wider text-[#92703A]">{wedding?'WEDDING TIP':'FEESTTIP'} {index+1} / {tips.length}</p><h2 className="text-2xl font-bold text-[#064C3D]">{tip.title}</h2><p className="text-gray-700 whitespace-pre-wrap">{tip.body}</p></div>
    {tip.shareMessage&&<details className="mx-5 mb-5 rounded-xl border border-[#E9D7AC] p-4">
      <summary className="cursor-pointer font-semibold text-[#064C3D]">Deel met vrienden en familie</summary>
      <p className="mt-3 text-sm text-gray-600">Vul de naam en het telefoonnummer van jullie vertrouwenspersoon in en stuur het bericht via WhatsApp.</p>
      <textarea className="mt-2 w-full rounded-xl border p-3 text-sm text-gray-700" rows={8} aria-label="WhatsApp-bericht aanpassen" value={message} onChange={e=>setMessage(e.target.value)}/>
      <a href={'https://wa.me/?text='+encodeURIComponent(message)} target="_blank" rel="noopener noreferrer" className="mt-2 flex items-center justify-center gap-2 rounded-xl bg-[#064C3D] px-4 py-3 font-semibold text-white"><MessageCircle size={18}/> Deel via WhatsApp</a>
    </details>}
    <div className="flex justify-between gap-3 px-5 pb-5"><button type="button" disabled={index===0} onClick={()=>step(-1)} className="flex items-center gap-1 text-[#064C3D] font-semibold disabled:opacity-30"><ChevronLeft size={18}/>Vorige</button><button type="button" onClick={()=>index===tips.length-1?setIndex(0):step(1)} className="flex items-center gap-1 rounded-xl bg-[#064C3D] px-4 py-2 text-[#E9D7AC] font-semibold">{index===tips.length-1?'Opnieuw':'Volgende'}<ChevronRight size={18}/></button></div>
  </section>
}
