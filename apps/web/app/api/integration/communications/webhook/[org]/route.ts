import {communicationDb} from '../../../../../../lib/communication-server'
import {webhookBinding,equalSecret,validWebhookSignature,parseWhatsAppReceipts} from '../../../../../../lib/whatsapp-webhook.mjs'
export const runtime='nodejs'
export const dynamic='force-dynamic'
type Context={params:Promise<{org:string}>}
const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}
const answer=(status:number)=>new Response(null,{status,headers})
async function body(request:Request){
 if(!request.body)throw Error('missing')
 const reader=request.body.getReader();let size=0;const parts:Uint8Array[]=[]
 try{for(;;){const {value,done}=await reader.read();if(done)break;size+=value.byteLength;if(size>262144)throw Error('oversize');parts.push(value)}return Buffer.concat(parts)}
 finally{await reader.cancel().catch(()=>{});reader.releaseLock()}
}
export async function GET(request:Request,context:Context){
 const {org}=await context.params,binding=webhookBinding(org,process.env)
 if(!binding)return answer(404)
 const p=new URL(request.url).searchParams,challenge=p.get('hub.challenge')
 if(p.get('hub.mode')!=='subscribe'||!equalSecret(p.get('hub.verify_token'),binding.verify_token)||!challenge||!/^\d{1,100}$/.test(challenge))return answer(403)
 return new Response(challenge,{status:200,headers:{...headers,'Content-Type':'text/plain; charset=utf-8'}})
}
export async function POST(request:Request,context:Context){
 const {org}=await context.params,binding=webhookBinding(org,process.env)
 if(!binding)return answer(404)
 let raw:Uint8Array
 try{raw=await body(request)}catch{return answer(413)}
 if(!validWebhookSignature(raw,request.headers.get('x-hub-signature-256'),binding.app_secret))return answer(403)
 let rows
 try{rows=parseWhatsAppReceipts(raw,binding.phone_number_id)}catch{return answer(400)}
 if(!rows.length)return answer(200)
 const client=communicationDb()
 if(!client)return answer(503)
 try{
  for(const row of rows){
   const {data,error}=await client.rpc('communication_record_whatsapp_receipt',{org,...row})
   if(error||!data||data.state==='pending')return answer(503)
  }
  return answer(200)
 }catch{return answer(503)}
}
