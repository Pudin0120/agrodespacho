'use server'
import {executeMutation,type MutationResult} from '../../lib/command-execution'
import {verifyOperatingPlanLink,type OperatingSource} from './operating-source.mjs'
import {loadApprovedStatements} from './historical-statements.mjs'
import {ProjectionError,type ProjectionEvent} from './projection-ledger.mjs'
const actions=new Set(['fi.scenario.create','fi.scenario.revise'])
export async function scenarioOperation(org:string,req:string,act:string,payload:Record<string,unknown>):Promise<MutationResult>{
 if(!actions.has(act))return {ok:false,message:'Operación no permitida.',retryable:false}
 return executeMutation({org,req,act,payload,maxBytes:440000,roles:['owner','admin','accountant'],invoke:async(client,p)=>{
  if(p.operating_source!==undefined&&p.operating_source!==null){
   const source=p.operating_source as OperatingSource,version=source?.plan?.classification_version_id
   if(typeof version!=='string'||!Number.isSafeInteger(p.months)||!Array.isArray(p.events)||source?.plan?.organization_id!==org||(act==='fi.scenario.create'&&p.classification_version_id!==version))return {data:null,error:{code:'22023',message:'operating source scope mismatch'}}
   const lookup=await client.from('fi_classification_status').select('period_id').eq('organization_id',org).eq('id',version).eq('status','approved').maybeSingle()
   if(lookup.error)return {data:null,error:lookup.error}
   if(!lookup.data)return {data:null,error:{code:'22023',message:'operating source base missing'}}
   try{
    const statement=await loadApprovedStatements(client,org,lookup.data.period_id,version)
    if(!statement)return {data:null,error:{code:'22023',message:'operating source base missing'}}
    verifyOperatingPlanLink(statement,source,p.months as number,p.events as ProjectionEvent[])
   }catch(e){
    if(e instanceof ProjectionError)return {data:null,error:{code:'22023',message:'operating source mismatch'}}
    throw e
   }
  }
  return client.rpc('fi_scenario_command',{org,req,act,p})
 },classify:e=>{
  if(e.code==='40001')return {ok:false,message:'Otra revisión fue guardada antes que esta. Conserva tus cambios y abre la versión más reciente antes de continuar.',retryable:false}
  if(e.code==='42501')return {ok:false,message:'No tienes autorización para esta operación.',retryable:false}
  if(e.message==='operating source mismatch'||e.message==='operating source scope mismatch'||e.message==='explicit operating source decision required')return {ok:false,message:'Las hipótesis no coinciden con los movimientos generados. Recalcula o desvincula explícitamente la fuente antes de guardar.',retryable:false}
  if(e.message==='approved projection baseline blocked')return {ok:false,message:'La base contable aprobada contiene impedimentos de proyección.',retryable:false}
  if(['22023','22007','22008','22P02','23502','23503','23505','23514','P0002'].includes(e.code))return {ok:false,message:'Revisa el período, las fechas, los importes, las categorías y la secuencia de los movimientos. No se guardó una nueva revisión.',retryable:false}
  return {ok:false,message:'No se pudo confirmar la solicitud. Reintenta con la misma referencia.',retryable:true}
 },paths:['/finance/intelligence','/finance/intelligence/scenarios']})
}
