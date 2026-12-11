import {createHash} from 'node:crypto'
import {moneyToMinor,minorToMoney,taxonomy} from './foundation.mjs'
import {ProjectionError} from './projection-ledger.mjs'
import {nextMonth} from './closed-ledger.mjs'
import {budgetMetrics,budgetVariance} from './budget-comparison.mjs'
import {loadFormalBudgetComparison} from './budget-governance.mjs'
const money=moneyToMinor,fmt=minorToMoney
const check=(ok,code)=>{if(!ok)throw new ProjectionError(code)}
const month=/^(?!0000)\d{4}-(0[1-9]|1[0-2])-01$/
const own=(o,k)=>!!o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===k.length&&k.every(x=>Object.hasOwn(o,x))
const abs=n=>n<0n?-n:n
const round=(n,d)=>(n<0n?-1n:1n)*((abs(n)+d/2n)/d)
const revenues=['agricultural_sales','commission_revenue','other_operating_revenue']
const costs=Object.keys(taxonomy).filter(k=>taxonomy[k]==='cost')
const expenses=['personnel_expense','administrative_expense','commercial_expense','depreciation_amortization','other_expense']
const buckets=Object.keys(taxonomy).filter(k=>['income','cost','expense'].includes(taxonomy[k]))
const metrics=budgetMetrics.filter(d=>d.type==='income')
const keys=['through_month','revenue_bps','direct_cost_bps','cash_eligible_opex_bps']
export function validateOutlookPolicy(p){
 check(own(p,keys)&&(p.through_month===null||typeof p.through_month==='string'&&month.test(p.through_month))&&keys.slice(1).every(k=>Number.isSafeInteger(p[k])&&p[k]>=-9000&&p[k]<=20000),'INVALID_OUTLOOK_POLICY')
 return Object.fromEntries(keys.map(k=>[k,p[k]]))
}
export function parseOutlookParams(q){
 const v={}
 for(const k of keys){const a=q.getAll(k);check(a.length===1,'INVALID_OUTLOOK_PARAMETER');v[k]=a[0]}
 for(const k of keys.slice(1)){check(/^-?\d{1,5}$/.test(v[k]),'INVALID_OUTLOOK_PARAMETER');v[k]=Number(v[k])}
 v.through_month=v.through_month==='none'?null:v.through_month
 return validateOutlookPolicy(v)
}
export function encodeOutlookParams(input){
 const p=validateOutlookPolicy(input)
 return new URLSearchParams(Object.fromEntries(keys.map(k=>[k,p[k]===null?'none':String(p[k])])))
}
function statement(b){
 const sum=ks=>ks.reduce((n,k)=>n+b[k],0n)
 const revenue=sum(revenues),direct=sum(costs),contribution=revenue-direct,opex=sum(expenses),operating=contribution-opex,finance=b.finance_income-b.finance_expense,tax=b.income_tax_expense
 const net=operating+finance+b.other_income-tax
 check(net===sum(buckets.filter(k=>taxonomy[k]==='income'))-sum(buckets.filter(k=>['cost','expense'].includes(taxonomy[k]))),'OUTLOOK_RESULT_RECONCILIATION_FAILED')
 return {operating_revenue:revenue,direct_costs:direct,direct_contribution:contribution,operating_expenses:opex,operating_profit:operating,operating_profit_before_depreciation_amortization:operating+b.depreciation_amortization,finance_net:finance,income_tax:tax,net_profit:net}
}
function readBuckets(m,field){
 const values=Object.fromEntries(buckets.map(k=>[k,money(m.income_buckets[k][field])]))
 const derived=statement(values)
 for(const d of metrics)check(derived[d.key]===money(m.metrics[d.key][field]),'OUTLOOK_SOURCE_RECONCILIATION_FAILED')
 return values
}
function revise(values,p){
 return Object.fromEntries(Object.entries(values).map(([k,v])=>{
  const bps=revenues.includes(k)?p.revenue_bps:costs.includes(k)?p.direct_cost_bps:expenses.includes(k)&&k!=='depreciation_amortization'?p.cash_eligible_opex_bps:0
  return [k,round(v*BigInt(10000+bps),10000n)]
 }))
}
export function buildBudgetOutlook(formal,input){
 const p=validateOutlookPolicy(input),b=formal?.budget,c=formal?.comparison
 check(formal?.source==='formal_budget_vs_approved_closed_ledger'&&['approved','superseded'].includes(b?.status)&&c?.source==='scenario_reference_vs_approved_closed_ledger'&&c.organization_id===b.organization_id&&c.currency_code===b.currency_code&&c.scenario_revision_id===b.scenario_revision_id&&c.start_month===b.start_month&&c.end_month_exclusive===b.end_month_exclusive&&Array.isArray(c.months)&&c.months.length>=1&&c.months.length<=36,'INVALID_OUTLOOK_SOURCE')
 let cursor=c.start_month
 for(const m of c.months){check(m.month_start===cursor,'OUTLOOK_SCOPE_MISMATCH');cursor=nextMonth(cursor)}
 check(cursor===c.end_month_exclusive&&(p.through_month===null||c.months.some(m=>m.month_start===p.through_month)),'OUTLOOK_SCOPE_MISMATCH')
 const required=m=>p.through_month!==null&&m.month_start<=p.through_month
 const reasons=c.months.flatMap(m=>{
  if(required(m)&&(m.status!=='comparable'||m.continuity!=='verified'||!m.period_id||!m.classification_version_id))return [{month_start:m.month_start,code:'required_actual_not_comparable'}]
  if(!required(m)&&(m.status!=='no_close_snapshot'||m.period_id!==null||m.classification_version_id!==null))return [{month_start:m.month_start,code:'closed_period_after_cutoff'}]
  return []
 })
 const source_months=c.months.map(m=>({month_start:m.month_start,status:m.status,continuity:m.continuity,period_id:m.period_id,classification_version_id:m.classification_version_id,required_actual:required(m)}))
 const scope={schema_version:1,source:'approved_budget_rolling_income_outlook',organization_id:b.organization_id,budget_id:b.id,budget_title:b.title,budget_status:b.status,scenario_revision_id:b.scenario_revision_id,scenario_input_sha256:b.scenario_input_sha256,currency_code:b.currency_code,start_month:c.start_month,end_month_exclusive:c.end_month_exclusive,policy:p,source_months,blockers:reasons,actual_months:source_months.filter(m=>m.required_actual&&m.status==='comparable'&&m.continuity==='verified').length,planned_months:source_months.filter(m=>!m.required_actual).length,policies:{scope:'income_statement_only_not_integrated_cash_or_balance_sheet_forecast',cutoff:'all_required_actuals_must_be_continuous_approved_and_no_known_closed_month_may_be_replaced',remaining:'budget_bucket_amounts_with_explicit_signed_bps_adjustments; not_a_probability_forecast',tax_finance_depreciation_other_income:'unchanged_budget_values_in_remaining_months_no_automatic_tax_or_financing_model',rounding:'each_month_and_bucket_to_minor_units_then_reconcile_income_metrics',status:'no_budget_replacement_no_official_ledger_writes',official_ledger_writes:0}}
 if(reasons.length)return {...scope,status:'blocked',months:null,summary:null,fingerprint:null}
 const raw=c.months.map(m=>{
  const baseBuckets=readBuckets(m,'budget'),actual=required(m),actualBuckets=actual?readBuckets(m,'actual'):null,updated=actual?actualBuckets:revise(baseBuckets,p)
  return {month_start:m.month_start,source:actual?'approved_actual':'adjusted_budget_hypothesis',classification_version_id:m.classification_version_id,original:statement(baseBuckets),updated:statement(updated),baseBuckets,updated}
 })
 const original=Object.fromEntries(metrics.map(d=>[d.key,raw.reduce((n,m)=>n+m.original[d.key],0n)]))
 const actual=Object.fromEntries(metrics.map(d=>[d.key,raw.filter(m=>m.source==='approved_actual').reduce((n,m)=>n+statement(m.updated)[d.key],0n)]))
 const remaining=Object.fromEntries(metrics.map(d=>[d.key,raw.filter(m=>m.source!=='approved_actual').reduce((n,m)=>n+statement(m.updated)[d.key],0n)]))
 const summary=Object.fromEntries(metrics.map(d=>{
  const k=d.key,total=actual[k]+remaining[k]
  return [k,{original_budget:fmt(original[k]),actual_to_cutoff:scope.actual_months?fmt(actual[k]):null,remaining_hypothesis:scope.planned_months?fmt(remaining[k]):null,outlook:fmt(total),variance:budgetVariance(fmt(total),fmt(original[k]),d.direction)}]
 }))
 const months=raw.map(m=>{
  const forecast=statement(m.updated)
  return {month_start:m.month_start,source:m.source,classification_version_id:m.classification_version_id,metrics:Object.fromEntries(metrics.map(d=>[d.key,budgetVariance(fmt(forecast[d.key]),fmt(m.original[d.key]),d.direction)])),income_buckets:Object.fromEntries(buckets.map(k=>[k,{original_budget:fmt(m.baseBuckets[k]),outlook:fmt(m.updated[k])}]))}
 })
 const report={...scope,status:'calculated',months,summary}
 return {...report,fingerprint:createHash('sha256').update(JSON.stringify(report),'utf8').digest('hex')}
}
export async function loadBudgetOutlook(client,org,budget,input,pins={}){
 const formal=await loadFormalBudgetComparison(client,org,budget,pins)
 return formal?buildBudgetOutlook(formal,input):null
}
