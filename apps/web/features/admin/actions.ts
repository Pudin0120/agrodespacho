'use server'
import {revalidatePath} from 'next/cache'
import {supabase} from '../../lib/supabase'
type Result={ok:true;id:string}|{ok:false;message:string;retryable:boolean}
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const acts=new Set(['invite.create','invite.revoke','member.change','branch.create','branch.change','organization.rename','preferences.set'])
const errors:Record<string,string>={'last active owner required':'Debe permanecer un propietario activo.','existing membership requires explicit management':'El usuario ya tiene una vinculación. Adminístrala desde Miembros.','active member quota reached':'Se alcanzó el límite de miembros activos.','active branch quota reached':'Se alcanzó el límite de sucursales activas.','pending invitation quota reached':'Se alcanzó el límite de invitaciones pendientes.','branch has active operations':'La sucursal conserva existencias, compras, despachos o cuentas de caja activos.','active invitation already exists':'Ya hay una invitación vigente para ese correo.','branch name already exists':'Ya existe una sucursal con ese nombre.','invalid membership change':'No puedes modificar tu propia vinculación o el cambio no es válido.'}
export async function adminOperation(org:string,req:string,act:string,p:Record<string,unknown>):Promise<Result>{
 if(!uuid.test(org)||!uuid.test(req)||!acts.has(act)||!p||Array.isArray(p)||typeof p!=='object'||JSON.stringify(p).length>8192)return {ok:false,message:'Solicitud no válida.',retryable:false}
 try{
  const client=await supabase(),{data:{user},error:authError}=await client.auth.getUser()
  if(authError||!user)return {ok:false,message:'Inicia sesión nuevamente.',retryable:true}
  const {data,error}=await client.rpc('admin_command',{org,req,act,p})
  if(error){if(error.code==='42501')return {ok:false,message:'No tienes autorización para esta operación.',retryable:false};if(['P0001','P0002','23505','23514','23503','23502','22023','22P02'].includes(error.code))return {ok:false,message:errors[error.message]??'El servidor rechazó la solicitud. Revisa los datos y el estado actual.',retryable:false};return {ok:false,message:'Resultado no confirmado. Reintenta la misma solicitud.',retryable:true}}
  if(typeof data?.id!=='string')return {ok:false,message:'Resultado no confirmado.',retryable:true}
  revalidatePath('/admin');revalidatePath('/');revalidatePath('/operations');return {ok:true,id:data.id}
 }catch{return {ok:false,message:'Resultado no confirmado. Reintenta la misma solicitud.',retryable:true}}
}
export async function acceptInvitation(token:string):Promise<Result>{
 if(!/^[0-9a-f]{64}$/.test(token))return {ok:false,message:'Código de invitación no válido.',retryable:false}
 try{
 const client=await supabase(),{data:{user}}=await client.auth.getUser()
 if(!user)return {ok:false,message:'Inicia sesión con el correo invitado.',retryable:true}
 const {data,error}=await client.rpc('accept_invitation',{token})
 if(error||typeof data?.id!=='string')return {ok:false,message:'No se pudo aceptar la invitación. Verifica el correo confirmado, la vigencia y el estado de la invitación.',retryable:!error||!['42501','P0001','23505'].includes(error.code)}
 revalidatePath('/');revalidatePath('/admin');return {ok:true,id:data.id}
 }catch{return {ok:false,message:'No se confirmó la aceptación. Puedes reintentar.',retryable:true}}
}
