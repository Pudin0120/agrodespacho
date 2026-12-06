'use server'
import {executeMutation,type MutationResult} from '../../lib/command-execution'
const allowed=new Set(['import.stage','import.commit','import.cancel'])
export async function importOperation(org:string,req:string,act:string,payload:Record<string,unknown>):Promise<MutationResult>{
 if(!allowed.has(act))return{ok:false,message:'Operación no admitida.',retryable:false}
 return executeMutation({org,req,act,payload,maxBytes:195000,roles:['owner','admin'],invoke:(client,p)=>client.rpc('catalog_import_command',{org,req,act,p}),classify:error=>{
 const messages:Record<string,string>={'import source changed; revalidate file':'Los datos cambiaron desde la validación. Cancela el lote y valida nuevamente. No se importaron filas.','pending import limit':'Hay diez lotes pendientes. Cancela o confirma alguno.','import revision changed':'El lote cambió. Actualiza la página.','import contains invalid rows':'El archivo contiene filas inválidas.','idempotency key conflict':'La referencia corresponde a otra solicitud.'}
 if(Object.hasOwn(messages,error.message))return{ok:false,message:messages[error.message],retryable:false}
 if(['42501','22023','23505','23502','23514','22P02','P0002'].includes(error.code))return{ok:false,message:'No se admitió la operación de importación.',retryable:false}
 return{ok:false,message:'Resultado no confirmado. Conserva la misma solicitud.',retryable:true}
 },paths:['/admin/imports','/admin/setup','/operations/catalog','/operations','/']})
}
