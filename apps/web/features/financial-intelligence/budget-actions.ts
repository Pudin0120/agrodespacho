'use server'
import {executeMutation,type MutationResult} from '../../lib/command-execution'
import {readBudget,verifyBudgetReplay} from './budget-governance.mjs'
import {replayScenarioRevision} from './scenario-replay.mjs'
import {ProjectionError} from './projection-ledger.mjs'
const validId=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v)
export async function budgetOperation(org:string,req:string,act:string,payload:Record<string,unknown>):Promise<MutationResult>{
 if(!['fi.budget.propose','fi.budget.decide'].includes(act))return {ok:false,message:'Operación no permitida.',retryable:false}
 return executeMutation({org,req,act,payload,maxBytes:6000,roles:['owner','admin','accountant'],invoke:async(client,p)=>{
  try{
   if(act==='fi.budget.propose'){
    if(!validId(p.scenario_id)||!validId(p.scenario_revision_id))return {data:null,error:{code:'22023',message:'invalid budget scope'}}
    const replay=await replayScenarioRevision(client,org,p.scenario_id,p.scenario_revision_id)
    if(!replay)return {data:null,error:{code:'22023',message:'unavailable budget source'}}
   }else if(p.decision==='approved'){
    if(!validId(p.id))return {data:null,error:{code:'22023',message:'invalid budget scope'}}
    const budget=await readBudget(client,org,p.id)
    if(!budget)return {data:null,error:{code:'22023',message:'unavailable budget source'}}
    verifyBudgetReplay(budget,await replayScenarioRevision(client,org,budget.scenario_id,budget.scenario_revision_id))
   }
  }catch(e){
   if(e instanceof ProjectionError&&e.code==='FORBIDDEN')return {data:null,error:{code:'42501',message:'forbidden'}}
   if(e instanceof ProjectionError)return {data:null,error:{code:'22023',message:'unavailable budget source'}}
   throw e
  }
  return client.rpc('fi_budget_command',{org,req,act,p})
 },classify:e=>{
  if(e.code==='40001')return {ok:false,message:'El presupuesto vigente o la decisión cambió. Actualiza la vista y revisa las versiones antes de continuar.',retryable:false}
  if(e.code==='42501')return {ok:false,message:'Se requiere un responsable autorizado e independiente de la propuesta y del creador de la revisión.',retryable:false}
  if(e.code==='23505')return {ok:false,message:'La revisión ya tiene una propuesta o existe una solicitud diferente con esta referencia.',retryable:false}
  if(['22023','22P02','23503','23514','P0002'].includes(e.code))return {ok:false,message:'No se pudo verificar la fuente o el alcance del presupuesto. Una sustitución debe conservar el mismo horizonte y moneda.',retryable:false}
  return {ok:false,message:'No se pudo confirmar el registro. Reintenta la misma solicitud.',retryable:true}
 },paths:['/finance/intelligence','/finance/intelligence/scenarios','/finance/intelligence/budgets']})
}
