'use server'
import { revalidatePath } from 'next/cache'
import { supabase } from '../../lib/supabase'
export type CommandResult={ok:true;id:string}|{ok:false;message:string;retryable:boolean}
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const roles:Record<string,string[]>={}
for(const action of ['purchase.create','purchase.close','purchase.cancel','sale.create','sale.close','sale.cancel']) roles[action]=['owner','admin','commercial']
for(const action of ['dispatch.create','dispatch.depart','dispatch.cancel','dispatch.deliver']) roles[action]=['owner','admin','logistics']
const maintenanceActions=new Set(['party.edit','party.status','driver.status','vehicle.edit','presentation.status'])
for(const a of ['party.edit','party.status'])roles[a]=['owner','admin']
for(const a of ['driver.status','vehicle.edit'])roles[a]=['owner','admin','logistics']
roles['presentation.status']=['owner','admin','commercial']
const catalogActions=new Set(['party.create','party.add_role','driver.configure','vehicle.create','presentation.create'])
for(const a of ['party.create','party.add_role'])roles[a]=['owner','admin','commercial','logistics']
for(const a of ['driver.configure','vehicle.create'])roles[a]=['owner','admin','logistics']
roles['presentation.create']=['owner','admin','commercial']
const sipsaActions=new Set(['sipsa.import','sipsa.approve','sipsa.reject','sipsa.map'])
roles['sipsa.import']=['owner','admin','commercial']
for(const a of ['sipsa.approve','sipsa.reject'])roles[a]=['owner','admin','accountant']
roles['sipsa.map']=['owner','admin']
roles['price.record']=['owner','admin','commercial']
roles['stock.receive']=['owner','admin','commercial','logistics']
const messages:Record<string,string>={
 'independent review required':'La revisión debe realizarla otra persona autorizada.',
 'approved source required':'Selecciona una observación publicada.',
 'invalid SIPSA date':'La fecha debe corresponder a un día histórico válido.',
 'invalid SIPSA decimal':'Comprueba el valor decimal en COP/kg.',
 'catalog revision conflict':'Otro usuario modificó este registro. Actualiza la página antes de volver a editar.',
 'catalog has active operations':'El registro tiene operaciones activas, existencias o saldos pendientes. Resuélvelos primero.',
 'driver license or party unavailable':'El conductor necesita un tercero activo y una licencia vigente.',
 'immutable party identity':'Los identificadores originales no se pueden modificar aquí.',
 'immutable vehicle plate':'La placa original no se modifica aquí.',
 'invalid catalog field':'Revisa la longitud y el formato de los datos.',
 'invalid party roles':'Selecciona al menos un rol válido.',
 'invalid party identity':'Comprueba el tipo de persona y el documento.',
 'invalid driver license':'Selecciona una categoría de licencia y su vencimiento.',
 'invalid vehicle capacity or plate':'Verifica la placa y capacidad del vehículo.',
 'invalid vehicle owner':'Selecciona un propietario activo registrado.',
 'invalid nominal weight':'Comprueba el peso nominal de la presentación.',
 'invalid price observation':'Verifica la fecha, el mercado, la fuente y el valor decimal.',
 'positive observation required':'El precio observado debe ser positivo.',
 'invalid active product presentation':'Selecciona un producto y presentación activos que coincidan.',
 'receipt exceeds purchase':'La recepción supera la cantidad contratada.',
 'purchase has pending quantities':'La compra tiene cantidades pendientes de recibir.',
 'purchase already received':'La compra ya recibió mercancía.',
 'sale has pending quantities':'La venta tiene cantidades pendientes de despachar.',
 'sale has undelivered or unresolved quantities':'Existen entregas pendientes o diferencias sin resolver.',
 'sale has allocations':'La venta tiene reservas o cantidades despachadas.',
 'sale is not open':'La venta no está abierta.',
 'purchase is not open':'La compra no está abierta.',
 'invalid supplier':'Selecciona un proveedor o productor activo.',
 'invalid customer':'Selecciona un cliente activo.',
 'invalid branch':'La sucursal no está activa.',
 'invalid quantity':'Revisa la cantidad y precisión de la unidad.',
 'invalid price':'Revisa el valor monetario.',
 'price inconsistent with pricing mode':'El precio fijo requiere un valor; el abierto no admite un valor definitivo.',
 'vehicle capacity is required':'El vehículo debe tener una capacidad definida.',
 'vehicle capacity exceeded':'La carga supera la capacidad del vehículo.',
 'insufficient available stock':'No hay existencias libres suficientes.',
 'allocation would strand quantity or weight':'La asignación dejaría cantidad sin peso o peso sin cantidad.',
 'allocation exceeds order':'La cantidad supera el saldo pendiente.',
 'lot does not match order or branch':'El lote no coincide con la sucursal, producto o presentación.',
 'sale is not open for this customer':'El pedido no corresponde al cliente o está cerrado.',
 'dispatch must be reserved':'El despacho no está reservado.',
 'dispatch must be in transit':'El despacho no está en tránsito.',
 'delivery quantities must reconcile':'Aceptado + rechazado + faltante debe coincidir con lo despachado.',
 'driver unavailable':'El conductor no está disponible o tiene licencia vencida.',
 'vehicle unavailable or capacity changed':'El vehículo no está disponible o cambió su capacidad.',
 'cancellation reason required':'Indica el motivo de cancelación.',
 'idempotency key conflict':'La solicitud ya existe con información diferente.'
}
export async function runOperation(org:string,req:string,act:string,payload:Record<string,unknown>):Promise<CommandResult>{
 if(!uuid.test(org)||!uuid.test(req)||!payload||Array.isArray(payload)||typeof payload!=='object'||JSON.stringify(payload).length>240000) return {ok:false,message:'Solicitud inválida.',retryable:false}
 const allowed=Object.hasOwn(roles,act)?roles[act]:[]
 if(!allowed.length)return {ok:false,message:'Operación no admitida.',retryable:false}
 try{
  const client=await supabase()
  const {data:{user},error:authError}=await client.auth.getUser()
  if(authError||!user)return {ok:false,message:'Sesión no válida. Ingresa nuevamente.',retryable:false}
  const {data:member,error:membershipError}=await client.from('memberships').select('role').eq('organization_id',org).eq('user_id',user.id).eq('active',true).maybeSingle()
  if(membershipError)return {ok:false,message:'No fue posible verificar los permisos.',retryable:true}
  if(!member||!allowed.includes(member.role))return {ok:false,message:'No tienes permiso para esta operación.',retryable:false}
  const {data,error}=sipsaActions.has(act)?await client.rpc('sipsa_command',{org,req,act,p:payload}):maintenanceActions.has(act)?await client.rpc('catalog_maintain',{org,req,act,p:payload}):catalogActions.has(act)?await client.rpc('catalog_command',{org,req,act,p:payload}):act==='price.record'?await client.rpc('price_record',{org,req,p:payload}):await client.rpc('execute_operation',{org,req,act,p:payload})
  if(error){
   if(error.code==='42501')return {ok:false,message:'Operación no autorizada.',retryable:false}
   if(error.code==='23505')return {ok:false,message:messages[error.message]||'Registro duplicado o conductor/vehículo ya asignado.',retryable:false}
   if(error.code==='23503'||error.code==='P0002')return {ok:false,message:'Un registro relacionado ya no está disponible.',retryable:false}
   if(['23514','23502','22P02','22023','P0001'].includes(error.code))return {ok:false,message:messages[error.message]||'Los datos no cumplen las reglas de esta operación.',retryable:false}
   return {ok:false,message:'No se pudo confirmar el resultado. Reintenta sin modificar los datos.',retryable:true}
  }
  if(!data||typeof data.id!=='string')return {ok:false,message:'Respuesta no confirmada. Reintenta con los mismos datos.',retryable:true}
  revalidatePath('/operations')
  revalidatePath('/operations/prices')
  revalidatePath('/operations/sipsa')
  revalidatePath('/operations/catalog')
  revalidatePath('/analytics')
  revalidatePath('/')
  return {ok:true,id:data.id}
 }catch{return {ok:false,message:'Error de conexión. Reintenta con los mismos datos.',retryable:true}}
}
