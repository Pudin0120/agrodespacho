'use server'
import { revalidatePath } from 'next/cache'
import { supabase } from '../../lib/supabase'
export type FinanceResult={ok:true;id:string}|{ok:false;message:string;retryable:boolean}
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const allowed=new Set(['transport.create','transport.authorize','transport.calculate','transport.approve','transport.cancel','transport.advance','transport.pay','transport.refund'])
const messages:Record<string,string>={
 'independent authorization required':'Otro usuario financiero debe autorizar el acuerdo.',
 'independent approval required':'Otro usuario financiero debe aprobar la liquidación.',
 'invalid freight beneficiary':'El beneficiario debe ser el conductor asignado, el propietario del vehículo o un transportador.',
 'invalid unloading beneficiary':'El beneficiario debe estar registrado como descargador.',
 'mixed presentation units require a weight or trip rate':'La carga mezcla unidades. Usa una tarifa por peso o viaje.',
 'actual unloaded weight not captured':'No hay peso real descargado. Usa la base despachada o una unidad compatible.',
 'advance exceeds authorized balance':'El anticipo supera el saldo autorizado o el estado no lo permite.',
 'payment exceeds approved balance':'El pago supera el saldo aprobado o aún no existe liquidación aprobada.',
 'refund exceeds recoverable amount':'El reintegro supera el valor por recuperar.',
 'completed dispatch and authorized contract required':'Se requiere un despacho terminado y un acuerdo autorizado.',
 'contract cannot be authorized':'El acuerdo no se puede autorizar en su estado actual.',
 'negative settlement':'Los descuentos no pueden superar el importe base.',
 'invalid adjustment direction':'Revisa el signo del concepto de ajuste.',
 'payment date cannot be in the future':'La fecha del movimiento no puede estar en el futuro.',
 'idempotency key conflict':'La solicitud ya existe con otros datos.'
}
export async function financeOperation(org:string,req:string,act:string,p:Record<string,unknown>):Promise<FinanceResult>{
 if(!uuid.test(org)||!uuid.test(req)||!allowed.has(act)||!p||typeof p!=='object'||Array.isArray(p)||JSON.stringify(p).length>60000)return{ok:false,message:'Solicitud inválida.',retryable:false}
 try{
  const client=await supabase()
  const {data:{user},error:authError}=await client.auth.getUser()
  if(authError||!user)return{ok:false,message:'Sesión no válida.',retryable:false}
  const {data:member,error:membershipError}=await client.from('memberships').select('role').eq('organization_id',org).eq('user_id',user.id).eq('active',true).maybeSingle()
  if(membershipError)return{ok:false,message:'No se pudieron verificar permisos.',retryable:true}
  if(!member||!['owner','admin','accountant'].includes(member.role))return{ok:false,message:'Acceso financiero no autorizado.',retryable:false}
  const {data,error}=await client.rpc('finance_command',{org,req,act,p})
  if(error){
   const message=messages[error.message]
   if(message)return{ok:false,message,retryable:false}
   if(['42501','23505','23503','23514','23502','22023','22P02','P0001','P0002','22003'].includes(error.code))return{ok:false,message:error.code==='23505'?'Acuerdo, referencia de pago o solicitud duplicada.':'La operación no cumple las condiciones financieras.',retryable:false}
   return{ok:false,message:'No se confirmó el resultado. Reintenta la misma solicitud.',retryable:true}
  }
  if(!data||typeof data.id!=='string')return{ok:false,message:'Respuesta no confirmada.',retryable:true}
  revalidatePath('/finance');return{ok:true,id:data.id}
 }catch{return{ok:false,message:'Error de conexión. Reintenta sin modificar los datos.',retryable:true}}
}
