import {ProjectionError} from './projection-ledger.mjs'
import {compareScenarioRevisions,parseRevisionRefs} from './scenario-comparison.mjs'
import {evaluateRiskPolicy,validateRiskRules,riskDefinitions} from './risk-policy.mjs'
import {replayScenarioRevision} from './scenario-replay.mjs'
const check=(ok,code,detail=null)=>{if(!ok)throw new ProjectionError(code,detail)}
const statuses=['pass','breach','unknown']
const empty=()=>({pass:0,breach:0,unknown:0})
const transitions=()=>Object.fromEntries(statuses.flatMap(a=>statuses.map(b=>[a+'_to_'+b,0])))
const state=c=>c.breach>0?'breach':c.unknown>0?'unknown':'pass'
function coverage(values){
 const c=empty()
 for(const v of values){check(statuses.includes(v),'RISK_COMPARISON_INVALID_STATUS');c[v]++}
 return {...c,status:state(c)}
}
function exactDistance(value,key){
 const places=riskDefinitions[key].unit==='multiple'?4:2
 check(typeof value==='string'&&new RegExp('^-?\\d{1,40}\\.\\d{'+places+'}$').test(value),'RISK_COMPARISON_INVALID_DISTANCE',key)
 return BigInt(value.replace('.',''))
}
function least(values,key){
 let worst=null
 for(const v of values){
  if(v.distance===null)continue
  const d=exactDistance(v.distance,key)
  if(worst===null||d<exactDistance(worst.distance,key))worst=v
 }
 return worst
}
function tally(rows,key){
 const c=empty()
 for(const r of rows)c[key?r.rules[key].status:r.status]++
 return {...c,status:state(c)}
}
export function compareRiskPolicies(org,replays,input){
 const rules=validateRiskRules(input),comparison=compareScenarioRevisions(org,replays),keys=Object.keys(rules)
 const policies=replays.map(r=>evaluateRiskPolicy(r.projection,rules))
 const variants=comparison.variants.map((pin,i)=>{
  const p=policies[i]
  check(p.organization_id===org&&p.scenario_id===pin.scenario_id&&p.classification_version_id===comparison.classification_version_id&&p.currency_code===comparison.currency_code&&p.start_month===comparison.start_month&&p.end_month_exclusive===comparison.end_month_exclusive&&p.months.length===comparison.variants[0].months.length,'RISK_COMPARISON_SCOPE_FAILED')
  const compared=transitions(),ruleTransitions=Object.fromEntries(keys.map(k=>[k,transitions()]))
  for(let j=0;j<p.months.length;j++){
   const a=policies[0].months[j],b=p.months[j]
   check(a.month_start===b.month_start&&b.month_start===pin.months[j].month_start,'RISK_COMPARISON_MONTH_MISMATCH')
   compared[a.status+'_to_'+b.status]++
   for(const k of keys)ruleTransitions[k][a.values[k].status+'_to_'+b.values[k].status]++
  }
  return {scenario_id:pin.scenario_id,revision_id:pin.revision_id,revision:pin.revision,title:pin.title,input_sha256:pin.input_sha256,coverage:p.coverage,summary:p.summary,months:p.months,reference_transitions:compared,rule_transitions:ruleTransitions}
 })
 const months=policies[0].months.map((referenceMonth,i)=>{
  const byRule=Object.fromEntries(keys.map(k=>{
   const observations=variants.map(v=>({revision_id:v.revision_id,month_start:referenceMonth.month_start,...v.months[i].values[k]}))
   const c=coverage(observations.map(v=>v.status))
   return [k,{...c,worst:least(observations,k),observations}]
  }))
  const c=coverage(variants.map(v=>v.months[i].status))
  check(c.status===state(coverage(Object.values(byRule).map(v=>v.status))),'RISK_COMPARISON_MONTH_RECONCILIATION_FAILED')
  return {month_start:referenceMonth.month_start,status:c.status,coverage:c,rules:byRule}
 })
 const summary=Object.fromEntries(keys.map(k=>{
  const c=empty()
  const observations=months.flatMap(m=>m.rules[k].observations)
  for(const v of observations)c[v.status]++
  const common=months.filter(m=>m.rules[k].breach===variants.length).length
  const partial=months.filter(m=>m.rules[k].breach>0&&m.rules[k].breach<variants.length).length
  const count=tally(months,k)
  check(c.pass+c.breach+c.unknown===variants.length*months.length&&c.breach===variants.reduce((n,v)=>n+v.summary[k].breach_months,0)&&c.unknown===variants.reduce((n,v)=>n+v.summary[k].unknown_months,0),'RISK_COMPARISON_RULE_RECONCILIATION_FAILED',k)
  return [k,{threshold:rules[k],observations:c,status:state(c),month_coverage:count,all_scenarios_breach_months:common,some_scenarios_breach_months:partial,first_breach_month:months.find(m=>m.rules[k].breach>0)?.month_start??null,worst:least(observations,k)}]
 }))
 const scenarioMonths=coverage(variants.flatMap(v=>v.months.map(m=>m.status))),calendar=tally(months)
 check(scenarioMonths.pass+scenarioMonths.breach+scenarioMonths.unknown===variants.length*months.length&&scenarioMonths.status===calendar.status,'RISK_COMPARISON_HORIZON_RECONCILIATION_FAILED')
 return {schema_version:1,source:'pinned_multi_scenario_risk_exposure',organization_id:org,classification_version_id:comparison.classification_version_id,currency_code:comparison.currency_code,start_month:comparison.start_month,end_month_exclusive:comparison.end_month_exclusive,reference_revision_id:comparison.reference_revision_id,rules,variants,months,summary,coverage:{scenario_months:scenarioMonths,calendar_months:calendar,scenarios:variants.length,months:months.length,all_scenarios_pass_months:months.filter(m=>m.coverage.pass===variants.length).length,all_scenarios_breach_months:months.filter(m=>m.coverage.breach===variants.length).length},policies:{scope:'same_pinned_base_currency_horizon_and_opening',thresholds:'identical_user_defined_rules_for_all_scenarios',aggregation:'breach_overrides_unknown_overrides_pass; unknown_never_pass',frequency:'counts_of_selected_cases_not_probability',worst:'minimum_signed_headroom_at_displayed_metric_precision; earliest_month_then_selection_order_on_tie',transitions:'reference_month_status_to_alternative_month_status; unknown_not_treated_as_improvement',official_ledger_writes:0}}
}
export async function loadRiskComparison(client,org,refs,rules){
 const parsed=parseRevisionRefs(refs.map(r=>r.scenario_id+':'+r.revision_id))
 const rows=await Promise.all(parsed.map(r=>replayScenarioRevision(client,org,r.scenario_id,r.revision_id)))
 check(rows.every(Boolean),'COMPARISON_REVISION_NOT_FOUND')
 return compareRiskPolicies(org,rows,rules)
}
