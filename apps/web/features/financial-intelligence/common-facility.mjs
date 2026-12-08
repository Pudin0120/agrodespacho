import {moneyToMinor,minorToMoney} from './foundation.mjs'
import {ProjectionError} from './projection-ledger.mjs'
import {compareScenarioRevisions,parseRevisionRefs} from './scenario-comparison.mjs'
import {validateFacility,sizeLiquidityFacility,simulateLiquidityFacility} from './liquidity-facility.mjs'
import {replayScenarioRevision} from './scenario-replay.mjs'
const money=moneyToMinor,fmt=minorToMoney
const check=(ok,code,detail=null)=>{if(!ok)throw new ProjectionError(code,detail)}
export function sizeCommonFacility(org,replays,input){
 const policy=validateFacility(input),comparison=compareScenarioRevisions(org,replays)
 const cases=replays.map(r=>sizeLiquidityFacility(r.projection,policy))
 const feasible=cases.every(c=>c.status==='minimum_verified')
 const maximum=feasible?cases.reduce((n,c)=>money(c.minimum_limit)>n?money(c.minimum_limit):n,0n):null
 const common=maximum===null?null:fmt(maximum)
 let evaluations=cases.reduce((n,c)=>n+c.evaluations,0)
 const variants=comparison.variants.map((pin,i)=>{
  const c=cases[i]
  let verified=null
  if(common!==null){
   const trial=c.minimum_limit===common?c.minimum_result:simulateLiquidityFacility(replays[i].projection,{...policy,credit_limit:common})
   if(c.minimum_limit!==common)evaluations++
   check(trial.summary.status==='reserve_maintained'&&trial.summary.peak_principal===c.minimum_limit&&trial.summary.closing_cash===c.minimum_result.summary.closing_cash&&trial.summary.total_interest===c.minimum_result.summary.total_interest,'COMMON_FACILITY_REPLAY_FAILED',pin.revision_id)
   verified=trial.summary
  }
  return {scenario_id:pin.scenario_id,revision_id:pin.revision_id,revision:pin.revision,title:pin.title,input_sha256:pin.input_sha256,status:c.status,minimum_limit:c.minimum_limit,ceiling_summary:c.ceiling_summary,minimum_summary:c.minimum_result?.summary??null,common_limit_summary:verified,predecessor:c.predecessor}
 })
 const binding=common===null?[]:variants.filter(v=>v.minimum_limit===common).map(v=>v.revision_id)
 const witnesses=maximum===null||maximum===0n?[]:variants.filter(v=>binding.includes(v.revision_id)).map(v=>{
  check(v.predecessor?.credit_limit===fmt(maximum-1n)&&money(v.predecessor.maximum_reserve_gap)>0n,'COMMON_FACILITY_BOUNDARY_FAILED',v.revision_id)
  return {revision_id:v.revision_id,...v.predecessor}
 })
 check(common===null||binding.length>0,'COMMON_FACILITY_BINDING_FAILED')
 const worstGap=variants.reduce((a,b)=>money(b.ceiling_summary.maximum_reserve_gap)>money(a.ceiling_summary.maximum_reserve_gap)?b:a)
 return {schema_version:1,source:'common_revolving_facility_for_exclusive_scenarios',organization_id:org,classification_version_id:comparison.classification_version_id,currency_code:comparison.currency_code,start_month:comparison.start_month,end_month_exclusive:comparison.end_month_exclusive,policy,status:feasible?'minimum_verified':'ceiling_insufficient',common_minimum_limit:common,binding_revision_ids:binding,predecessor_witnesses:witnesses,variants,coverage:{scenarios:variants.length,feasible_scenarios:variants.filter(v=>v.status==='minimum_verified').length,insufficient_scenarios:variants.filter(v=>v.status==='ceiling_insufficient').length,worst_ceiling_gap:{revision_id:worstGap.revision_id,amount:worstGap.ceiling_summary.maximum_reserve_gap}},evaluations,policies:{scope:'mutually_exclusive_scenarios_not_simultaneous_exposure',common_limit:'maximum_individually_verified_minimum; never_sum_alternative_debt',boundary:'one_cent_less_fails_each_positive_binding_scenario',infeasible:'no_common_minimum_claim_when_any_ceiling_is_insufficient',interest:'nominal_act_365_daily_peak_monthly_half_up',fees:'not_included',accounting:'cash_overlay_only_not_credit_approval',official_ledger_writes:0}}
}
export async function loadCommonFacility(client,org,refs,policy){
 const parsed=parseRevisionRefs(refs.map(r=>r.scenario_id+':'+r.revision_id))
 const rows=await Promise.all(parsed.map(r=>replayScenarioRevision(client,org,r.scenario_id,r.revision_id)))
 check(rows.every(Boolean),'COMPARISON_REVISION_NOT_FOUND')
 return sizeCommonFacility(org,rows,policy)
}
