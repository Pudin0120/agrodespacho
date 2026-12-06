import {createHmac,timingSafeEqual} from 'node:crypto'
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const digit=/^[0-9]{5,32}$/
export function webhookBinding(org,env){
 if(!uuid.test(org))return null
 const raw=env['AGRODESPACHO_WHATSAPP_WEBHOOK_'+org.replaceAll('-','').toUpperCase()]
 if(!raw||raw.length>8192)return null
 try{
  const x=JSON.parse(raw)
  if(x.organization_id!==org||typeof x.phone_number_id!=='string'||!digit.test(x.phone_number_id)||typeof x.app_secret!=='string'||x.app_secret.length<16||x.app_secret.length>512||typeof x.verify_token!=='string'||x.verify_token.length<16||x.verify_token.length>512)return null
  return {phone_number_id:x.phone_number_id,app_secret:x.app_secret,verify_token:x.verify_token}
 }catch{return null}
}
export function equalSecret(a,b){
 if(typeof a!=='string'||typeof b!=='string'||a.length>1024||b.length>1024)return false
 const x=Buffer.from(a),y=Buffer.from(b)
 return x.length===y.length&&timingSafeEqual(x,y)
}
export function validWebhookSignature(raw,signature,secret){
 if(typeof signature!=='string'||!/^sha256=[a-f0-9]{64}$/.test(signature))return false
 const expected=createHmac('sha256',secret).update(raw).digest('hex')
 return equalSecret(signature,'sha256='+expected)
}
export function parseWhatsAppReceipts(raw,phoneNumberId){
 const x=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(raw))
 if(x?.object!=='whatsapp_business_account'||!Array.isArray(x.entry)||x.entry.length>100)throw Error('invalid envelope')
 const results=[]
 for(const entry of x.entry){
  if(!Array.isArray(entry?.changes)||entry.changes.length>100)throw Error('invalid changes')
  for(const change of entry.changes){
   if(change?.field!=='messages'||change?.value?.messaging_product!=='whatsapp'||change?.value?.metadata?.phone_number_id!==phoneNumberId)continue
   const rows=change.value.statuses
   if(rows===undefined)continue // Incoming messages are not stored.
   if(!Array.isArray(rows)||rows.length>100)throw Error('invalid statuses')
   for(const s of rows){
    if(!['sent','delivered','read','failed'].includes(s?.status)||typeof s.id!=='string'||!/^wamid\.[A-Za-z0-9_+/=.-]{5,240}$/.test(s.id)||typeof s.recipient_id!=='string'||!/^[1-9][0-9]{7,14}$/.test(s.recipient_id)||typeof s.timestamp!=='string'||!/^[0-9]{10}$/.test(s.timestamp))continue
    const callback=typeof s.biz_opaque_callback_data==='string'&&uuid.test(s.biz_opaque_callback_data)?s.biz_opaque_callback_data:null
    results.push({callback_key:callback,provider_value:s.id,recipient:s.recipient_id,provider_state:s.status,provider_time:new Date(Number(s.timestamp)*1000).toISOString()})
    if(results.length>200)throw Error('too many receipts')
   }
  }
 }
 return results
}
