import 'server-only'
import {revalidatePath} from 'next/cache'
import {supabase} from './supabase'
export type MutationResult={ok:true;id:string}|{ok:false;message:string;retryable:boolean}
type Client=Awaited<ReturnType<typeof supabase>>
type RpcError={code:string;message:string}
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const validUuid=(v:unknown):v is string=>typeof v==='string'&&uuid.test(v)
const uncertain:MutationResult={ok:false,message:'No se pudo confirmar el resultado. Reintenta la misma solicitud.',retryable:true}
export type CommandReceipt={status:'confirmed';request_id:string;action:string;result_id:string|null;recorded_at:string}|{status:'not_confirmed'|'conflict'}
export async function lookupCommandReceipt(client:Client,org:string,req:string,match?:{act:string;p:Record<string,unknown>}):Promise<CommandReceipt|null>{
 try{
  const {data,error}=await client.rpc('command_receipt',{org,req,...(match?{act:match.act,p:match.p}:{})})
  if(error||!data)return null
  if(data.status==='not_confirmed'||data.status==='conflict')return{status:data.status}
  if(data.status==='confirmed'&&data.request_id===req.toLowerCase()&&typeof data.action==='string'&&(typeof data.result_id==='string'||data.result_id===null)&&typeof data.recorded_at==='string')return data as CommandReceipt
  return null
 }catch{return null}
}
type Options={org:string;req:string;act:string;payload:Record<string,unknown>;maxBytes:number;roles:string[];invoke:(client:Client,p:Record<string,unknown>)=>PromiseLike<{data:any;error:RpcError|null}>;classify:(error:RpcError)=>MutationResult;paths:string[]}
export async function executeMutation(o:Options):Promise<MutationResult>{
 if(!validUuid(o.org)||!validUuid(o.req)||typeof o.act!=='string'||!o.roles.length||!o.payload||typeof o.payload!=='object'||Array.isArray(o.payload))return{ok:false,message:'Solicitud inválida.',retryable:false}
 let payload:Record<string,unknown>
 try{const encoded=JSON.stringify(o.payload);if(new TextEncoder().encode(encoded).length>o.maxBytes)return{ok:false,message:'Solicitud demasiado grande.',retryable:false};payload=JSON.parse(encoded);if(!payload||typeof payload!=='object'||Array.isArray(payload))throw Error('invalid payload')}catch{return{ok:false,message:'Datos de solicitud inválidos.',retryable:false}}
 const refresh=(id:string):MutationResult=>{
  // Cache invalidation must never turn a committed operation into a reported failure.
  for(const path of new Set(o.paths)){try{revalidatePath(path)}catch{/* subsequent navigation fetches dynamic data */}}
  return{ok:true,id}
 }
 try{
  const client=await supabase(),{data:{user},error:authError}=await client.auth.getUser()
  if(authError||!user)return{ok:false,message:'Sesión no válida. Ingresa nuevamente.',retryable:false}
  const {data:member,error:membershipError}=await client.from('memberships').select('role').eq('organization_id',o.org).eq('user_id',user.id).eq('active',true).maybeSingle()
  if(membershipError)return{ok:false,message:'No se pudieron verificar permisos.',retryable:true}
  if(!member||!o.roles.includes(member.role))return{ok:false,message:'No tienes permiso para esta operación.',retryable:false}
  const recover=async():Promise<MutationResult>=>{
   const receipt=await lookupCommandReceipt(client,o.org,o.req,{act:o.act,p:payload})
   if(receipt?.status==='confirmed'&&receipt.result_id!==null)return refresh(receipt.result_id)
   if(receipt?.status==='conflict')return{ok:false,message:'La solicitud ya existe con información diferente.',retryable:false}
   return uncertain
  }
  try{
   const {data,error}=await o.invoke(client,payload)
   if(error){const classified=o.classify(error);return classified.ok||!classified.retryable?classified:await recover()}
   if(!data||typeof data.id!=='string')return await recover()
   return refresh(data.id)
  }catch{return await recover()}
 }catch{return uncertain}
}
