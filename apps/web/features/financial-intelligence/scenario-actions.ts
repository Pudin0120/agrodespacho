'use server'
import {executeMutation,type MutationResult} from '../../lib/command-execution'
const actions=new Set(['fi.scenario.create','fi.scenario.revise'])
export async function scenarioOperation(org:string,req:string,act:string,payload:Record<string,unknown>):Promise<MutationResult>{
 if(!actions.has(act))return {ok:false,message:'Operación no permitida.',retryable:false}
 return executeMutation({org,req,act,payload,maxBytes:440000,roles:['owner','admin','accountant'],invoke:(client,p)=>client.rpc('fi_scenario_command',{org,req,act,p}),classify:e=>{
  if(e.code==='40001')return {ok:false,message:'Otra revisión fue guardada antes que esta. Conserva tus cambios y abre la versión más reciente antes de continuar.',retryable:false}
  if(e.code==='42501')return {ok:false,message:'No tienes autorización para esta operación.',retryable:false}
  if(e.message==='approved projection baseline blocked')return {ok:false,message:'La base contable aprobada contiene impedimentos de proyección.',retryable:false}
  if(['22023','22007','22008','22P02','23502','23503','23505','23514','P0002'].includes(e.code))return {ok:false,message:'Revisa el período, las fechas, los importes, las categorías y la secuencia de los movimientos. No se guardó una nueva revisión.',retryable:false}
  return {ok:false,message:'No se pudo confirmar la solicitud. Reintenta con la misma referencia.',retryable:true}
 },paths:['/finance/intelligence','/finance/intelligence/scenarios']})
}
