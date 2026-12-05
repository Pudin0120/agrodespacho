'use server'
import {revalidatePath} from 'next/cache'
import {supabase} from '../../../lib/supabase'
export type BatchItem={id:string;attempt_count:number}
export type BatchOutcome={id:string;status:string;code?:string;attempt_count?:number}
export type BatchResult={ok:true;results:BatchOutcome[]}|{ok:false;message:string;retryable:boolean}
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export async function runSimulationBatch(org:string,req:string,items:BatchItem[]):Promise<BatchResult>{
 if(typeof org!=='string'||typeof req!=='string'||!uuid.test(org)||!uuid.test(req)||!Array.isArray(items)||items.length<1||items.length>20||items.some(i=>!i||typeof i.id!=='string'||!uuid.test(i.id)||!Number.isInteger(i.attempt_count)||i.attempt_count<0||i.attempt_count>2)||new Set(items.map(i=>i.id.toLowerCase())).size!==items.length)return{ok:false,message:'Selección inválida.',retryable:false}
 try{
  const client=await supabase(),{data:{user},error:authError}=await client.auth.getUser()
  if(authError||!user)return{ok:false,message:'Sesión no válida.',retryable:false}
  const {data:member,error:memberError}=await client.from('memberships').select('role').eq('organization_id',org).eq('user_id',user.id).eq('active',true).maybeSingle()
  if(memberError)return{ok:false,message:'No se pudieron comprobar permisos.',retryable:true}
  if(!member||!['owner','admin','accountant'].includes(member.role))return{ok:false,message:'Acceso no autorizado.',retryable:false}
  const {data,error}=await client.rpc('fiscal_simulation_batch',{org,req,items:items.map(i=>({id:i.id,attempt_count:i.attempt_count}))})
  if(error)return{ok:false,message:['42501','22023','23505','22P02'].includes(error.code)?'La solicitud no es válida o no está autorizada.':'No se confirmó el lote. Reintenta la misma solicitud.',retryable:!['42501','22023','23505','22P02'].includes(error.code)}
  if(data?.id!==req||!Array.isArray(data.results)||data.results.length!==items.length||data.results.some((r:BatchOutcome,i:number)=>r.id!==items[i].id.toLowerCase()||typeof r.status!=='string'))return{ok:false,message:'Respuesta no confirmada. Reintenta el mismo lote.',retryable:true}
  revalidatePath('/finance/documents/simulation');revalidatePath('/finance/documents/simulation/worklist')
  return{ok:true,results:data.results}
 }catch{return{ok:false,message:'No se confirmó el lote. Reintenta la misma solicitud.',retryable:true}}
}
