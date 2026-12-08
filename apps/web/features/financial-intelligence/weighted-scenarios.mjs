import {moneyToMinor} from './foundation.mjs'
import {ProjectionError} from './projection-ledger.mjs'
import {compareScenarioRevisions,parseRevisionRefs} from './scenario-comparison.mjs'
import {evaluateRiskPolicy,validateRiskRules,parseRiskParams} from './risk-policy.mjs'
import {replayScenarioRevision} from './scenario-replay.mjs'
import {discreteMoneyDistribution,probabilityBounds} from './discrete-distribution.mjs'
const check=(ok,code)=>{if(!ok)throw new ProjectionError(code)}
const money=moneyToMinor
export const weightedScenarioMetrics=Object.freeze({net_profit:'Resultado neto',operating_cash_flow:'Flujo operativo',closing_cash:'Efectivo final',minimum_cash:'Efectivo mínimo',funding_gap:'Déficit máximo',total_liabilities:'Pasivos al cierre'})
export function validateScenarioWeights(input,count){
 check(Number.isSafeInteger(count)&&count>=2&&count<=5&&Array.isArray(input)&&input.length===count&&input.every(v=>Number.isSafeInteger(v)&&v>=0&&v<=10000)&&input.reduce((n,v)=>n+v,0)===10000,'INVALID_SCENARIO_WEIGHTS')
 return [...input]
}
export function parseWeightedScenarioParams(q){
 const refs=parseRevisionRefs(q.getAll('ref')),raw=q.getAll('weight')
 check(raw.every(v=>/^\d{1,5}$/.test(v)),'INVALID_SCENARIO_WEIGHTS')
 return {refs,weights:validateScenarioWeights(raw.map(Number),refs.length),rules:parseRiskParams(q)}
}
function riskMass(rows,status){
 let known=0,unknown=0
 for(const r of rows){
  const s=status(r)
  check(['pass','breach','unknown'].includes(s),'INVALID_WEIGHTED_RISK_STATUS')
  if(s==='breach')known+=r.weight_bps
  if(s==='unknown')unknown+=r.weight_bps
 }
 return probabilityBounds(known,unknown)
}
export function analyzeWeightedScenarios(org,replays,input){
 const comparison=compareScenarioRevisions(org,replays),weights=validateScenarioWeights(input?.weights,replays.length),rules=validateRiskRules(input?.rules)
 const variants=comparison.variants.map((pin,i)=>{
  const risk=evaluateRiskPolicy(replays[i].projection,rules)
  check(risk.organization_id===org&&risk.scenario_id===pin.scenario_id&&risk.classification_version_id===comparison.classification_version_id&&risk.currency_code===comparison.currency_code&&risk.start_month===comparison.start_month&&risk.end_month_exclusive===comparison.end_month_exclusive,'WEIGHTED_SCENARIO_SCOPE_FAILED')
  return {...pin,weight_bps:weights[i],risk}
 })
 const event=predicate=>probabilityBounds(variants.filter(predicate).reduce((n,v)=>n+v.weight_bps,0),0)
 const distribution=(k,i=null)=>discreteMoneyDistribution(variants.map(v=>({amount:i===null?v.horizon[k].alternative:v.months[i].metrics[k].alternative,weight_bps:v.weight_bps})))
 const metricKeys=Object.keys(weightedScenarioMetrics),ruleKeys=Object.keys(rules)
 const months=variants[0].months.map((m,i)=>{
  check(variants.every(v=>v.months[i]?.month_start===m.month_start&&v.risk.months[i]?.month_start===m.month_start),'WEIGHTED_SCENARIO_MONTH_FAILED')
  return {month_start:m.month_start,risk_breach:riskMass(variants,v=>v.risk.months[i].status),rules:Object.fromEntries(ruleKeys.map(k=>[k,riskMass(variants,v=>v.risk.months[i].values[k].status)])),distributions:Object.fromEntries(metricKeys.map(k=>[k,distribution(k,i)]))}
 })
 const horizonRisk=riskMass(variants,v=>v.risk.coverage.status)
 const bounds=Object.fromEntries(ruleKeys.map(k=>[k,riskMass(variants,v=>v.risk.summary[k].status)]))
 // A breach in any month is a path event, not a sum of monthly risks.
 for(const m of months){
  check(m.risk_breach.lower_bps<=horizonRisk.lower_bps&&m.risk_breach.upper_bps<=horizonRisk.upper_bps,'WEIGHTED_SCENARIO_PATH_FAILED')
  for(const k of ruleKeys)check(m.rules[k].lower_bps<=bounds[k].lower_bps&&m.rules[k].upper_bps<=bounds[k].upper_bps,'WEIGHTED_SCENARIO_PATH_FAILED')
 }
 return {schema_version:1,source:'explicit_weighted_pinned_scenarios',organization_id:org,classification_version_id:comparison.classification_version_id,currency_code:comparison.currency_code,start_month:comparison.start_month,end_month_exclusive:comparison.end_month_exclusive,reference_revision_id:comparison.reference_revision_id,rules,variants:variants.map(v=>({scenario_id:v.scenario_id,revision_id:v.revision_id,revision:v.revision,title:v.title,input_sha256:v.input_sha256,weight_bps:v.weight_bps,status:v.status,operational_issues:v.operational_issues,risk_status:v.risk.coverage.status,horizon:Object.fromEntries(metricKeys.map(k=>[k,v.horizon[k].alternative]))})),events:{net_loss:event(v=>money(v.horizon.net_profit.alternative)<0n),cash_shortfall:event(v=>money(v.horizon.funding_gap.alternative)>0n),operational_review:event(v=>v.operational_issues>0),any_risk_breach:horizonRisk},rule_events:bounds,distributions:Object.fromEntries(metricKeys.map(k=>[k,distribution(k)])),months,policies:{weights:'explicit_mutually_exclusive_possible_states_sum_10000; not_weights_for_ranking_decisions',path_risk:'at_least_one_breach_in_horizon; not_sum_of_monthly_probabilities',unknown:'unknown_risk_mass_retained_in_bounds; breach_overrides_unknown',quantiles:'inverse_discrete_cdf',tails:'exact_5_percent_mass_fractional_boundary_atom',stocks:'end_of_period_not_sum',horizon_minimum:'minimum_within_each_path_then_weighted_not_minimum_of_weighted_cash',official_ledger_writes:0}}
}
export async function loadWeightedScenarios(client,org,input){
 const refs=parseRevisionRefs(input.refs.map(r=>r.scenario_id+':'+r.revision_id))
 const rows=await Promise.all(refs.map(r=>replayScenarioRevision(client,org,r.scenario_id,r.revision_id)))
 check(rows.every(Boolean),'COMPARISON_REVISION_NOT_FOUND')
 return analyzeWeightedScenarios(org,rows,input)
}
