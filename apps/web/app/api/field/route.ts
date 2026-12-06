import {sameOrigin} from '../../../lib/request-origin'
import {NextResponse} from 'next/server'
import {supabase} from '../../../lib/supabase'
export const dynamic='force-dynamic'
export const runtime='nodejs'
const headers={'Cache-Control':'private, no-store, max-age=0','X-Content-Type-Options':'nosniff'}
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers})
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v)
const decimal=(v:unknown):v is string=>typeof v==='string'&&/^[0-9]{1,9}(\.[0-9]{1,3})?$/.test(v)
const forbidden=()=>reply({ok:false,code:'permission',message:'Sesión o permisos no válidos. Ingresa con la cuenta que preparó la entrega.'},403)
export async function GET(request:Request){
 try{
  const org=new URL(request.url).searchParams.get('org')
  if(!uuid(org))return reply({ok:false,message:'Empresa no válida.'},400)
  const client=await supabase(),{data:{user},error}=await client.auth.getUser()
  if(error||!user)return forbidden()
  const commercial=new URL(request.url).searchParams.get('context')==='dispatch'
  const {data,error:rpcError}=await client.rpc(commercial?'field_dispatch_context':'field_context',{org})
  if(rpcError)return rpcError.code==='42501'?forbidden():reply({ok:false,message:'No se confirmó la consulta.'},503)
  return reply({ok:true,snapshot:data})
 }catch{return reply({ok:false,message:'No se pudo consultar el servidor.'},503)}
}
export async function POST(request:Request){
 try{
  if(!sameOrigin(request))return reply({ok:false,code:'origin',message:'Origen de solicitud no permitido.'},403)
  if(!request.headers.get('content-type')?.startsWith('application/json'))return reply({ok:false,message:'Formato inválido.'},415)
  const length=Number(request.headers.get('content-length'))
  if(!Number.isSafeInteger(length)||length<1||length>100000)return reply({ok:false,message:'Solicitud demasiado grande o sin longitud.'},413)
  if(!request.body)return reply({ok:false,message:'Solicitud vacía.'},400)
  const reader=request.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true})
  let raw='',received=0
  try{for(;;){const {value,done}=await reader.read();if(done)break;received+=value.byteLength;if(received>100000)return reply({ok:false,message:'Solicitud demasiado grande.'},413);raw+=decoder.decode(value,{stream:true})}raw+=decoder.decode()}
  catch{return reply({ok:false,message:'Cuerpo inválido.'},400)}
  finally{await reader.cancel().catch(()=>{});reader.releaseLock()}
  if(received!==length)return reply({ok:false,message:'Longitud inconsistente.'},400)
  let p
  try{p=JSON.parse(raw)}catch{return reply({ok:false,message:'JSON inválido.'},400)}
  if(p?.action!=='reconcile_batch'&&received>16384)return reply({ok:false,message:'Solicitud demasiado grande.'},413)
  if(!p||!uuid(p.org)||!uuid(p.actor)||!uuid(p.req)||!['receipt','submit','photo_receipt','dispatch_receipt','dispatch_submit','reconcile_batch'].includes(p.action)||(['receipt','submit'].includes(p.action)&&!uuid(p.item_id)))return reply({ok:false,message:'Solicitud inválida.'},400)
  const client=await supabase(),{data:{user},error}=await client.auth.getUser()
  if(error||!user||user.id!==p.actor)return forbidden()
  if(p.action==='reconcile_batch'){
   if(!Array.isArray(p.requests)||p.requests.length<1||p.requests.length>25||Object.keys(p).some(k=>!['org','actor','req','action','requests'].includes(k)))return reply({ok:false,message:'Lote de consulta inválido.'},400)
   const {data,error}=await client.rpc('field_reconcile_batch',{org:p.org,expected_actor:p.actor,requests:p.requests})
   if(error)return error.code==='42501'?forbidden():reply({ok:false,code:error.code==='22023'?'invalid':'uncertain',message:'No se confirmó la conciliación. Conserva los pendientes.'},error.code==='22023'?400:503)
   if(data?.version!==1||!Array.isArray(data.results)||data.results.length!==p.requests.length)return reply({ok:false,code:'uncertain',message:'Confirmación incompleta.'},503)
   return reply({ok:true,results:data.results})
  }
  if(p.action==='dispatch_receipt'||p.action==='dispatch_submit'){
   if(!p.payload||typeof p.payload!=='object'||Array.isArray(p.payload))return reply({ok:false,message:'Borrador de despacho inválido.'},400)
   const {data,error:dispatchError}=await client.rpc('field_dispatch_command',{org:p.org,req:p.req,expected_actor:p.actor,p:p.payload,receipt_only:p.action==='dispatch_receipt'})
   if(dispatchError){
    if(dispatchError.code==='42501')return forbidden()
    if(dispatchError.code==='23505')return reply({ok:false,code:'key_conflict',message:'La solicitud no coincide con la registrada. Conserva el borrador.'},409)
    if(['P0002','P0001','23514','23502','22023','22P02','22007','22008'].includes(dispatchError.code))return reply({ok:false,code:'conflict',message:dispatchError.message==='field dispatch catalog changed'?'Cambió un destino, conductor o vehículo. Actualiza la lista y revisa el borrador.':'El servidor rechazó el despacho. Revisa existencias, pedidos, fechas y recursos en el ERP.'},409)
    return reply({ok:false,code:'uncertain',message:'Resultado no confirmado. Consulta la solicitud antes de reenviar.'},503)
   }
   if(data?.status==='committed'&&uuid(data.id))return reply({ok:true,status:'committed',id:data.id})
   if(p.action==='dispatch_receipt'&&data?.status==='unknown')return reply({ok:true,status:'unknown'})
   return reply({ok:false,code:'uncertain',message:'Confirmación no disponible.'},503)
  }
  if(p.action==='photo_receipt'){
   if(!uuid(p.dispatch_id)||!['dispatch_photo','delivery_proof'].includes(p.category)||typeof p.sha256!=='string'||!/^[0-9a-f]{64}$/.test(p.sha256)||!Number.isInteger(p.size)||p.size<4||p.size>1048576||typeof p.captured_on!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(p.captured_on))return reply({ok:false,message:'Fotografía inválida.'},400)
   const {data,error:receiptError}=await client.rpc('field_photo_receipt',{org:p.org,req:p.req,expected_actor:p.actor,target:p.dispatch_id,category_value:p.category,sha:p.sha256,byte_count:p.size,captured:p.captured_on})
   if(receiptError)return receiptError.code==='42501'?forbidden():reply({ok:false,code:receiptError.code==='23505'?'conflict':'uncertain',message:'No se pudo confirmar el expediente fotográfico.'},receiptError.code==='23505'?409:503)
   if(!['unknown','reserved','expired','committed'].includes(data?.status))return reply({ok:false,message:'Confirmación no disponible.'},503)
   return reply({ok:true,status:data.status,id:data.id,review_status:data.review_status})
  }
  const receipt=async()=>client.rpc('field_receipt',{org:p.org,req:p.req,expected_actor:p.actor,item_key:p.item_id})
  // Reconcile a possibly committed request before another write.
  const existing=await receipt()
  if(existing.error)return existing.error.code==='42501'?forbidden():reply({ok:false,code:existing.error.code==='23505'?'conflict':'uncertain',message:'No se pudo verificar la solicitud.'},existing.error.code==='23505'?409:503)
  if(p.action==='receipt')return existing.data?.status==='committed'?reply({ok:true,status:'committed',id:existing.data.id}):reply({ok:true,status:'unknown'})
  // A submission replay must still match the original payload; only receipt is a read-only confirmation.
  if(!uuid(p.dispatch_id)||![p.quantity,p.accepted_qty,p.rejected_qty,p.missing_qty].every(decimal)||typeof p.receiver_name!=='string'||p.receiver_name.trim().length<1||p.receiver_name.trim().length>150||typeof p.notes!=='string'||p.notes.length>1000)return reply({ok:false,code:'invalid',message:'Revisa las cantidades, receptor y observaciones.'},400)
  const {data,error:submitError}=await client.rpc('field_delivery',{org:p.org,req:p.req,expected_actor:p.actor,expected_quantity:p.quantity,p:{id:p.dispatch_id,item_id:p.item_id,accepted_qty:p.accepted_qty,rejected_qty:p.rejected_qty,missing_qty:p.missing_qty,receiver_name:p.receiver_name.trim(),notes:p.notes.trim()||null}})
  if(submitError){
   if(submitError.code==='42501')return forbidden()
   if(['23505','P0002','P0001','23514','23502','22023','22P02'].includes(submitError.code))return reply({ok:false,code:'conflict',message:'El servidor rechazó el registro. Verifica el estado actual y las cantidades antes de continuar.'},409)
   return reply({ok:false,code:'uncertain',message:'No se confirmó el resultado. Conserva la solicitud y consulta su estado.'},503)
  }
  if(typeof data?.id!=='string')return reply({ok:false,code:'uncertain',message:'Resultado no confirmado.'},503)
  return reply({ok:true,status:'committed',id:data.id})
 }catch{return reply({ok:false,code:'uncertain',message:'No se confirmó la operación. Consulta su estado antes de reenviar.'},503)}
}
