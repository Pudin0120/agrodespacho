import {createHash} from 'node:crypto'
import {moneyToMinor,minorToMoney} from './foundation.mjs'
import {ProjectionError} from './projection-ledger.mjs'
import {compileOperatingPlan,allocatePaymentTerms} from './operating-plan.mjs'
import {verifyOperatingPlanLink} from './operating-source.mjs'
import {analyzeProjectionLiquidity} from './liquidity-analysis.mjs'
import {analyzeProjectedIndicators} from './indicators.mjs'
import {loadApprovedStatements} from './historical-statements.mjs'
import {replayScenarioRevision} from './scenario-replay.mjs'
import {isStressDomainError} from './operating-sensitivity.mjs'
const check=(ok,code,detail=null)=>{if(!ok)throw new ProjectionError(code,detail)}
const money=moneyToMinor,fmt=minorToMoney
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const fields=['collection_shift_days','purchase_shift_days','expense_shift_days']
const own=(o,k)=>!!o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===k.length&&k.every(x=>Object.hasOwn(o,x))
const limit=v=>Number.isSafeInteger(v)&&v>=-180&&v<=180
const zero=Object.freeze(Object.fromEntries(fields.map(k=>[k,0])))
const integer=v=>{check(typeof v==='string'&&/^-?\d{1,3}$/.test(v),'INVALID_TERMS_SHIFT');return Number(v)}
const decimal=v=>{check(typeof v==='string'&&/^\d{1,22}(?:\.\d{1,2})?$/.test(v),'INVALID_TERMS_RESERVE');return fmt(money(v))}
export function validateTermsPolicy(p){
 check(own(p,['alternatives','minimum_reserve','maximum_tail_payments','require_no_operational_issues'])&&Array.isArray(p.alternatives)&&p.alternatives.length>=1&&p.alternatives.length<=12&&typeof p.require_no_operational_issues==='boolean','INVALID_TERMS_POLICY')
 const seen=new Set()
 const alternatives=p.alternatives.map(a=>{
  check(own(a,fields)&&fields.every(k=>limit(a[k])),'INVALID_TERMS_SHIFT')
  const key=fields.map(k=>a[k]).join(':')
  check(!seen.has(key)&&fields.some(k=>a[k]!==0),'DUPLICATE_TERMS_ALTERNATIVE')
  seen.add(key);return Object.fromEntries(fields.map(k=>[k,a[k]]))
 })
 return {alternatives,minimum_reserve:decimal(p.minimum_reserve),maximum_tail_payments:p.maximum_tail_payments===null?null:decimal(p.maximum_tail_payments),require_no_operational_issues:p.require_no_operational_issues}
}
export function parseTermsParams(q){
 const one=k=>{const v=q.getAll(k);check(v.length===1,'INVALID_TERMS_PARAMETER');return v[0]}
 const rows=q.getAll('terms'),clear=one('clear'),tail=one('tail')
 check(['0','1'].includes(clear),'INVALID_TERMS_PARAMETER')
 return validateTermsPolicy({alternatives:rows.map(r=>{const parts=r.split(':');check(parts.length===3,'INVALID_TERMS_PARAMETER');return Object.fromEntries(fields.map((k,i)=>[k,integer(parts[i])]))}),minimum_reserve:one('reserve'),maximum_tail_payments:tail||null,require_no_operational_issues:clear==='1'})
}
export function encodeTermsParams(p){
 const v=validateTermsPolicy(p),q=new URLSearchParams({reserve:v.minimum_reserve,tail:v.maximum_tail_payments??'',clear:v.require_no_operational_issues?'1':'0'})
 for(const a of v.alternatives)q.append('terms',fields.map(k=>a[k]).join(':'))
 return q
}
// A negotiated payment date cannot precede its own accrual. Explicit clamping
// is exposed per row; shares at the same resulting maturity are merged.
function shifted(terms,days){
 const map=new Map();let floor=0,ceiling=0
 for(const t of terms){
  const requested=t.lag_days+days,lag_days=Math.min(730,Math.max(0,requested))
  if(requested<0)floor+=t.share_bps
  if(requested>730)ceiling+=t.share_bps
  map.set(lag_days,(map.get(lag_days)??0)+t.share_bps)
 }
 return {terms:[...map.entries()].sort((a,b)=>a[0]-b[0]).map(([lag_days,share_bps])=>({lag_days,share_bps})),floor,ceiling}
}
function transform(plan,alternative){
 const changes=[]
 const rows=(list,kind,field,days)=>list.map(r=>{
  const x=shifted(r[field],days)
  changes.push({source_id:r.id,kind,before:r[field],after:x.terms,requested_shift_days:days,floor_share_bps:x.floor,ceiling_share_bps:x.ceiling})
  return {...r,[field]:x.terms}
 })
 return {plan:{...plan,sales:rows(plan.sales,'collection','collection_terms',alternative.collection_shift_days),purchases:rows(plan.purchases,'purchase','payment_terms',alternative.purchase_shift_days),expenses:rows(plan.expenses,'expense','payment_terms',alternative.expense_shift_days),opening_settlements:plan.opening_settlements.map(r=>({...r}))},changes}
}
const days=(n,d)=>{if(d===0n)return null;const value=(n*100n+d/2n)/d;return fmt(value)}
function weighted(compiled,changes){
 const gross=new Map(compiled.accruals.map(a=>[a.source_id,money(a.gross_amount)]))
 return ['collection','purchase','expense'].map(kind=>{
  let total=0n,before=0n,after=0n,floor=0,ceiling=0
  for(const row of changes.filter(r=>r.kind===kind)){
   const n=gross.get(row.source_id)
   check(n!==undefined&&n>0n,'TERMS_ACCRUAL_SCOPE_MISMATCH')
   total+=n
   for(const t of allocatePaymentTerms(fmt(n),row.before))before+=money(t.amount)*BigInt(t.lag_days)
   for(const t of allocatePaymentTerms(fmt(n),row.after))after+=money(t.amount)*BigInt(t.lag_days)
   if(row.floor_share_bps)floor++
   if(row.ceiling_share_bps)ceiling++
  }
  return {kind,gross_accrual:fmt(total),original_weighted_days:days(before,total),adjusted_weighted_days:days(after,total),floor_rows:floor,ceiling_rows:ceiling}
 })
}
const wcKeys=['trade_receivables','inventory','producer_advances','trade_payables','producer_payables','transport_payables']
const wc=b=>wcKeys.reduce((sum,k,i)=>sum+(i<3?1n:-1n)*money(b.buckets[k]),0n)
function summary(compiled,policy,changes){
 const p=compiled.projection,liq=analyzeProjectionLiquidity(p,policy.minimum_reserve),ind=analyzeProjectedIndicators(p)
 const s=liq.summary,tail=compiled.scheduled_after_horizon
 const collections=tail.filter(r=>r.bucket==='trade_receivables').reduce((n,r)=>n+money(r.amount),0n),payments=tail.filter(r=>r.bucket!=='trade_receivables').reduce((n,r)=>n+money(r.amount),0n)
 const blockers=[]
 if(money(s.maximum_reserve_gap)>0n)blockers.push('reserve_gap')
 if(policy.maximum_tail_payments!==null&&payments>money(policy.maximum_tail_payments))blockers.push('tail_payment_limit')
 if(policy.require_no_operational_issues&&p.summary.operational_issues>0)blockers.push('operational_issues')
 return {status:p.status,operational_issues:p.summary.operational_issues,net_profit:p.summary.total_net_profit,closing_cash:s.closing_cash,minimum_cash:s.minimum_cash,minimum_date:s.minimum_date,maximum_funding_gap:s.maximum_funding_gap,maximum_reserve_gap:s.maximum_reserve_gap,negative_close_days:s.negative_close.days,below_reserve_close_days:s.below_reserve_close.days,operating_working_capital:fmt(wc(p.summary.closing_balance_sheet)),tail_collections:fmt(collections),tail_payments:fmt(payments),tail_net:fmt(collections-payments),terms:weighted(compiled,changes),blockers,feasible:blockers.length===0,months:p.months.map((m,i)=>({month_start:m.month_start,closing_cash:m.cash_flow.closing_cash,minimum_cash:m.cash_flow.minimum_cash,reserve_gap:liq.months[i].reserve_gap,operating_working_capital:fmt(wc(m.balance_sheet)),receivable_days_proxy:ind.periods[i].metrics.receivable_days_proxy.value,inventory_days_proxy:ind.periods[i].metrics.inventory_days_proxy.value,payable_days_proxy:ind.periods[i].metrics.payable_days_proxy.value,cash_conversion_cycle_proxy:ind.periods[i].metrics.cash_conversion_cycle_proxy.value})),maturity_control:compiled.maturity_control}
}
const amounts=['closing_cash','minimum_cash','maximum_funding_gap','maximum_reserve_gap','operating_working_capital','tail_collections','tail_payments','tail_net']
function verifyAccruals(base,modified){
 check(base.accruals.length===modified.accruals.length,'TERMS_ACCRUAL_SCOPE_MISMATCH')
 for(let i=0;i<base.accruals.length;i++)check(JSON.stringify(base.accruals[i])===JSON.stringify(modified.accruals[i]),'TERMS_ACCRUAL_CHANGED')
 const p=base.projection,q=modified.projection
 check(p.months.length===q.months.length&&p.summary.total_net_profit===q.summary.total_net_profit,'TERMS_PROFIT_CHANGED')
 for(let i=0;i<p.months.length;i++){
  const a=p.months[i],b=q.months[i]
  check(a.month_start===b.month_start&&JSON.stringify(a.income_statement)===JSON.stringify(b.income_statement)&&a.balance_sheet.buckets.inventory===b.balance_sheet.buckets.inventory,'TERMS_PROFIT_CHANGED')
 }
}
export function evaluateWorkingCapitalTerms(statement,replay,input){
 const policy=validateTermsPolicy(input),r=replay?.revision
 check(r?.status==='saved_inputs'&&r.operating_source&&r.organization_id===statement?.organization_id&&r.period_id===statement.period_id&&r.classification_version_id===statement.classification.id,'TERMS_OPERATING_SOURCE_REQUIRED')
 const verified=verifyOperatingPlanLink(statement,r.operating_source,r.months,r.events)
 check(verified.manual_event_ids.length===0,'TERMS_MANUAL_EVENTS_UNSUPPORTED')
 const plan=r.operating_source.plan,original=compileOperatingPlan(statement,plan)
 const base=summary(original,policy,transform(plan,zero).changes)
 const cases=[{key:'reference',alternative:zero,status:'calculated',result:base,delta:Object.fromEntries(amounts.map(k=>[k,'0.00'])),changes:transform(plan,zero).changes,error:null}]
 for(const [index,alternative] of policy.alternatives.entries()){
  const transformed=transform(plan,alternative)
  try{
   const compiled=compileOperatingPlan(statement,transformed.plan)
   verifyAccruals(original,compiled)
   const result=summary(compiled,policy,transformed.changes)
   // Timing changes only shift receipts and payments. Cash gained at horizon
   // must equal the change in scheduled net settlements beyond the horizon.
   check(money(result.closing_cash)-money(base.closing_cash)===money(base.tail_net)-money(result.tail_net),'TERMS_TAIL_CASH_RECONCILIATION_FAILED')
   cases.push({key:'alternative_'+(index+1),alternative,status:'calculated',result,delta:Object.fromEntries(amounts.map(k=>[k,fmt(money(result[k])-money(base[k]))])),changes:transformed.changes,error:null})
  }catch(e){
   if(!isStressDomainError(e))throw e
   cases.push({key:'alternative_'+(index+1),alternative,status:'invalid_assumption',result:null,delta:null,changes:transformed.changes,error:e.code})
  }
 }
 const feasible=cases.filter(c=>c.result?.feasible)
 const dominates=(a,b)=>{
  const x=a.result,y=b.result
  return money(x.minimum_cash)>=money(y.minimum_cash)&&money(x.closing_cash)>=money(y.closing_cash)&&money(x.tail_payments)<=money(y.tail_payments)&&(money(x.minimum_cash)>money(y.minimum_cash)||money(x.closing_cash)>money(y.closing_cash)||money(x.tail_payments)<money(y.tail_payments))
 }
 const frontier=feasible.filter(c=>!feasible.some(d=>d.key!==c.key&&dominates(d,c))).map(c=>c.key)
 const report={schema_version:1,source:'pinned_operating_terms_negotiation',organization_id:r.organization_id,scenario_id:r.scenario_id,revision_id:r.revision_id,input_sha256:r.input_sha256,currency_code:statement.currency_code,start_month:original.projection.start_month,end_month_exclusive:original.projection.end_month_exclusive,policy,cases,frontier,status:cases.some(c=>c.status!=='calculated')?'partial':'calculated',policies:{timing:'signed_calendar_day_shift_of_new_accrual_terms_only; clamp_to_0_730_and_merge_shares',opening:'opening_settlements_unchanged; manual_events_unsupported',economics:'accrual_amounts_prices_quantities_taxes_and_inventory_unchanged; no_financing_or_discounts',weighted_days:'gross_accrual_weighted_exact_allocated_cents; not_real_DSO_or_DPO',tail:'all_scheduled_settlements_after_horizon_including_opening_settlements; no_new_operations',frontier:'feasible_only; maximize_minimum_cash_and_closing_cash_minimize_tail_payments; not_recommendation_or_contract',official_ledger_writes:0}}
 return {...report,fingerprint:createHash('sha256').update(JSON.stringify(report),'utf8').digest('hex')}
}
export async function loadWorkingCapitalTerms(client,org,scenario,revision,policy){
 check([org,scenario,revision].every(v=>typeof v==='string'&&uuid.test(v)),'INVALID_TERMS_SCOPE')
 const replay=await replayScenarioRevision(client,org,scenario,revision)
 if(!replay)return null
 const r=replay.revision,statement=await loadApprovedStatements(client,org,r.period_id,r.classification_version_id)
 check(statement,'TERMS_OPERATING_SOURCE_REQUIRED')
 return evaluateWorkingCapitalTerms(statement,replay,policy)
}
