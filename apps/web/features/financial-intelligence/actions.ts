'use server'
import {executeMutation,type MutationResult} from '../../lib/command-execution'
const allowed=new Set(['fi.classification.create','fi.classification.review'])
const messages:Record<string,string>={
 'classification does not cover closed journal exactly':'Debes clasificar todas las cuentas del diario cerrado, sin agregar cuentas ajenas al período.',
 'closed financial baseline does not reconcile':'El diario no coincide con la instantánea de cierre. No es posible aprobar esta base.',
 'classification source changed since submission':'La fuente cambió. Rechaza la versión y prepara otra.',
 'bucket incompatible with account class':'La categoría seleccionada no corresponde a la naturaleza de la cuenta.',
 'duplicate or inactive historical mapping':'Existen cuentas duplicadas o ajenas al diario histórico.',
 'independent classification review required':'La revisión debe realizarla otro usuario financiero.',
 'newer classification already approved':'Ya existe una versión posterior aprobada.',
 'idempotency key conflict':'La referencia de solicitud ya existe con datos diferentes.'
}
export async function classificationOperation(org:string,req:string,act:string,payload:Record<string,unknown>):Promise<MutationResult>{
 if(!allowed.has(act))return {ok:false,message:'Operación no permitida.',retryable:false}
 return executeMutation({org,req,act,payload,maxBytes:240000,roles:['owner','admin','accountant'],
  invoke:(client,p)=>client.rpc('fi_classification_command',{org,req,act,p}),
  classify:e=>{
   const message=messages[e.message]
   if(message)return{ok:false,message,retryable:false}
   if(e.code==='42501')return{ok:false,message:'No tienes permiso para realizar esta operación.',retryable:false}
   if(['22023','22P02','23502','23503','23505','23514','P0002'].includes(e.code))return{ok:false,message:'La versión o sus datos no son válidos para esta operación.',retryable:false}
   return{ok:false,message:'No se pudo confirmar la solicitud. Reintenta con la misma referencia.',retryable:true}
  },paths:['/finance/intelligence']})
}
