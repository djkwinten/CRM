import type { Booking } from '../types/booking'
import type { ContactSettings } from '../features/event-workspace/components/ExtraContacts'

export type NoticeTarget = { id: 'primary' | 'secondary'; label: string; url: string }
type NoticeBooking = Pick<Booking,'type_feest'|'naam_organisator'|'naam_partner1'|'naam_partner2'|'email'>
const first = (name?:string) => (name||'').trim().split(/\s+/)[0]

export function mailNoticeTargets(booking:NoticeBooking, settings:ContactSettings|null, primaryUrl:string|null, secondaryUrl:string|null, recipients:string[]):NoticeTarget[] {
  const primaryName=first(booking.naam_partner1)||first(booking.naam_organisator)
  const secondaryName=first(settings?.second_name)||first(booking.naam_partner2)
  const result:NoticeTarget[]=[]
  if(primaryUrl)result.push({id:'primary',label:primaryName||'Hoofdcontact',url:primaryUrl})
  if(secondaryUrl&&secondaryUrl!==primaryUrl)result.push({id:'secondary',label:secondaryName||'Extra contact',url:secondaryUrl})
  const has = (email?:string) => !!email && recipients.some(r=>r.toLowerCase()===email.trim().toLowerCase())
  // Prefer the actual recipient when only one address is selected; otherwise use the configured individual conversation.
  const primary=has(booking.email), secondary=has(settings?.second_email)
  const preferred=secondary&&!primary?'secondary':primary&&!secondary?'primary':settings?.preferred_channel==='whatsapp2'?'secondary':'primary'
  return result.sort((a,b)=>Number(b.id===preferred)-Number(a.id===preferred))
}

export function mailNoticeText(booking:NoticeBooking,settings:ContactSettings|null,target:NoticeTarget,recipients:string[]):string {
  const primary=first(booking.naam_partner1)||first(booking.naam_organisator)
  const second=first(booking.naam_partner2)||first(settings?.second_name)
  const plural=booking.type_feest==='Trouw'||recipients.length>1
  const name=plural&&primary&&second&&primary!==second?primary+' & '+second:target.id==='secondary'?second:primary
  const greeting=name?'Hey '+name+'! 😊':'Hey! 😊'
  const text=plural
    ? 'Ik heb jullie zonet een mailtje gestuurd. Willen jullie even controleren of jullie dit goed ontvangen hebben? Kijk eventueel ook eens bij jullie ongewenste e-mails (spam).'
    : 'Ik heb je zonet een mailtje gestuurd. Wil je even controleren of je dit goed ontvangen hebt? Kijk eventueel ook eens bij je ongewenste e-mails (spam).'
  return greeting+'\n\n'+text+'\n\nAlvast bedankt!\n\nGroetjes,\nDJ Kwinten'
}
export function mailNoticeUrl(target:NoticeTarget,message:string):string {
  return target.url+'?text='+encodeURIComponent(message)
}
