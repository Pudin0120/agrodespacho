// Transport adapter; never invoke unless the caller has reserved an authorized message.
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export function whatsappBinding(org,env){
 if(!uuid.test(org)||env.AGRODESPACHO_WHATSAPP_ENABLED!=='true')return null
 const raw=env['AGRODESPACHO_WHATSAPP_'+org.replaceAll('-','').toUpperCase()]
 if(!raw||raw.length>20000)return null
 try{
  const x=JSON.parse(raw)
  if(x.organization_id!==org||!/^v[1-9][0-9]?\.[0-9]$/.test(x.graph_version)||!/^[0-9]{5,32}$/.test(x.phone_number_id)||typeof x.access_token!=='string'||!/^[\x21-\x7e]{16,16000}$/.test(x.access_token))return null
  return {graph_version:x.graph_version,phone_number_id:x.phone_number_id,access_token:x.access_token}
 }catch{return null}
}
export function whatsappRequest(binding,message){
 if(!binding||!uuid.test(message.id)||message.channel!=='whatsapp'||!/^\+[1-9][0-9]{7,14}$/.test(message.recipient_address)||!/^[a-z0-9_]{3,100}$/.test(message.template_snapshot?.provider_name)||!/^[a-z]{2}(_[A-Z]{2})?$/.test(message.template_snapshot?.language_code)||!Array.isArray(message.parameters)||message.parameters.length!==4||message.parameters.some(x=>typeof x!=='string'||!x.length||x.length>120||/[\x00-\x1f\x7f]/.test(x)))throw Error('invalid message contract')
 return {url:'https://graph.facebook.com/'+binding.graph_version+'/'+binding.phone_number_id+'/messages',body:{messaging_product:'whatsapp',recipient_type:'individual',to:message.recipient_address.slice(1),type:'template',biz_opaque_callback_data:message.id,template:{name:message.template_snapshot.provider_name,language:{code:message.template_snapshot.language_code},components:[{type:'body',parameters:message.parameters.map(text=>({type:'text',text}))}]}}}
}
async function readBounded(response){
 const r=response.body?.getReader();if(!r)throw Error('empty')
 let total=0,body='';const decoder=new TextDecoder('utf-8',{fatal:true})
 try{for(;;){const {done,value}=await r.read();if(done)break;total+=value.byteLength;if(total>65536)throw Error('size');body+=decoder.decode(value,{stream:true})}return JSON.parse(body+decoder.decode())}finally{await r.cancel().catch(()=>{});r.releaseLock()}
}
export async function submitWhatsApp(binding,message,transport=fetch){
 let request;try{request=whatsappRequest(binding,message)}catch{return {state:'not_sent',reason:'invalid_contract'}}
 try{
  const r=await transport(request.url,{method:'POST',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000),headers:{authorization:'Bearer '+binding.access_token,'content-type':'application/json',accept:'application/json'},body:JSON.stringify(request.body)})
  if(r.status===429){await r.body?.cancel().catch(()=>{});return {state:'retryable',reason:'rate_limited'}}
  if([400,401,403,404].includes(r.status)){await r.body?.cancel().catch(()=>{});return {state:'not_sent',reason:'provider_rejected'}}
  if(!r.ok){await r.body?.cancel().catch(()=>{});return {state:'uncertain',reason:'remote_response'}}
  const x=await readBounded(r),id=x?.messages?.[0]?.id
  if(typeof id!=='string'||!/^wamid\.[A-Za-z0-9_+/=.-]{5,240}$/.test(id)||x.messages.length!==1)return {state:'uncertain',reason:'invalid_response'}
  return {state:'accepted',provider_id:id}
 }catch{return {state:'uncertain',reason:'transport_error'}}
}
