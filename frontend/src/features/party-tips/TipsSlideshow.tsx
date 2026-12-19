import { useState,useRef,useEffect } from 'react'
import { ChevronLeft,ChevronRight } from 'lucide-react'
export type PublicTip={id:string;title:string;body:string;image:string}
export const tipImage=(id:string)=>'/api/party-tips/image/'+id
export function TipsSlideshow({tips}:{tips:PublicTip[]}) {
  const [index,setIndex]=useState(0),start=useRef<number|null>(null)
  useEffect(()=>setIndex(0),[tips])
  const step=(delta:number)=>setIndex(i=>Math.max(0,Math.min(tips.length-1,i+delta)))
  const tip=tips[Math.min(index,tips.length-1)]
  if(!tip)return null
  return <section aria-label="Feesttips" className="rounded-2xl bg-white border border-[#E9D7AC] overflow-hidden shadow-sm" tabIndex={0} onKeyDown={e=>{if(e.key==='ArrowRight')step(1);if(e.key==='ArrowLeft')step(-1)}} onTouchStart={e=>{start.current=e.touches[0].clientX}} onTouchEnd={e=>{if(start.current!==null){const dx=e.changedTouches[0].clientX-start.current;if(Math.abs(dx)>50)step(dx<0?1:-1);start.current=null}}}>
    <div className="flex gap-1 p-3 bg-[#064C3D]">{tips.map((t,i)=><button type="button" key={t.id} aria-label={'Tip '+(i+1)} aria-current={index===i?'step':undefined} onClick={()=>setIndex(i)} className="flex-1 py-2"><span className={'block h-1 rounded-full '+(i<=index?'bg-[#C5A059]':'bg-white/25')}/></button>)}</div>
    {tip.image&&<img key={tip.image} src={tipImage(tip.image)} alt="" className="w-full aspect-[4/3] sm:aspect-video object-cover bg-[#E9D7AC] animate-[fade-in_.25s_ease-out]"/>}
    <div className="p-5 sm:p-7 space-y-3" aria-live="polite"><p className="text-xs font-semibold tracking-wider text-[#92703A]">FEESTTIP {index+1} / {tips.length}</p><h2 className="text-2xl font-bold text-[#064C3D]">{tip.title}</h2><p className="text-gray-700 whitespace-pre-wrap">{tip.body}</p></div>
    <div className="flex justify-between gap-3 px-5 pb-5"><button type="button" disabled={index===0} onClick={()=>step(-1)} className="flex items-center gap-1 text-[#064C3D] font-semibold disabled:opacity-30"><ChevronLeft size={18}/>Vorige</button><button type="button" onClick={()=>index===tips.length-1?setIndex(0):step(1)} className="flex items-center gap-1 rounded-xl bg-[#064C3D] px-4 py-2 text-[#E9D7AC] font-semibold">{index===tips.length-1?'Opnieuw':'Volgende'}<ChevronRight size={18}/></button></div>
  </section>
}
