import {createHash} from 'node:crypto'
import {moneyToMinor,minorToMoney} from './foundation.mjs'
import {ProjectionError} from './projection-ledger.mjs'
import {nextMonth} from './closed-ledger.mjs'
import {compileOperatingPlan} from './operating-plan.mjs'
import {verifyOperatingPlanLink} from './operating-source.mjs'
import {applyOperatingStress,validateStress,isStressDomainError} from './operating-sensitivity.mjs'
import {loadApprovedStatements} from './historical-statements.mjs'
import {replayScenarioRevision} from './scenario-replay.mjs'
import {analyzeProjectionLiquidity} from './liquidity-analysis.mjs'
import {analyzeProjectedIndicators} from './indicators.mjs'

const check=(ok,code,detail=null)=>{if(!ok)throw new ProjectionError(code,detail)}
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const month=/^(?!0000)\d{4}-(0[1-9]|1[0-2])-01$/
const money=moneyToMinor,fmt=minorToMoney
export const macroFactors=Object.freeze({
 consumer_prices:'Nivel de precios de consumo',
 agricultural_inputs:'Nivel de precios de insumos agrícolas',
 exchange_rate:'COP por unidad de moneda extranjera',
 real_demand:'Demanda real'
})
export const macroDrivers=Object.freeze({
 sales_price_bps:'Precio de venta',
 sales_quantity_bps:'Cantidad vendida',
 sales_unit_cost_bps:'Costo de venta unitario',
 purchase_unit_cost_bps:'Costo de compra unitario',
 expense_bps:'Gastos incluidos en el plan'
})
const factors=Object.keys(macroFactors),drivers=Object.keys(macroDrivers)
const own=(o,keys)=>!!o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k))
const int=(v,min,max)=>Number.isSafeInteger(v)&&v>=min&&v<=max
const abs=n=>n<0n?-n:n
const round=(n,d)=>(n<0n?-1n:1n)*((abs(n)+d/2n)/d)
const asInt=(v,min,max)=>{check(typeof v==='string'&&/^-?\d{1,6}$/.test(v),'INVALID_MACRO_INTEGER');const n=Number(v);check(int(n,min,max),'INVALID_MACRO_INTEGER');return n}
function date(v){
 if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v))return false
 const d=new Date(v+'T00:00:00Z');return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===v
}
function source(v){
 check(own(v,['kind','title','url','as_of']),'INVALID_MACRO_SOURCE')
 if(v.kind==='hypothesis'){check(v.title===''&&v.url===''&&v.as_of==='','INVALID_MACRO_SOURCE');return {...v}}
 check(v.kind==='external'&&typeof v.title==='string'&&v.title.trim().length>=3&&v.title.trim().length<=180&&typeof v.url==='string'&&v.url.length<=500&&!/\s/.test(v.url)&&date(v.as_of),'INVALID_MACRO_SOURCE')
 let u;try{u=new URL(v.url)}catch{throw new ProjectionError('INVALID_MACRO_SOURCE')}
 check(u.protocol==='https:'&&!u.username&&!u.password&&u.hostname,'INVALID_MACRO_SOURCE')
 return {kind:v.kind,title:v.title.trim(),url:v.url,as_of:v.as_of}
}
export function validateMacroPolicy(input){
 check(own(input,['regimes','exposures','sources'])&&Array.isArray(input.regimes)&&input.regimes.length>=1&&input.regimes.length<=12&&own(input.exposures,drivers)&&own(input.sources,factors),'INVALID_MACRO_POLICY')
 const exposures=Object.fromEntries(drivers.map(d=>{
  check(own(input.exposures[d],factors),'INVALID_MACRO_EXPOSURE',d)
  const row=Object.fromEntries(factors.map(f=>{const n=input.exposures[d][f];check(int(n,-20000,20000),'INVALID_MACRO_EXPOSURE',d);return [f,n]}))
  // Bound combined exposure to avoid hidden leverage in the linear mapping.
  check(Object.values(row).reduce((n,v)=>n+Math.abs(v),0)<=20000,'MACRO_EXPOSURE_LIMIT',d)
  return [d,row]
 }))
 const sources=Object.fromEntries(factors.map(f=>[f,source(input.sources[f])]))
 let last=''
 const regimes=input.regimes.map(r=>{
  check(own(r,['month_start','shocks','collection_delay_days'])&&typeof r.month_start==='string'&&month.test(r.month_start)&&r.month_start>last&&own(r.shocks,factors)&&int(r.collection_delay_days,0,365),'INVALID_MACRO_REGIME')
  last=r.month_start
  const shocks=Object.fromEntries(factors.map(f=>{const n=r.shocks[f];check(int(n,-9000,20000),'INVALID_MACRO_SHOCK',f);return [f,n]}))
  return {month_start:r.month_start,shocks,collection_delay_days:r.collection_delay_days}
 })
 return {regimes,exposures,sources}
}
export function defaultMacroPolicy(start){
 return validateMacroPolicy({regimes:[{month_start:start,shocks:Object.fromEntries(factors.map(f=>[f,0])),collection_delay_days:0}],exposures:Object.fromEntries(drivers.map(d=>[d,Object.fromEntries(factors.map(f=>[f,0]))])),sources:Object.fromEntries(factors.map(f=>[f,{kind:'hypothesis',title:'',url:'',as_of:''}]))})
}
export function parseMacroParams(q){
 const columns=['macro_month',...factors.map(f=>'shock_'+f),'macro_delay'],values=columns.map(k=>q.getAll(k)),count=values[0].length
 check(count>=1&&count<=12&&values.every(v=>v.length===count),'INVALID_MACRO_REGIME')
 const one=k=>{const v=q.getAll(k);check(v.length===1,'INVALID_MACRO_PARAMETER',k);return v[0]}
 const regimes=values[0].map((month_start,i)=>({month_start,shocks:Object.fromEntries(factors.map((f,j)=>[f,asInt(values[j+1][i],-9000,20000)])),collection_delay_days:asInt(values.at(-1)[i],0,365)}))
 const exposures=Object.fromEntries(drivers.map(d=>[d,Object.fromEntries(factors.map(f=>[f,asInt(one('ex_'+d+'_'+f),-20000,20000)]))]))
 const sources=Object.fromEntries(factors.map(f=>[f,{kind:one('kind_'+f),title:one('title_'+f),url:one('url_'+f),as_of:one('asof_'+f)}]))
 return validateMacroPolicy({regimes,exposures,sources})
}
export function encodeMacroParams(input){
 const p=validateMacroPolicy(input),q=new URLSearchParams()
 for(const r of p.regimes){q.append('macro_month',r.month_start);for(const f of factors)q.append('shock_'+f,String(r.shocks[f]));q.append('macro_delay',String(r.collection_delay_days))}
 for(const d of drivers)for(const f of factors)q.set('ex_'+d+'_'+f,String(p.exposures[d][f]))
 for(const f of factors){const s=p.sources[f];q.set('kind_'+f,s.kind);q.set('title_'+f,s.title);q.set('url_'+f,s.url);q.set('asof_'+f,s.as_of)}
 return q
}
export function expandMacroPath(input,start,end){
 const p=validateMacroPolicy(input)
 check(month.test(start)&&month.test(end)&&start<end&&p.regimes[0].month_start===start&&p.regimes.every(r=>r.month_start<end),'MACRO_HORIZON_MISMATCH')
 const rows=[];let cursor=start,index=0
 while(cursor<end){
  check(rows.length<36,'MACRO_HORIZON_LIMIT')
  if(index+1<p.regimes.length&&p.regimes[index+1].month_start===cursor)index++
  const r=p.regimes[index],decomposition={}
  const stress=Object.fromEntries(drivers.map(d=>{
   const terms=Object.fromEntries(factors.map(f=>[f,BigInt(r.shocks[f])*BigInt(p.exposures[d][f])]))
   const numerator=Object.values(terms).reduce((n,v)=>n+v,0n),total=round(numerator,10000n)
   decomposition[d]={factor_numerators:Object.fromEntries(factors.map(f=>[f,terms[f].toString()])),denominator:10000,total_bps:Number(total)}
   return [d,Number(total)]
  }))
  stress.collection_delay_days=r.collection_delay_days
  try{validateStress(stress)}catch{throw new ProjectionError('MACRO_TRANSLATED_STRESS_OUT_OF_RANGE',{month_start:cursor,stress})}
  rows.push({month_start:cursor,regime_start:r.month_start,shocks:r.shocks,stress,decomposition})
  cursor=nextMonth(cursor)
 }
 check(index===p.regimes.length-1&&cursor===end,'MACRO_HORIZON_MISMATCH')
 return rows
}
export function applyMacroPath(plan,path){
 const by=new Map(path.map(r=>[r.month_start,r.stress]))
 const find=row=>{const stress=by.get(row.date.slice(0,7)+'-01');check(stress,'MACRO_ROW_OUT_OF_HORIZON',row.id);return stress}
 const empty={...plan,sales:[],purchases:[],expenses:[],opening_settlements:[]}
 const transform=(kind,row)=>applyOperatingStress({...empty,[kind]:[row]},find(row))[kind][0]
 return {...plan,sales:plan.sales.map(r=>transform('sales',r)),purchases:plan.purchases.map(r=>transform('purchases',r)),expenses:plan.expenses.map(r=>transform('expenses',r)),opening_settlements:plan.opening_settlements.map(r=>({...r}))}
}
const metricKeys=['operating_revenue','operating_profit','net_profit','closing_cash','minimum_cash','funding_gap','working_capital','closing_receivables','closing_inventory','collections_after_horizon','payments_after_horizon']
function summarize(compiled){
 const p=compiled.projection,liq=analyzeProjectionLiquidity(p),ind=analyzeProjectedIndicators(p)
 const total=k=>fmt(p.months.reduce((n,m)=>n+money(m.income_statement[k]),0n))
 const tail=stage=>fmt(compiled.scheduled_after_horizon.filter(r=>r.stage===stage).reduce((n,r)=>n+money(r.amount),0n))
 return {status:p.status,operational_issues:p.summary.operational_issues,operating_revenue:total('operating_revenue'),operating_profit:total('operating_profit'),net_profit:p.summary.total_net_profit,closing_cash:p.summary.cash_flow.closing_cash,minimum_cash:p.summary.cash_flow.minimum_cash,funding_gap:p.summary.cash_flow.maximum_funding_gap,working_capital:p.summary.closing_balance_sheet.working_capital,closing_receivables:p.summary.closing_balance_sheet.buckets.trade_receivables,closing_inventory:p.summary.closing_balance_sheet.buckets.inventory,collections_after_horizon:tail('collection'),payments_after_horizon:tail('payment'),negative_close_days:liq.summary.negative_close.days,minimum_date:liq.summary.minimum_date,months:p.months.map((m,i)=>({month_start:m.month_start,operating_revenue:m.income_statement.operating_revenue,operating_profit:m.income_statement.operating_profit,net_profit:m.income_statement.net_profit,closing_cash:m.cash_flow.closing_cash,minimum_cash:m.cash_flow.minimum_cash,funding_gap:m.cash_flow.funding_gap,working_capital:m.balance_sheet.working_capital,net_margin:ind.periods[i].metrics.net_margin.value}))}
}
export function evaluateMacroScenario(statement,replay,input){
 const policy=validateMacroPolicy(input),r=replay?.revision
 check(r?.status==='saved_inputs'&&r.operating_source&&r.organization_id===statement.organization_id&&r.classification_version_id===statement.classification.id&&statement.currency_code==='COP','MACRO_OPERATING_SOURCE_REQUIRED')
 const verified=verifyOperatingPlanLink(statement,r.operating_source,r.months,r.events)
 check(verified.manual_event_ids.length===0,'MACRO_MANUAL_EVENTS_UNSUPPORTED')
 const plan=r.operating_source.plan,original=compileOperatingPlan(statement,plan),start=original.projection.start_month,end=original.projection.end_month_exclusive,path=expandMacroPath(policy,start,end)
 const base=summarize(original),cases=[{key:'combined',path},...factors.filter(f=>policy.regimes.some(r=>r.shocks[f]!==0)&&drivers.some(d=>policy.exposures[d][f]!==0)).map(f=>({key:f,policy:{...policy,regimes:policy.regimes.map(r=>({...r,shocks:Object.fromEntries(factors.map(k=>[k,k===f?r.shocks[k]:0])),collection_delay_days:0}))}}))]
 if(policy.regimes.some(r=>r.collection_delay_days>0))cases.push({key:'collection_delay',policy:{...policy,regimes:policy.regimes.map(r=>({...r,shocks:Object.fromEntries(factors.map(f=>[f,0]))}))}})
 const variants=cases.map(c=>{
  try{
   const casePath=c.path??expandMacroPath(c.policy,start,end)
   const compiled=casePath.every(m=>Object.values(m.stress).every(v=>v===0))?original:compileOperatingPlan(statement,applyMacroPath(plan,casePath)),result=compiled===original?base:summarize(compiled)
   check(result.months.length===base.months.length&&result.months.every((m,i)=>m.month_start===base.months[i].month_start),'MACRO_MONTH_RECONCILIATION_FAILED')
   return {key:c.key,status:'calculated',result,delta:Object.fromEntries(metricKeys.map(k=>[k,fmt(money(result[k])-money(base[k]))])),error:null}
  }catch(e){if(!isStressDomainError(e)&&!(e instanceof ProjectionError&&e.code==='MACRO_TRANSLATED_STRESS_OUT_OF_RANGE'))throw e;return {key:c.key,status:'invalid_assumption',result:null,delta:null,error:e.code}}
 })
 const combined=variants[0],all=variants.every(v=>v.status==='calculated')
 const interaction=all?Object.fromEntries(metricKeys.map(k=>[k,fmt(money(combined.delta[k])-variants.slice(1).reduce((n,v)=>n+money(v.delta[k]),0n))])):null
 const assumption_sha256=createHash('sha256').update(JSON.stringify({version:1,revision_id:r.revision_id,input_sha256:r.input_sha256,policy}),'utf8').digest('hex')
 return {schema_version:1,source:'explicit_monthly_macro_transmission',organization_id:r.organization_id,scenario_id:r.scenario_id,revision_id:r.revision_id,classification_version_id:r.classification_version_id,currency_code:statement.currency_code,start_month:start,end_month_exclusive:end,input_sha256:r.input_sha256,assumption_sha256,policy,path,baseline:base,variants,interaction,status:all?'complete':'incomplete',policies:{shocks:'level_changes_relative_to_pinned_operating_plan_not_monthly_or_annual_growth_rates',regimes:'piecewise_constant_level_assumptions_no_automatic_compounding',transmission:'explicit_linear_exposure_matrix_signed_bps_not_estimated_elasticities',rounding:'exact_integer_products_sum_then_round_to_bps_half_away_from_zero',source:'user_declared_external_reference_or_hypothesis_not_automatically_verified_or_fetched',interactions:'combined_delta_minus_sum_of_isolated_deltas_not_causal_attribution',scope:'COP_operating_plan_only; purchases_quantity_taxes_opening_settlements_unchanged',financing:'no_automatic_rate_reset_or_credit_creation',official_ledger_writes:0}}
}
export async function loadMacroScenario(client,org,scenario,revision,input){
 check([org,scenario,revision].every(v=>typeof v==='string'&&uuid.test(v)),'INVALID_MACRO_SCOPE')
 const replay=await replayScenarioRevision(client,org,scenario,revision)
 if(!replay)return null
 const statement=await loadApprovedStatements(client,org,replay.revision.period_id,replay.revision.classification_version_id)
 check(statement,'MACRO_OPERATING_SOURCE_REQUIRED')
 return evaluateMacroScenario(statement,replay,input)
}
