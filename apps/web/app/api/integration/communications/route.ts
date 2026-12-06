import {supabase} from '../../../../lib/supabase'
import {sameOrigin} from '../../../../lib/request-origin'
import {communicationServer} from '../../../../lib/communication-server'
import {submitWhatsApp} from '../../../../lib/whatsapp-adapter.mjs'
export const runtime='nodejs'
export const dynamic='force-dynamic'
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}
const reply=(data:Record<string,unknown>,status=200)=>Response.json(data,{status,headers})
async function readRequest(request:Request){
 if(!/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type')??'')||!request.body)throw Error('invalid content')
 const reader=request.body.getReader();const decoder=new TextDecoder('utf-8',{fatal:true});let raw='',size=0
 try{for(;;){const {value,done}=await reader.read();if(done)break;size+=value.byteLength;if(size>2048)throw Error('too large');raw+=decoder.decode(value,{stream:true})}return JSON.parse(raw+decoder.decode())}
 finally{await reader.cancel().catch(()=>{});reader.releaseLock()}
}
export async function POST(request:Request){
 if(!sameOrigin(request))return reply({ok:false,message:'Origen no autorizado.'},403)
 let p
 try{p=await readRequest(request)}catch{return reply({ok:false,message:'Solicitud inválida.'},400)}
 if(!p||typeof p!=='object'||Array.isArray(p)||Object.keys(p).some(k=>!['org','id','req','action','confirm'].includes(k))||!['org','id','req'].every(k=>typeof p[k]==='string'&&uuid.test(p[k]))||!['send','expire'].includes(p.action)||p.confirm!==true)return reply({ok:false,message:'Solicitud inválida.'},400)
 try{
  const client=await supabase(),{data:{user},error:authError}=await client.auth.getUser()
  if(authError||!user)return reply({ok:false,message:'Sesión no válida.'},401)
  const {data:member,error}=await client.from('memberships').select('role').eq('organization_id',p.org).eq('user_id',user.id).eq('active',true).in('role',['owner','admin']).maybeSingle()
  if(error||!member)return reply({ok:false,message:'No autorizado.'},403)
  const server=communicationServer(p.org)
  if(!server)return reply({ok:false,message:'Adaptador no habilitado o sin configuración.'},503)
  if(p.action==='expire'){
   const expired=await server.client.rpc('communication_expire_whatsapp',{org:p.org,actor:user.id,attempt_key:p.id})
   if(expired.error)return reply({ok:false,message:'No se puede conciliar la reserva todavía.'},409)
   return reply({ok:true,state:'uncertain',message:'Reserva conciliada como incierta. No reenviar; verifica el proveedor.'})
  }
  const claim=await server.client.rpc('communication_reserve_whatsapp',{org:p.org,actor:user.id,message_key:p.id,req:p.req})
  if(claim.error||!claim.data)return reply({ok:false,message:'No se confirmó una reserva elegible. Comprueba consentimiento, estado y plazo.'},409)
  const a=claim.data
  if(a.state==='existing')return reply({ok:true,state:a.outcome,message:'Solicitud previamente registrada. No se hizo otro envío.'})
  if(a.state!=='reserved'||typeof a.attempt_id!=='string'||!uuid.test(a.attempt_id))return reply({ok:false,message:'Reserva incierta; consulta el historial. No reenviar.'},409)
  const result=await submitWhatsApp(server.binding,a.message)
  const completed=await server.client.rpc('communication_complete_whatsapp',{org:p.org,attempt_key:a.attempt_id,outcome:result.state,reason_value:result.state==='accepted'?null:result.reason,provider_value:result.state==='accepted'?result.provider_id:null})
  if(completed.error)return reply({ok:false,state:'uncertain',message:'No se confirmó el registro del resultado. Consulta la reserva; no reenviar.'},409)
  const message=result.state==='accepted'?'El proveedor aceptó la solicitud. Entrega no confirmada.':result.state==='retryable'?'El proveedor limitó la solicitud. Consulta el plazo y los intentos restantes.':result.state==='not_sent'?'El proveedor rechazó la solicitud o no se transmitió.': 'Resultado incierto. No reenviar; verifica el proveedor.'
  return reply({ok:true,state:result.state,message})
 }catch{return reply({ok:false,state:'uncertain',message:'No se pudo confirmar el resultado. Consulta el historial antes de cualquier acción.'},503)}
}
