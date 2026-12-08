import {createHash} from 'node:crypto'
import {moneyToMinor,minorToMoney} from './foundation.mjs'
import {ProjectionError} from './projection-ledger.mjs'
import {compileOperatingPlan} from './operating-plan.mjs'
import {verifyOperatingPlanLink} from './operating-source.mjs'
import {applyOperatingStress,validateStress,zeroStress} from './operating-sensitivity.mjs'
import {evaluateRiskPolicy,validateRiskRules,parseRiskParams} from './risk-policy.mjs'
import {analyzeProjectionLiquidity} from './liquidity-analysis.mjs'
import {loadApprovedStatements} from './historical-statements.mjs'
import {replayScenarioRevision} from './scenario-replay.mjs'
import {discreteMoneyDistribution,probabilityBounds} from './discrete-distribution.mjs'
const check=(ok,code,detail=null)=>{if(!ok)throw new ProjectionError(code,detail)}
const money=moneyToMinor,fmt=minorToMoney
const keys=Object.keys(zeroStress)
const metrics=['operating_profit','net_profit','closing_cash','minimum_cash','funding_gap','working_capital']
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
export function validateJointStress(input){
 check(input&&typeof input==='object'&&!Array.isArray(input)&&Object.keys(input).length===2&&Array.isArray(input.states)&&input.states.length>=2&&input.states.length<=9,'INVALID_JOINT_STRESS')
 const rules=validateRiskRules(input.rules),names=new Set(),vectors=new Set()
 const states=input.states.map(s=>{
  check(s&&typeof s==='object'&&!Array.isArray(s)&&Object.keys(s).length===3&&typeof s.label==='string'&&s.label.trim().length>0&&s.label.trim().length<=80&&Number.isSafeInteger(s.weight_bps)&&s.weight_bps>0&&s.weight_bps<=10000,'INVALID_JOINT_STRESS_STATE')
  const label=s.label.trim(),stress=validateStress(s.stress),vector=keys.map(k=>stress[k]).join(',')
  check(!names.has(label)&&!vectors.has(vector),'DUPLICATE_JOINT_STRESS_STATE',label)
  names.add(label);vectors.add(vector)
  return {label,weight_bps:s.weight_bps,stress:Object.fromEntries(keys.map(k=>[k,stress[k]]))}
 })
 check(states.reduce((n,s)=>n+s.weight_bps,0)===10000,'INVALID_JOINT_STRESS_MASS')
 return {states,rules}
}
export function parseJointStressParams(q){
 const raw=q.getAll('state'),formFields=['state_label','state_weight',...keys.map(k=>'state_'+k)]
 if(formFields.some(k=>q.has(k))){
  check(raw.length===0,'INVALID_JOINT_STRESS')
  const values=formFields.map(k=>q.getAll(k)),count=values[0].length
  check(count>=2&&count<=9&&values.every(v=>v.length===count),'INVALID_JOINT_STRESS')
  const states=values[0].map((label,i)=>{
   const numbers=values.slice(1).map(v=>v[i])
   check(numbers.every(v=>/^-?\d{1,5}$/.test(v)),'INVALID_JOINT_STRESS_STATE')
   return {label,weight_bps:Number(numbers[0]),stress:Object.fromEntries(keys.map((k,j)=>[k,Number(numbers[j+1])]))}
  })
  return validateJointStress({states,rules:parseRiskParams(q)})
 }
 check(raw.length>=2&&raw.length<=9,'INVALID_JOINT_STRESS')
 const states=raw.map(v=>{
  check(v.length<=600,'INVALID_JOINT_STRESS_STATE')
  // A JSON tuple avoids ambiguous delimiter escaping in labels.
  let a
  try{a=JSON.parse(v)}catch{throw new ProjectionError('INVALID_JOINT_STRESS_STATE')}
  check(Array.isArray(a)&&a.length===8,'INVALID_JOINT_STRESS_STATE')
  return {label:a[0],weight_bps:a[1],stress:Object.fromEntries(keys.map((k,i)=>[k,a[i+2]]))}
 })
 return validateJointStress({states,rules:parseRiskParams(q)})
}
export function encodeJointStressState(state){return JSON.stringify([state.label,state.weight_bps,...keys.map(k=>state.stress[k])])}
function summarize(compiled,rules){
 const p=compiled.projection,liquidity=analyzeProjectionLiquidity(p),risk=evaluateRiskPolicy(p,rules)
 const total=k=>fmt(p.months.reduce((n,m)=>n+money(m.income_statement[k]),0n))
 return {status:p.status,operational_issues:p.summary.operational_issues,operating_profit:total('operating_profit'),net_profit:p.summary.total_net_profit,closing_cash:p.summary.cash_flow.closing_cash,minimum_cash:p.summary.cash_flow.minimum_cash,funding_gap:p.summary.cash_flow.maximum_funding_gap,working_capital:p.summary.closing_balance_sheet.working_capital,negative_close_days:liquidity.summary.negative_close.days,risk_status:risk.coverage.status,rule_status:Object.fromEntries(Object.entries(risk.summary).map(([k,v])=>[k,v.status])),months:p.months.map((m,i)=>{
  check(m.month_start===risk.months[i].month_start,'JOINT_STRESS_MONTH_FAILED')
  return {month_start:m.month_start,operating_profit:m.income_statement.operating_profit,net_profit:m.income_statement.net_profit,closing_cash:m.cash_flow.closing_cash,minimum_cash:m.cash_flow.minimum_cash,funding_gap:m.cash_flow.funding_gap,working_capital:m.balance_sheet.working_capital,risk_status:risk.months[i].status,rule_status:Object.fromEntries(Object.entries(risk.months[i].values).map(([k,v])=>[k,v.status]))}
 })}
}
export function evaluateJointStress(statement,replay,input){
 const policy=validateJointStress(input),r=replay?.revision
 check(r?.status==='saved_inputs'&&r.operating_source&&r.organization_id===statement.organization_id&&r.classification_version_id===statement.classification.id,'JOINT_STRESS_SOURCE_REQUIRED')
 const verified=verifyOperatingPlanLink(statement,r.operating_source,r.months,r.events)
 check(verified.manual_event_ids.length===0,'JOINT_STRESS_MANUAL_EVENTS_UNSUPPORTED')
 const plan=r.operating_source.plan
 const original=compileOperatingPlan(statement,plan),baseline=summarize(original,policy.rules)
 const states=policy.states.map(s=>{
  try{
   const result=keys.every(k=>s.stress[k]===0)?baseline:summarize(compileOperatingPlan(statement,applyOperatingStress(plan,s.stress)),policy.rules)
   check(result.months.length===baseline.months.length&&result.months.every((m,i)=>m.month_start===baseline.months[i].month_start),'JOINT_STRESS_MONTH_FAILED')
   return {...s,status:'calculated',result,error:null}
  }catch(e){
   if(!(e instanceof ProjectionError))throw e
   // Internal reconciliation defects must fail the entire computation; they
   // are not admissible stochastic states.
   if(e.code==='JOINT_STRESS_MONTH_FAILED'||/RECONCILIATION|MISMATCH|COVERAGE|RECONCILE/.test(e.code))throw e
   return {...s,status:'invalid_assumption',result:null,error:e.code}
  }
 })
 const invalid=states.filter(s=>!s.result).reduce((n,s)=>n+s.weight_bps,0),valid=states.filter(s=>s.result)
 const mass=valid.reduce((n,s)=>n+s.weight_bps,0)
 check(mass+invalid===10000,'JOINT_STRESS_MASS_FAILED')
 const bound=predicate=>{
  let known=0,unknown=invalid
  for(const s of valid){const status=predicate(s.result);check(['pass','breach','unknown'].includes(status),'JOINT_STRESS_STATUS_FAILED');if(status==='breach')known+=s.weight_bps;if(status==='unknown')unknown+=s.weight_bps}
  return probabilityBounds(known,unknown)
 }
 const boolean=predicate=>bound(r=>predicate(r)?'breach':'pass')
 const distribution=(key,i=null)=>invalid?null:discreteMoneyDistribution(valid.map(s=>({amount:i===null?s.result[key]:s.result.months[i][key],weight_bps:s.weight_bps})))
 const rules=Object.keys(policy.rules)
 const events={net_loss:boolean(r=>money(r.net_profit)<0n),cash_shortfall:boolean(r=>money(r.funding_gap)>0n),operational_review:boolean(r=>r.operational_issues>0),any_risk_breach:bound(r=>r.risk_status)}
 const rule_events=Object.fromEntries(rules.map(k=>[k,bound(r=>r.rule_status[k])]))
 const months=baseline.months.map((m,i)=>({month_start:m.month_start,distributions:invalid?null:Object.fromEntries(metrics.map(k=>[k,distribution(k,i)])),risk_breach:bound(r=>r.months[i].risk_status),rules:Object.fromEntries(rules.map(k=>[k,bound(r=>r.months[i].rule_status[k])]))}))
 for(const m of months){
  check(m.risk_breach.lower_bps<=events.any_risk_breach.lower_bps&&m.risk_breach.upper_bps<=events.any_risk_breach.upper_bps,'JOINT_STRESS_PATH_FAILED')
  for(const k of rules)check(m.rules[k].lower_bps<=rule_events[k].lower_bps&&m.rules[k].upper_bps<=rule_events[k].upper_bps,'JOINT_STRESS_PATH_FAILED')
 }
 const assumption_sha256=createHash('sha256').update(JSON.stringify({version:1,revision_id:r.revision_id,input_sha256:r.input_sha256,policy}),'utf8').digest('hex')
 return {schema_version:1,source:'explicit_joint_multidriver_stress_distribution',organization_id:r.organization_id,scenario_id:r.scenario_id,revision_id:r.revision_id,input_sha256:r.input_sha256,assumption_sha256,classification_version_id:r.classification_version_id,currency_code:statement.currency_code,start_month:original.projection.start_month,end_month_exclusive:original.projection.end_month_exclusive,policy,status:invalid?'incomplete_probability_mass':'complete',baseline,states,coverage:{calculated_bps:mass,invalid_bps:invalid,calculated_states:valid.length},events,rule_events,distributions:invalid?null:Object.fromEntries(metrics.map(k=>[k,distribution(k)])),months,policies:{model:'exact_enumeration_of_2_to_9_explicit_joint_states_not_monte_carlo',dependence:'all_six_drivers_jointly_specified_no_independence_assumption',invalid:'unknown_mass_preserved_no_renormalization',reproducibility:'sha256_of_canonical_policy_and_pinned_revision_digest',risk:'any_breach_on_path_counted_once',tax_rates_purchase_quantities_opening_settlements:'unchanged',official_ledger_writes:0}}
}
export async function loadJointStress(client,org,scenario,revision,input){
 check([org,scenario,revision].every(v=>typeof v==='string'&&uuid.test(v)),'INVALID_JOINT_STRESS_SCOPE')
 const replay=await replayScenarioRevision(client,org,scenario,revision)
 if(!replay)return null
 const r=replay.revision,statement=await loadApprovedStatements(client,org,r.period_id,r.classification_version_id)
 check(statement,'JOINT_STRESS_SOURCE_REQUIRED')
 return evaluateJointStress(statement,replay,input)
}
