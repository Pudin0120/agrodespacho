import {moneyToMinor,minorToMoney} from './foundation.mjs'
import {ProjectionError} from './projection-ledger.mjs'
import {compileOperatingPlan} from './operating-plan.mjs'
import {verifyOperatingPlanLink} from './operating-source.mjs'
import {analyzeProjectedIndicators} from './indicators.mjs'
import {analyzeProjectionLiquidity} from './liquidity-analysis.mjs'
import {loadApprovedStatements} from './historical-statements.mjs'
import {replayScenarioRevision} from './scenario-replay.mjs'
const check=(ok,code,detail=null)=>{if(!ok)throw new ProjectionError(code,detail)}
const keys=['sales_price_bps','sales_quantity_bps','sales_unit_cost_bps','purchase_unit_cost_bps','expense_bps','collection_delay_days']
const fmt=minorToMoney
const money=moneyToMinor
export const stressDefinitions=Object.freeze({sales_price_bps:'Precio unitario de venta',sales_quantity_bps:'Cantidad vendida',sales_unit_cost_bps:'Costo unitario de venta',purchase_unit_cost_bps:'Costo unitario de compra',expense_bps:'Gastos operativos',collection_delay_days:'Días adicionales de recaudo'})
export function validateStress(s){
 check(s&&typeof s==='object'&&!Array.isArray(s)&&Object.keys(s).length===keys.length&&keys.every(k=>Object.hasOwn(s,k)),'INVALID_STRESS_INPUT')
 for(const k of keys){const v=s[k];check(Number.isSafeInteger(v)&&(k==='collection_delay_days'?v>=0&&v<=365:v>=-9000&&v<=20000),'INVALID_STRESS_VALUE',k)}
 return {...s}
}
// A verified base can fail to compile after a valid driver change only in
// specific bounded domains. Never disguise a broken accounting invariant or
// an unexpected programming failure as a low-probability invalid assumption.
const stressDomainErrors=new Set(['STRESS_AMOUNT_OVERFLOW','STRESS_QUANTITY_OUT_OF_RANGE','STRESS_MATURITY_OUT_OF_RANGE','PLAN_NET_ROUNDS_TO_ZERO','PLAN_AMOUNT_OVERFLOW','INVALID_PLAN_MONEY','OPERATING_PLAN_EVENT_LIMIT','OPERATING_PLAN_DATE_OVERFLOW'])
export function isStressDomainError(e){return e instanceof ProjectionError&&stressDomainErrors.has(e.code)}
const change=(n,bps)=>(n*BigInt(10000+bps)+5000n)/10000n
function price(v,bps){const n=change(money(v),bps);check(n<10n**24n,'STRESS_AMOUNT_OVERFLOW');return fmt(n)}
function qty(v,bps){
 const [w,f='']=v.split('.'),n=change(BigInt(w)*1000n+BigInt(f.padEnd(3,'0')),bps)
 check(n>0n&&n<10n**18n,'STRESS_QUANTITY_OUT_OF_RANGE')
 return String(n/1000n)+'.'+String(n%1000n).padStart(3,'0')
}
export function applyOperatingStress(plan,input){
 const s=validateStress(input)
 return {...plan,
  sales:plan.sales.map(r=>({...r,quantity:qty(r.quantity,s.sales_quantity_bps),unit_price:price(r.unit_price,s.sales_price_bps),unit_cost:price(r.unit_cost,s.sales_unit_cost_bps),collection_terms:r.collection_terms.map(t=>{const lag_days=t.lag_days+s.collection_delay_days;check(lag_days<=730,'STRESS_MATURITY_OUT_OF_RANGE',r.id);return {...t,lag_days}})})),
  purchases:plan.purchases.map(r=>({...r,unit_cost:price(r.unit_cost,s.purchase_unit_cost_bps),payment_terms:r.payment_terms.map(t=>({...t}))})),
  expenses:plan.expenses.map(r=>({...r,amount:price(r.amount,s.expense_bps),payment_terms:r.payment_terms.map(t=>({...t}))})),
  opening_settlements:plan.opening_settlements.map(r=>({...r}))
 }
}
function summarize(compiled){
 const p=compiled.projection,i=analyzeProjectedIndicators(p),l=analyzeProjectionLiquidity(p)
 const sum=k=>fmt(p.months.reduce((n,m)=>n+money(m.income_statement[k]),0n))
 const tail=(stage)=>fmt(compiled.scheduled_after_horizon.filter(x=>x.stage===stage).reduce((n,x)=>n+money(x.amount),0n))
 return {status:p.status,operational_issues:p.summary.operational_issues,operating_revenue:sum('operating_revenue'),operating_profit:sum('operating_profit'),net_profit:p.summary.total_net_profit,closing_cash:p.summary.cash_flow.closing_cash,minimum_cash:p.summary.cash_flow.minimum_cash,funding_gap:p.summary.cash_flow.maximum_funding_gap,working_capital:p.summary.closing_balance_sheet.working_capital,closing_receivables:p.summary.closing_balance_sheet.buckets.trade_receivables,collections_after_horizon:tail('collection'),payments_after_horizon:tail('payment'),negative_close_days:l.summary.negative_close.days,minimum_date:l.summary.minimum_date,months:p.months.map((m,index)=>({month_start:m.month_start,revenue:m.income_statement.operating_revenue,net_profit:m.income_statement.net_profit,closing_cash:m.cash_flow.closing_cash,funding_gap:m.cash_flow.funding_gap,net_margin:i.periods[index].metrics.net_margin.value}))}
}
const monetary=['operating_revenue','operating_profit','net_profit','closing_cash','minimum_cash','funding_gap','working_capital','closing_receivables','collections_after_horizon','payments_after_horizon']
export const zeroStress=Object.freeze(Object.fromEntries(keys.map(k=>[k,0])))
export function runOperatingSensitivity(statement,replay,input){
 const s=validateStress(input),r=replay?.revision
 check(r?.operating_source&&r.status==='saved_inputs'&&r.organization_id===statement.organization_id&&r.classification_version_id===statement.classification.id,'STRESS_OPERATING_SOURCE_REQUIRED')
 const verified=verifyOperatingPlanLink(statement,r.operating_source,r.months,r.events)
 // No silent rescheduling or loss of manually inserted funding. Until explicit
 // sequencing policies exist, only fully generated scenarios are eligible.
 check(verified.manual_event_ids.length===0,'STRESS_MANUAL_EVENTS_UNSUPPORTED')
 const plan=r.operating_source.plan,base=summarize(compileOperatingPlan(statement,plan))
 const cases=[{key:'combined',input:s},...keys.filter(k=>s[k]!==0).map(k=>({key:k,input:{...zeroStress,[k]:s[k]}}))]
 const variants=cases.map(c=>{
  try{
   const modified=applyOperatingStress(plan,c.input),result=summarize(compileOperatingPlan(statement,modified))
   return {key:c.key,input:c.input,status:'calculated',result,delta:Object.fromEntries(monetary.map(k=>[k,fmt(money(result[k])-money(base[k]))])),error:null}
  }catch(e){
   if(!isStressDomainError(e))throw e
   return {key:c.key,input:c.input,status:'invalid_assumption',result:null,delta:null,error:e.code}
  }
 })
 return {schema_version:1,source:'deterministic_operating_sensitivity',organization_id:r.organization_id,scenario_id:r.scenario_id,revision_id:r.revision_id,classification_version_id:r.classification_version_id,currency_code:statement.currency_code,base,variants,policies:{probability:'not_estimated',purchase_quantity:'unchanged',tax_rates:'unchanged',opening_settlements:'unchanged',manual_events:'not_supported',rounding:'per_driver_then_compiler',official_ledger_writes:0}}
}
export function parseStressParams(params){
 const input={}
 for(const k of keys){
  const values=params.getAll(k)
  check(values.length===1&&/^-?\d{1,5}$/.test(values[0]),'INVALID_STRESS_VALUE',k)
  input[k]=Number(values[0])
 }
 return validateStress(input)
}
export async function loadOperatingSensitivity(client,org,scenario,revision,input){
 const replay=await replayScenarioRevision(client,org,scenario,revision)
 if(!replay)return null
 const r=replay.revision,statement=await loadApprovedStatements(client,org,r.period_id,r.classification_version_id)
 check(statement,'STRESS_OPERATING_SOURCE_REQUIRED')
 return runOperatingSensitivity(statement,replay,input)
}
