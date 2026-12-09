import {createHash} from 'node:crypto'
import {moneyToMinor,minorToMoney} from './foundation.mjs'
import {ProjectionError} from './projection-ledger.mjs'
import {compileOperatingPlan} from './operating-plan.mjs'
import {verifyOperatingPlanLink} from './operating-source.mjs'
import {applyOperatingStress,validateStress,zeroStress,isStressDomainError} from './operating-sensitivity.mjs'
import {validateRiskRules,parseRiskParams} from './risk-policy.mjs'
import {loadApprovedStatements} from './historical-statements.mjs'
import {replayScenarioRevision} from './scenario-replay.mjs'
import {analyzeSamplingUncertainty} from './sampling-diagnostics.mjs'
import {summarizeJointProjection} from './joint-stress.mjs'
const check=(ok,code,detail=null)=>{if(!ok)throw new ProjectionError(code,detail)}
const money=moneyToMinor,fmt=minorToMoney,keys=Object.keys(zeroStress)
export const monteCarloMetrics=Object.freeze({operating_profit:'Resultado operativo',net_profit:'Resultado neto',closing_cash:'Efectivo final',minimum_cash:'Efectivo mínimo',funding_gap:'Déficit máximo',working_capital:'Capital de trabajo'})
const metrics=Object.keys(monteCarloMetrics)
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const round=(n,d)=>(n<0n?-1n:1n)*(((n<0n?-n:n)+d/2n)/d)
export function validateMonteCarlo(input){
 check(input&&typeof input==='object'&&!Array.isArray(input)&&Object.keys(input).length===5&&Number.isSafeInteger(input.seed)&&input.seed>=0&&input.seed<=4294967295&&Number.isSafeInteger(input.samples)&&input.samples>=16&&input.samples<=128&&['independent','common_factor'].includes(input.dependence),'INVALID_MONTE_CARLO_POLICY')
 const rules=validateRiskRules(input.rules),ranges=input.ranges
 check(ranges&&typeof ranges==='object'&&!Array.isArray(ranges)&&Object.keys(ranges).length===keys.length&&keys.every(k=>Object.hasOwn(ranges,k)),'INVALID_MONTE_CARLO_RANGES')
 const lower={},upper={}
 for(const k of keys){
  const v=ranges[k]
  check(Array.isArray(v)&&v.length===2&&v.every(Number.isSafeInteger)&&v[0]<=v[1],'INVALID_MONTE_CARLO_RANGE',k)
  lower[k]=v[0];upper[k]=v[1]
 }
 validateStress(lower);validateStress(upper)
 return {seed:input.seed,samples:input.samples,dependence:input.dependence,ranges:Object.fromEntries(keys.map(k=>[k,[lower[k],upper[k]]])),rules}
}
export function parseMonteCarloParams(q){
 const one=k=>{const a=q.getAll(k);check(a.length===1,'INVALID_MONTE_CARLO_PARAMETER',k);return a[0]}
 const integer=k=>{const v=one(k);check(/^-?\d{1,10}$/.test(v),'INVALID_MONTE_CARLO_PARAMETER',k);return Number(v)}
 return validateMonteCarlo({seed:integer('seed'),samples:integer('samples'),dependence:one('dependence'),ranges:Object.fromEntries(keys.map(k=>[k,[integer(k+'_low'),integer(k+'_high')]])),rules:parseRiskParams(q)})
}
// Versioned counter-based deterministic stream. Rejection removes modulo bias;
// no floating point is used to select integer shocks.
function randomStream(seed){
 let counter=0,block=Buffer.alloc(0),offset=0
 return ()=>{
  if(offset===block.length){
   const input=Buffer.alloc(12);input.writeUInt32BE(seed,0);input.writeBigUInt64BE(BigInt(counter++),4)
   block=createHash('sha256').update('agro-fi-mc-v1\0').update(input).digest();offset=0
  }
  const value=block.readUInt32BE(offset);offset+=4;return value
 }
}
const WIDTH=4294967296
function uniform(next,span){
 if(span===1)return 0
 const bound=WIDTH-WIDTH%span
 let x;do{x=next()}while(x>=bound)
 return x%span
}
export function generateMonteCarloVectors(input){
 const policy=validateMonteCarlo(input),next=randomStream(policy.seed),vectors=[]
 for(let i=0;i<policy.samples;i++){
  // The common factor is one shared 32-bit quantile, mapped monotonically.
  // Unlike independent mode, this explicitly couples all numeric shocks.
  const factor=policy.dependence==='common_factor'?BigInt(next()):null
  const stress=Object.fromEntries(keys.map(k=>{
   const [lo,hi]=policy.ranges[k],span=hi-lo+1
   return [k,lo+(factor===null?uniform(next,span):Number(factor*BigInt(span)/4294967296n))]
  }))
  vectors.push(stress)
 }
 return vectors
}
export function empiricalMoneyDistribution(rows){
 check(Array.isArray(rows)&&rows.length>=1&&rows.length<=128&&rows.every(r=>r&&Number.isSafeInteger(r.count)&&r.count>0&&r.count<=128),'INVALID_MONTE_CARLO_SAMPLE')
 const n=rows.reduce((s,r)=>s+r.count,0)
 check(n>=1&&n<=128,'INVALID_MONTE_CARLO_SAMPLE')
 const sorted=rows.map(r=>({amount:money(r.amount),count:BigInt(r.count)})).sort((a,b)=>a.amount<b.amount?-1:a.amount>b.amount?1:0)
 const N=BigInt(n),sum=sorted.reduce((s,r)=>s+r.amount*r.count,0n)
 function quantile(p){
  let mass=0n
  for(const r of sorted){mass+=r.count;if(mass*100n>=N*BigInt(p))return fmt(r.amount)}
  throw new ProjectionError('MONTE_CARLO_QUANTILE_FAILED')
 }
 function tail(upper=false){
  // In units of 1/20 of an observation, the 5% tail has exactly N units.
  let remaining=N,total=0n
  for(const r of upper?[...sorted].reverse():sorted){
   const available=r.count*20n,take=available<remaining?available:remaining
   total+=r.amount*take;remaining-=take;if(!remaining)break
  }
  check(remaining===0n,'MONTE_CARLO_TAIL_FAILED')
  return fmt(round(total,N))
 }
 return {expected:fmt(round(sum,N)),minimum:fmt(sorted[0].amount),maximum:fmt(sorted.at(-1).amount),p05:quantile(5),p50:quantile(50),p95:quantile(95),lower_tail_mean_5_percent:tail(),upper_tail_mean_5_percent:tail(true),observations:n}
}
function exposure(rows,total,predicate){
 let known=0,unknown=0
 for(const row of rows){const s=row.result?predicate(row.result):'unknown';check(['pass','breach','unknown'].includes(s),'MONTE_CARLO_RISK_FAILED');if(s==='breach')known+=row.count;if(s==='unknown')unknown+=row.count}
 check(known+unknown<=total,'MONTE_CARLO_SAMPLE_COVERAGE_FAILED')
 return {known_event_count:known,unknown_count:unknown,samples:total,lower_count:known,upper_count:known+unknown,exact_count:unknown===0?known:null}
}
// Shared trajectory preparation for analysis and financing. Compile at most
// one path per distinct vector and stream projections rather than retaining
// all full voucher ledgers. Additional work is budgeted before any trajectory.
export function prepareMonteCarloPaths(statement,replay,input,workMultiplier=1){
 const policy=validateMonteCarlo(input),r=replay?.revision
 check([1,4,6].includes(workMultiplier),'INVALID_MONTE_CARLO_WORK_MULTIPLIER')
 check(r?.status==='saved_inputs'&&r.operating_source&&r.organization_id===statement.organization_id&&r.classification_version_id===statement.classification.id,'MONTE_CARLO_SOURCE_REQUIRED')
 const verified=verifyOperatingPlanLink(statement,r.operating_source,r.months,r.events)
 check(verified.manual_event_ids.length===0,'MONTE_CARLO_MANUAL_EVENTS_UNSUPPORTED')
 const plan=r.operating_source.plan,rows=plan.sales.length+plan.purchases.length+plan.expenses.length+plan.opening_settlements.length
 const draws=generateMonteCarloVectors(policy),unique=new Map()
 for(const stress of draws){const key=keys.map(k=>stress[k]).join(',');if(unique.has(key))unique.get(key).count++;else unique.set(key,{stress,count:1})}
 const eventBound=plan.sales.reduce((n,x)=>n+3+x.collection_terms.length,0)+plan.purchases.reduce((n,x)=>n+1+x.payment_terms.length,0)+plan.expenses.reduce((n,x)=>n+1+x.payment_terms.length,0)+plan.opening_settlements.length
 const work=workMultiplier*(unique.size+1)*(eventBound+rows+r.months*31)
 check(work<=60000,'MONTE_CARLO_WORK_LIMIT',{work,limit:60000,unique_vectors:unique.size})
 const original=compileOperatingPlan(statement,plan)
 const sample_sha256=createHash('sha256').update(JSON.stringify({version:1,revision_id:r.revision_id,input_sha256:r.input_sha256,policy,draws}),'utf8').digest('hex')
 function* paths(predicate=()=>true){
  for(const row of unique.values()){
   if(!predicate(row))continue
   let compiled
   try{compiled=keys.every(k=>row.stress[k]===0)?original:compileOperatingPlan(statement,applyOperatingStress(plan,row.stress))}
   catch(e){if(!isStressDomainError(e))throw e;yield {...row,status:'invalid_assumption',compiled:null,error:e.code};continue}
   check(compiled.projection.months.length===original.projection.months.length&&compiled.projection.months.every((m,i)=>m.month_start===original.projection.months[i].month_start),'MONTE_CARLO_MONTH_FAILED')
   yield {...row,status:'calculated',compiled,error:null}
  }
 }
 return {policy,original,paths,unique_vectors:unique.size,work_units:work,sample_sha256}
}
export function evaluateMonteCarlo(statement,replay,input){
 const prepared=prepareMonteCarloPaths(statement,replay,input),{policy,original,sample_sha256}=prepared,r=replay.revision
 const baseline=summarizeJointProjection(original,policy.rules)
 const outcomes=Array.from(prepared.paths(),({compiled,...row})=>({...row,result:compiled?(compiled===original?baseline:summarizeJointProjection(compiled,policy.rules)):null}))
 const invalid=outcomes.reduce((n,r)=>n+(r.result?0:r.count),0),total=policy.samples
 check(outcomes.reduce((n,r)=>n+r.count,0)===total,'MONTE_CARLO_SAMPLE_COVERAGE_FAILED')
 const ruleKeys=Object.keys(policy.rules),bound=fn=>exposure(outcomes,total,fn)
 const distributions=(i=null)=>invalid?null:Object.fromEntries(metrics.map(k=>[k,empiricalMoneyDistribution(outcomes.map(r=>({amount:i===null?r.result[k]:r.result.months[i][k],count:r.count})))]))
 const events={net_loss:bound(r=>money(r.net_profit)<0n?'breach':'pass'),cash_shortfall:bound(r=>money(r.funding_gap)>0n?'breach':'pass'),operational_review:bound(r=>r.operational_issues>0?'breach':'pass'),any_risk_breach:bound(r=>r.risk_status)}
 const rule_events=Object.fromEntries(ruleKeys.map(k=>[k,bound(r=>r.rule_status[k])]))
 const months=baseline.months.map((m,i)=>({month_start:m.month_start,distributions:distributions(i),risk_breach:bound(r=>r.months[i].risk_status),rules:Object.fromEntries(ruleKeys.map(k=>[k,bound(r=>r.months[i].rule_status[k])]))}))
 for(const m of months){
  check(m.risk_breach.lower_count<=events.any_risk_breach.lower_count&&m.risk_breach.upper_count<=events.any_risk_breach.upper_count,'MONTE_CARLO_PATH_FAILED')
  for(const k of ruleKeys)check(m.rules[k].lower_count<=rule_events[k].lower_count&&m.rules[k].upper_count<=rule_events[k].upper_count,'MONTE_CARLO_PATH_FAILED')
 }
 const simulation={schema_version:1,source:'seeded_operating_monte_carlo',organization_id:r.organization_id,scenario_id:r.scenario_id,revision_id:r.revision_id,input_sha256:r.input_sha256,sample_sha256,classification_version_id:r.classification_version_id,currency_code:statement.currency_code,start_month:original.projection.start_month,end_month_exclusive:original.projection.end_month_exclusive,policy,status:invalid?'incomplete_samples':'complete',baseline,coverage:{samples:total,calculated_samples:total-invalid,invalid_samples:invalid,unique_vectors:prepared.unique_vectors,work_units:prepared.work_units},outcomes:outcomes.map(({result,...row})=>({...row,result:result?Object.fromEntries([...metrics,'risk_status','operational_issues'].map(k=>[k,result[k]])):null})),events,rule_events,distributions:distributions(),months,policies:{sampling:'version_1_sha256_counter_seeded; integer_uniform_marginals; independent_mode_rejection; common_factor_mode_shared_32_bit_quantile',dependence:'explicit_assumption_not_estimated_correlation',frequency:'empirical_sample_counts_not_calibrated_probabilities_or_confidence_intervals',invalid:'retain_invalid_samples; no_renormalization_or_monetary_distribution',quantiles:'empirical_inverse_cdf; exact_fractional_5_percent_tail',deduplication:'compile_equal_vectors_once_preserve_multiplicity',work:'maximum_60000_work_units_and_128_samples',official_ledger_writes:0}}
 return {...simulation,sampling_diagnostics:analyzeSamplingUncertainty(simulation)}
}
export async function loadMonteCarlo(client,org,scenario,revision,input){
 check([org,scenario,revision].every(v=>typeof v==='string'&&uuid.test(v)),'INVALID_MONTE_CARLO_SCOPE')
 const replay=await replayScenarioRevision(client,org,scenario,revision)
 if(!replay)return null
 const r=replay.revision,statement=await loadApprovedStatements(client,org,r.period_id,r.classification_version_id)
 check(statement,'MONTE_CARLO_SOURCE_REQUIRED')
 return evaluateMonteCarlo(statement,replay,input)
}
