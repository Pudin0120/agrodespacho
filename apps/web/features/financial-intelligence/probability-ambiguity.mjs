import {createHash} from 'node:crypto'
import {moneyToMinor,minorToMoney} from './foundation.mjs'
import {ProjectionError} from './projection-ledger.mjs'
import {validateJointStress,loadJointStress} from './joint-stress.mjs'
const check=(ok,code,detail=null)=>{if(!ok)throw new ProjectionError(code,detail)}
const money=moneyToMinor,fmt=minorToMoney,B=10000n
const metrics=['operating_profit','net_profit','closing_cash','minimum_cash','funding_gap','working_capital']
const abs=n=>n<0n?-n:n
export function validateAmbiguityRadius(v){
 check(Number.isSafeInteger(v)&&v>=0&&v<=10000,'INVALID_AMBIGUITY_RADIUS')
 return v
}
export function parseAmbiguityRadius(q){
 const a=q.getAll('ambiguity_bps')
 check(a.length===1&&/^\d{1,5}$/.test(a[0]),'INVALID_AMBIGUITY_RADIUS')
 return validateAmbiguityRadius(Number(a[0]))
}
const dot=(v,w)=>v.reduce((s,x,i)=>s+x*BigInt(w[i]),0n)
// Exact linear extrema on a finite support, with integer basis-point weights,
// total mass fixed and total variation bounded by radius. Move mass from the
// smallest objective coefficient to the largest until no improvement remains.
function extreme(values,nominal,radius,maximize){
 const n=values.length,w=[...nominal],objective=values.map(v=>maximize?v:-v)
 const order=Array.from({length:n},(_,i)=>i).sort((i,j)=>objective[i]<objective[j]?-1:objective[i]>objective[j]?1:i-j)
 let left=0,right=n-1,remaining=radius
 while(remaining>0&&left<right){
  const i=order[left],j=order[right]
  if(objective[i]>=objective[j])break
  if(w[i]===0){left++;continue}
  if(w[j]===10000){right--;continue}
  const moved=Math.min(remaining,w[i],10000-w[j])
  w[i]-=moved;w[j]+=moved;remaining-=moved
 }
 const tv=w.reduce((s,v,i)=>s+Math.abs(v-nominal[i]),0)/2
 check(Number.isSafeInteger(tv)&&tv<=radius&&tv===radius-remaining&&w.every(x=>Number.isSafeInteger(x)&&x>=0&&x<=10000)&&w.reduce((a,b)=>a+b,0)===10000,'AMBIGUITY_WITNESS_FAILED')
 const numerator=dot(values,w),base=dot(values,nominal)
 check(maximize?numerator>=base:numerator<=base,'AMBIGUITY_EXTREMUM_FAILED')
 return {numerator,weights_bps:w,total_variation_bps:tv}
}
const round=(n,d)=>(n<0n?-1n:1n)*((abs(n)+d/2n)/d)
function expectation(values,weights,radius){
 const lo=extreme(values,weights,radius,false),hi=extreme(values,weights,radius,true)
 const witness=r=>({expected:fmt(round(r.numerator,B)),numerator_minor_bps:r.numerator.toString(),weights_bps:r.weights_bps,total_variation_bps:r.total_variation_bps})
 return {nominal:fmt(round(dot(values,weights),B)),minimum:witness(lo),maximum:witness(hi),denominator_bps:10000}
}
function eventBounds(statuses,weights,radius,nominal){
 check(statuses.every(s=>['pass','breach','unknown'].includes(s)),'AMBIGUITY_EVENT_STATUS_FAILED')
 const certain=statuses.map(s=>s==='breach'?1n:0n),possible=statuses.map(s=>s==='pass'?0n:1n)
 const baseLo=Number(dot(certain,weights)),baseHi=Number(dot(possible,weights))
 check(baseLo===nominal.lower_bps&&baseHi===nominal.upper_bps,'AMBIGUITY_EVENT_RECONCILIATION_FAILED')
 const lo=extreme(certain,weights,radius,false),hi=extreme(possible,weights,radius,true)
 const witness=r=>({probability_bps:Number(r.numerator),weights_bps:r.weights_bps,total_variation_bps:r.total_variation_bps})
 return {nominal_lower_bps:baseLo,nominal_upper_bps:baseHi,minimum:witness(lo),maximum:witness(hi)}
}
export function analyzeProbabilityAmbiguity(joint,radiusInput){
 const radius=validateAmbiguityRadius(radiusInput)
 check(joint?.schema_version===1&&joint.source==='explicit_joint_multidriver_stress_distribution'&&joint.policies?.official_ledger_writes===0&&typeof joint.assumption_sha256==='string'&&/^[0-9a-f]{64}$/.test(joint.assumption_sha256),'AMBIGUITY_JOINT_SOURCE_REQUIRED')
 const policy=validateJointStress(joint.policy),weights=policy.states.map(s=>s.weight_bps),states=joint.states
 check(Array.isArray(states)&&states.length===weights.length&&states.every((s,i)=>s.label===policy.states[i].label&&s.weight_bps===weights[i]&&Object.keys(policy.states[i].stress).every(k=>s.stress[k]===policy.states[i].stress[k])&&((s.status==='calculated'&&s.result!==null)||(s.status==='invalid_assumption'&&s.result===null))),'AMBIGUITY_STATE_RECONCILIATION_FAILED')
 const invalid=states.reduce((n,s)=>n+(s.result?0:s.weight_bps),0),complete=invalid===0
 check(joint.coverage.invalid_bps===invalid&&joint.coverage.calculated_bps===10000-invalid&&joint.status===(complete?'complete':'incomplete_probability_mass'),'AMBIGUITY_MASS_FAILED')
 const risk=(s,predicate)=>s.result?predicate(s.result):'unknown'
 const bool=(s,predicate)=>risk(s,r=>predicate(r)?'breach':'pass')
 const event=(predicate,nominal)=>eventBounds(states.map(predicate),weights,radius,nominal)
 const distributions=(i=null)=>complete?Object.fromEntries(metrics.map(k=>{
  const d=expectation(states.map(s=>money(i===null?s.result[k]:s.result.months[i][k])),weights,radius)
  const expected=i===null?joint.distributions[k].expected:joint.months[i].distributions[k].expected
  check(d.nominal===expected,'AMBIGUITY_EXPECTATION_RECONCILIATION_FAILED',k)
  return [k,d]
 })):null
 const events={net_loss:event(s=>bool(s,r=>money(r.net_profit)<0n),joint.events.net_loss),cash_shortfall:event(s=>bool(s,r=>money(r.funding_gap)>0n),joint.events.cash_shortfall),operational_review:event(s=>bool(s,r=>r.operational_issues>0),joint.events.operational_review),any_risk_breach:event(s=>risk(s,r=>r.risk_status),joint.events.any_risk_breach)}
 const ruleKeys=Object.keys(policy.rules)
 const rule_events=Object.fromEntries(ruleKeys.map(k=>[k,event(s=>risk(s,r=>r.rule_status[k]),joint.rule_events[k])]))
 const months=joint.months.map((m,i)=>{
  check(states.every(s=>!s.result||s.result.months[i]?.month_start===m.month_start),'AMBIGUITY_MONTH_SCOPE_FAILED')
  return {month_start:m.month_start,expectations:distributions(i),risk_breach:event(s=>risk(s,r=>r.months[i].risk_status),m.risk_breach),rules:Object.fromEntries(ruleKeys.map(k=>[k,event(s=>risk(s,r=>r.months[i].rule_status[k]),m.rules[k])]))}
 })
 for(const m of months){
  check(m.risk_breach.minimum.probability_bps<=events.any_risk_breach.minimum.probability_bps&&m.risk_breach.maximum.probability_bps<=events.any_risk_breach.maximum.probability_bps,'AMBIGUITY_PATH_FAILED')
  for(const k of ruleKeys)check(m.rules[k].minimum.probability_bps<=rule_events[k].minimum.probability_bps&&m.rules[k].maximum.probability_bps<=rule_events[k].maximum.probability_bps,'AMBIGUITY_PATH_FAILED')
 }
 const invalidMass=eventBounds(states.map(s=>s.result?'pass':'breach'),weights,radius,{lower_bps:invalid,upper_bps:invalid})
 const analysis_sha256=createHash('sha256').update(JSON.stringify({version:1,assumption_sha256:joint.assumption_sha256,radius_bps:radius}),'utf8').digest('hex')
 return {schema_version:1,source:'finite_support_probability_ambiguity',organization_id:joint.organization_id,scenario_id:joint.scenario_id,revision_id:joint.revision_id,input_sha256:joint.input_sha256,assumption_sha256:joint.assumption_sha256,analysis_sha256,classification_version_id:joint.classification_version_id,currency_code:joint.currency_code,start_month:joint.start_month,end_month_exclusive:joint.end_month_exclusive,radius_bps:radius,states:states.map(s=>({label:s.label,weight_bps:s.weight_bps,status:s.status})),status:complete?'complete':'incomplete_support',invalid_mass:invalidMass,expectations:distributions(),events,rule_events,months,policies:{ambiguity_set:'integer_basis_point_weights_on_same_support; half_L1_distance_at_most_radius; sum_10000',extrema:'exact_linear_objective_mass_transfer; each_metric_has_own_witness_not_jointly_attainable',unknown:'certain_event_minimum_and_possible_event_maximum; no_imputation',money:'exact_numerator_minor_units_times_basis_points; displayed_round_half_away_from_zero',incomplete:'no_monetary_expectation_bounds_if_any_support_outcome_missing',scope:'not_confidence_interval_not_new_stress_states',official_ledger_writes:0}}
}
export async function loadProbabilityAmbiguity(client,org,scenario,revision,input,radius){
 const joint=await loadJointStress(client,org,scenario,revision,input)
 return joint?analyzeProbabilityAmbiguity(joint,radius):null
}
