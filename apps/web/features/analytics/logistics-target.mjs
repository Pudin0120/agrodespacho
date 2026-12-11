import {operationalDecimal as decimal,formatOperationalDecimal as fmt} from '../financial-intelligence/operational-targets.mjs'
const S=100000000n
export function evaluateLogisticsTarget(result,policy){
 if(result?.source!=='completed_dispatch_matched_unit_economics'||!policy||Object.keys(policy).length!==1||typeof policy.maximum_cost_per_kg!=='string')throw Error('INVALID_LOGISTICS_TARGET')
 const target=decimal(policy.maximum_cost_per_kg)
 if(target===null||target<0n)throw Error('INVALID_LOGISTICS_TARGET')
 const assess=(key,x)=>{
  const w=x?.reviewed_weight_kg==null?null:decimal(x.reviewed_weight_kg),c=x?.reviewed_cost==null?null:decimal(x.reviewed_cost)
  const reason=result.status!=='calculated'?'window_incomplete':result.coverage.other_currency_rows!==0?'other_currency_excluded':!x?.complete_cost_weight||w===null||w<=0n||c===null?'incomplete_reviewed_cost_weight':null
  if(reason)return {key,observed:x?.reviewed_cost_per_kg??null,status:'unrated',reason}
  const exceeded=c*S>target*w
  return {key,observed:x.reviewed_cost_per_kg,status:exceeded?'exceeded':'within',reason:null}
 }
 return {schema_version:1,source:'local_logistics_cost_target',organization_id:result.organization_id,scope:result.scope,as_of:result.as_of,currency_code:result.currency_code,maximum_cost_per_kg:fmt(target),summary:assess('total',result.summary),groups:result.groups.map(g=>assess(g.key,g)),policy:'exact_comparison_before_rounding; full_reviewed_cost_and_weight_only; internal_management_hypothesis_not_budget_or_payment_limit'}
}
