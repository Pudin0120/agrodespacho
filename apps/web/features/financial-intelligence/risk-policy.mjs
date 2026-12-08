import {ProjectionError} from './projection-ledger.mjs'
import {analyzeProjectionLiquidity} from './liquidity-analysis.mjs'
import {analyzeProjectedIndicators} from './indicators.mjs'
import {replayScenarioRevision} from './scenario-replay.mjs'
const check=(ok,code,detail=null)=>{if(!ok)throw new ProjectionError(code,detail)}
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
export const riskDefinitions=Object.freeze(Object.fromEntries([
 ['minimum_cash','Efectivo mínimo observado','money','min',true,'liquidity'],
 ['working_capital','Capital de trabajo al cierre','money','min',true,'indicator'],
 ['funding_gap','Déficit máximo frente a cero','money','max',false,'liquidity'],
 ['negative_close_days','Días con cierre negativo','days','max',false,'liquidity'],
 ['current_ratio','Liquidez corriente','multiple','min',false,'indicator'],
 ['debt_to_equity','Deuda financiera / patrimonio','multiple','max',false,'indicator'],
 ['liabilities_to_assets','Pasivos / activos','percent','max',false,'indicator'],
 ['net_margin','Margen neto','percent','min',true,'indicator'],
 ['interest_coverage_proxy','Cobertura financiera aproximada','multiple','min',true,'indicator'],
 ['operating_cash_to_revenue','Conversión operativa a efectivo','percent','min',true,'indicator'],
 ['cash_conversion_cycle_proxy','Ciclo de caja aproximado','days','max',true,'indicator']
].map(([key,label,unit,direction,signed,source])=>[key,Object.freeze({label,unit,direction,signed,source})])))
function places(def){return def.unit==='multiple'?4:2}
function minor(v,def,threshold=false){
 const digits=places(def)
 const whole=threshold?(def.unit==='money'?22:8):38
 const expression=new RegExp('^-?\\d{1,'+whole+'}(?:\\.\\d{1,'+digits+'})?$')
 check(typeof v==='string'&&expression.test(v),'INVALID_RISK_DECIMAL')
 const [w,f='']=v.replace(/^-/,'').split('.'),n=BigInt(w)*10n**BigInt(digits)+BigInt(f.padEnd(digits,'0'))
 return v.startsWith('-')?-n:n
}
function decimal(n,def){
 const digits=places(def),scale=10n**BigInt(digits),abs=n<0n?-n:n
 return (n<0n?'-':'')+String(abs/scale)+'.'+String(abs%scale).padStart(digits,'0')
}
export function validateRiskRules(rules){
 check(rules&&typeof rules==='object'&&!Array.isArray(rules)&&Object.keys(rules).length>=1&&Object.keys(rules).length<=Object.keys(riskDefinitions).length,'INVALID_RISK_RULES')
 const out={}
 for(const key of Object.keys(rules))check(Object.hasOwn(riskDefinitions,key),'UNKNOWN_RISK_RULE',key)
 for(const [key,d] of Object.entries(riskDefinitions))if(Object.hasOwn(rules,key)){
  const n=minor(rules[key],d,true)
  check(d.signed||n>=0n,'INVALID_RISK_THRESHOLD',key)
  if(key==='negative_close_days')check(n%100n===0n&&n<=3100n,'INVALID_RISK_THRESHOLD',key)
  out[key]=decimal(n,d)
 }
 return out
}
export function parseRiskParams(q){
 const rules={}
 for(const key of Object.keys(riskDefinitions)){
  const values=q.getAll(key)
  check(values.length<=1,'DUPLICATE_RISK_RULE',key)
  if(values.length&&values[0]!=='')rules[key]=values[0]
 }
 return validateRiskRules(rules)
}
function readMetric(key,d,indicators,liquidity){
 if(d.source==='indicator')return indicators[key]
 if(key==='negative_close_days')return {value:String(liquidity.negative_close.days),reason:null}
 return {value:liquidity[key],reason:null}
}
export function evaluateRiskPolicy(projection,rulesInput){
 const rules=validateRiskRules(rulesInput),ind=analyzeProjectedIndicators(projection),liq=analyzeProjectionLiquidity(projection)
 const keys=Object.keys(rules),track=Object.fromEntries(keys.map(key=>[key,{pass_months:0,breach_months:0,unknown_months:0,first_breach_month:null,last_breach_month:null,longest_breach_run:0,current_run:0,worst:null}]))
 const months=ind.periods.map((period,i)=>{
  check(period.month_start===liq.months[i].month_start,'RISK_SOURCE_SCOPE_MISMATCH')
  const values={}
  for(const key of keys){
   const d=riskDefinitions[key],t=track[key],metric=readMetric(key,d,period.metrics,liq.months[i]),threshold=minor(rules[key],d)
   if(!metric||metric.value===null){
    t.unknown_months++;t.current_run=0
    values[key]={status:'unknown',value:null,threshold:rules[key],distance:null,reason:metric?.reason??'metric_unavailable'};continue
   }
   const actual=minor(metric.value,d)
   const distance=d.direction==='min'?actual-threshold:threshold-actual
   const breach=distance<0n
   if(breach){t.breach_months++;t.first_breach_month??=period.month_start;t.last_breach_month=period.month_start;t.current_run++;t.longest_breach_run=Math.max(t.longest_breach_run,t.current_run)}
   else{t.pass_months++;t.current_run=0}
   if(t.worst===null||distance<t.worst.distance)t.worst={month_start:period.month_start,value:decimal(actual,d),distance}
   values[key]={status:breach?'breach':'pass',value:decimal(actual,d),threshold:rules[key],distance:decimal(distance,d),reason:null}
  }
  const statuses=Object.values(values).map(v=>v.status)
  return {month_start:period.month_start,status:statuses.includes('breach')?'breach':statuses.includes('unknown')?'unknown':'pass',values}
 })
 const summary=Object.fromEntries(keys.map(key=>{
  const {current_run,worst,...t}=track[key],d=riskDefinitions[key]
  check(t.pass_months+t.breach_months+t.unknown_months===months.length,'RISK_COVERAGE_MISMATCH',key)
  return [key,{...t,threshold:rules[key],unit:d.unit,direction:d.direction,worst:worst?{...worst,distance:decimal(worst.distance,d)}:null,status:t.breach_months>0?'breach':t.unknown_months>0?'unknown':'pass'}]
 }))
 const totals={pass_months:months.filter(m=>m.status==='pass').length,breach_months:months.filter(m=>m.status==='breach').length,unknown_months:months.filter(m=>m.status==='unknown').length}
 return {schema_version:1,source:'explicit_monthly_financial_risk_policy',organization_id:projection.organization_id,scenario_id:projection.scenario_id,classification_version_id:projection.classification_version_id,currency_code:projection.currency_code,start_month:projection.start_month,end_month_exclusive:projection.end_month_exclusive,rules,summary,coverage:{...totals,horizon_months:months.length,status:totals.breach_months?'breach':totals.unknown_months?'unknown':'pass'},months,policies:{thresholds:'user_defined_not_benchmarks_or_contractual_covenants',evaluation:'inclusive_limits_monthly; breach_overrides_unknown',missing:'unknown_never_pass',distance:'positive_inside_limit_negative_breach',rounded_ratios:'compared_using_displayed_precision',funding:'baseline_only_no_automatic_financing',official_ledger_writes:0}}
}
export async function loadRiskPolicy(client,org,scenario,revision,rules){
 check([org,scenario,revision].every(v=>typeof v==='string'&&uuid.test(v)),'INVALID_RISK_SCOPE')
 const replay=await replayScenarioRevision(client,org,scenario,revision)
 if(!replay)return null
 return {revision_id:replay.revision.revision_id,input_sha256:replay.revision.input_sha256,...evaluateRiskPolicy(replay.projection,rules)}
}
