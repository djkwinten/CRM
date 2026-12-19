import assert from 'node:assert/strict'
import { mailNoticeTargets, mailNoticeText, mailNoticeUrl } from '../src/lib/whatsappMailNotice'
const booking={type_feest:'Trouw',naam_organisator:'Laura Janssens',naam_partner1:'Laura Janssens',naam_partner2:'Dieter Peeters',email:'laura@example.com'}
const settings={second_name:'Dieter',second_email:'dieter@example.com',second_phone:'0499999999',whatsapp_group:'',preferred_channel:'whatsapp2',auto_mail:'both'}
const first='https://wa.me/32470000000',second='https://wa.me/32499999999'
assert.equal(mailNoticeTargets(booking,settings,first,second,[booking.email])[0].id,'primary')
const target=mailNoticeTargets(booking,settings,first,second,[booking.email,settings.second_email])[0]
assert.equal(target.id,'secondary')
const message=mailNoticeText(booking,settings,target,[booking.email,settings.second_email])
assert.match(message,/Hey Laura & Dieter!/)
assert.match(message,/jullie zonet/)
assert.equal(new URL(mailNoticeUrl(target,message)).searchParams.get('text'),message)
assert.match(mailNoticeText({...booking,type_feest:'Verjaardag'},null,{id:'primary',label:'Laura',url:first},[booking.email]),/Ik heb je zonet/)
assert.equal(mailNoticeTargets(booking,settings,null,null,[booking.email]).length,0)
assert.equal(mailNoticeTargets(booking,settings,first,first,[booking.email]).length,1)
console.log('WhatsApp follow-up selection, singular/plural and URL encoding passed')
