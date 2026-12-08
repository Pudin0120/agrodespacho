import {moneyToMinor,minorToMoney} from './foundation.mjs'
import {ProjectionError} from './projection-ledger.mjs'
import {allocatePaymentTerms} from './operating-plan.mjs'
import {analyzeProjectionLiquidity} from './liquidity-analysis.mjs'
import {replayScenarioRevision} from './scenario-replay.mjs'
const check=(ok,code,detail=null)=>{if(!ok)throw new ProjectionError(code,detail)}
const money=moneyToMinor,fmt=minorToMoney
const buckets=['trade_receivables','trade_payables','producer_payables','transport_payables','tax_payables','other_current_liabilities','other_noncurrent_liabilities']
const directions=['collection','payment']
const datePattern=/^(?!0000)\d{4}-\d{2}-\d{2}$/
const dayMs=86400000
function dateValue(v){
 check(typeof v==='string'&&datePattern.test(v)&&Number.isFinite(Date.parse(v+'T00:00:00Z'))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v,'INVALID_MATURITY_DATE',v)
 return Date.parse(v+'T00:00:00Z')/dayMs
}
const daysBetween=(a,b)=>dateValue(b)-dateValue(a)
function addDays(date,days){const result=new Date((dateValue(date)+days)*dayMs).toISOString().slice(0,10);dateValue(result);return result}
const direction=b=>b==='trade_receivables'?'collection':'payment'
const stage=(row,b)=>row.origin==='opening'?'opening_settlement':direction(b)
const key=r=>[r.source_id,r.due_date,r.bucket,r.stage].join(':')
const sum=rows=>rows.reduce((n,r)=>n+money(r.amount),0n)
const asPercent=(n,d)=>d>0n?fmt((n*10000n+d/2n)/d):null
function aggregate(rows,group){
 const map=new Map()
 for(const r of rows){
  const k=group(r)
  if(!map.has(k))map.set(k,[])
  map.get(k).push(r)
 }
 return [...map].sort(([a],[b])=>a.localeCompare(b)).map(([key,items])=>{
  const inflows=sum(items.filter(r=>r.direction==='collection')),outflows=sum(items.filter(r=>r.direction==='payment'))
  return {key,collections:fmt(inflows),payments:fmt(outflows),net:fmt(inflows-outflows),items:items.length}
 })
}
function concentration(rows,dir){
 const selected=rows.filter(r=>r.direction===dir),total=sum(selected)
 const dates=aggregate(selected,r=>r.due_date),drivers=aggregate(selected,r=>r.source_id)
 const metric=dir==='collection'?'collections':'payments'
 const maxRow=rows=>rows.reduce((a,b)=>!a||money(b[metric])>money(a[metric])?b:a,null)
 const peak=maxRow(dates),driver=maxRow(drivers)
 const newRows=selected.filter(r=>r.origin==='new'),newTotal=sum(newRows)
 const weighted=newRows.reduce((n,r)=>n+money(r.amount)*BigInt(daysBetween(r.accrual_date,r.due_date)),0n)
 return {total:fmt(total),date_count:dates.length,driver_count:drivers.length,
 peak_date:peak?{date:peak.key,amount:peak[metric],share_percent:asPercent(money(peak[metric]),total)}:null,
 largest_driver:driver?{source_id:driver.key,amount:driver[metric],share_percent:asPercent(money(driver[metric]),total)}:null,
 weighted_new_maturity_days:newTotal>0n?fmt((weighted*100n+newTotal/2n)/newTotal):null}
}
export function analyzeOperatingMaturities(replay){
 const r=replay?.revision,p=replay?.projection,v=replay?.operating_source
 check(replay?.schema_version===1&&r?.status==='saved_inputs'&&r.operating_source?.compiler_version===1&&v?.compiler_version===1&&v.scope==='generated_events_only'&&p?.source==='prospective_simulation_only'&&p.organization_id===r.organization_id&&p.scenario_id===r.scenario_id&&p.classification_version_id===r.classification_version_id&&p.source_period_id===r.period_id&&p.months.length===r.months&&p.summary.official_ledger_writes===0,'MATURITY_VERIFIED_SOURCE_REQUIRED')
 analyzeProjectionLiquidity(p)
 const plan=r.operating_source.plan,start=p.start_month,end=p.end_month_exclusive
 check(plan.organization_id===r.organization_id&&plan.classification_version_id===r.classification_version_id&&plan.months===r.months,'MATURITY_SOURCE_SCOPE_MISMATCH')
 dateValue(start);dateValue(end)
 const accrual=new Map(),rows=[],driverIds=new Set(),expected=new Map()
 for(const a of v.accruals){check(!accrual.has(a.source_id),'MATURITY_DUPLICATE_ACCRUAL');accrual.set(a.source_id,a)}
 const register=(row,bucket,amount,origin,accrualDate,due)=>{
  check(buckets.includes(bucket)&&money(amount)>0n&&due>=start,'MATURITY_INVALID_AMOUNT_OR_BUCKET')
  const item={source_id:row.id,source_label:row.label.trim(),origin,accrual_date:accrualDate,due_date:due,bucket,direction:direction(bucket),stage:origin==='opening'?'opening_settlement':direction(bucket),amount:fmt(money(amount)),timing:due<end?'in_horizon':'after_horizon'}
  const k=key(item);check(!expected.has(k),'MATURITY_DUPLICATE_DUE',k);expected.set(k,item);rows.push(item)
 }
 for(const group of ['sales','purchases','expenses','opening_settlements']){
  check(Array.isArray(plan[group]),'MATURITY_INVALID_DRIVER_GROUP')
  for(const row of plan[group]){
   check(!driverIds.has(row.id),'MATURITY_DUPLICATE_DRIVER',row.id);driverIds.add(row.id);dateValue(row.date)
   if(group==='opening_settlements'){
    check(!accrual.has(row.id),'MATURITY_UNEXPECTED_ACCRUAL',row.id)
    register(row,row.bucket,row.amount,'opening',null,row.date)
    continue
   }
   const a=accrual.get(row.id),bucket=group==='sales'?'trade_receivables':row.payable_bucket
   check(a&&a.bucket===bucket&&a.date===row.date&&a.source_label===row.label.trim()&&money(a.net_amount)+money(a.tax)===money(a.gross_amount),'MATURITY_ACCRUAL_MISMATCH',row.id)
   accrual.delete(row.id)
   const parts=allocatePaymentTerms(a.gross_amount,group==='sales'?row.collection_terms:row.payment_terms)
   for(const part of parts)if(money(part.amount)>0n)register(row,bucket,part.amount,'new',row.date,addDays(row.date,part.lag_days))
  }
 }
 check(accrual.size===0&&driverIds.size>0&&driverIds.size<=240&&rows.length<=2880,'MATURITY_DRIVER_COVERAGE_FAILED')
 const saved=new Map(r.events.map(e=>[e.id.toLowerCase(),e])),vouchers=new Map(p.vouchers.map(e=>[e.id.toLowerCase(),e]))
 const generated=new Set(v.generated_event_ids),manual=new Set(v.manual_event_ids),seen=new Set(),traceIds=new Set()
 check(saved.size===r.events.length&&vouchers.size===saved.size&&generated.size===v.generated_event_ids.length&&manual.size===v.manual_event_ids.length&&generated.size+manual.size===saved.size,'MATURITY_EVENT_COVERAGE_FAILED')
 for(const id of saved.keys())check(generated.has(id)!==manual.has(id)&&vouchers.has(id),'MATURITY_EVENT_COVERAGE_FAILED',id)
 function verifyDue(item,timing,eventId=null){
  const k=key(item),expectedItem=expected.get(k)
  check(expectedItem&&!seen.has(k)&&expectedItem.timing===timing&&money(expectedItem.amount)===money(item.amount),'MATURITY_DUE_MISMATCH',k)
  if(item.source_label!==undefined)check(item.source_label===expectedItem.source_label,'MATURITY_LABEL_MISMATCH',k)
  seen.add(k);expectedItem.event_id=eventId
  return expectedItem
 }
 for(const t of v.trace){
  check(generated.has(t.event_id)&&!traceIds.has(t.event_id)&&driverIds.has(t.source_id),'MATURITY_TRACE_MISMATCH',t.event_id);traceIds.add(t.event_id)
  if(!['collection','payment','opening_settlement'].includes(t.stage))continue
  const event=saved.get(t.event_id),voucher=vouchers.get(t.event_id)
  check(event&&voucher&&event.business_date===voucher.business_date,'MATURITY_EVENT_MISMATCH',t.event_id)
  const row=verifyDue({...t,due_date:event.business_date},'in_horizon',t.event_id)
  const amount=money(row.amount),incoming=row.direction==='collection'
  check(event.kind===(incoming?'collection':'liability_payment')&&money(event.payload.amount)===amount&&(incoming||event.payload.liability_bucket===row.bucket)&&money(voucher.cash_effect)===(incoming?amount:-amount),'MATURITY_CASH_MISMATCH',t.event_id)
 }
 check(traceIds.size===generated.size,'MATURITY_TRACE_COVERAGE_FAILED')
 for(const t of v.scheduled_after_horizon)verifyDue(t,'after_horizon')
 check(seen.size===expected.size,'MATURITY_SCHEDULE_COVERAGE_FAILED')
 const controls=new Map(v.maturity_control.map(c=>[c.bucket,c]))
 check(controls.size===buckets.length&&v.maturity_control.length===buckets.length,'MATURITY_CONTROL_COVERAGE_FAILED')
 const accountControls=buckets.map(bucket=>{
  const c=controls.get(bucket)
  check(c?.reconciled===true,'MATURITY_CONTROL_MISSING',bucket)
  const items=rows.filter(x=>x.bucket===bucket),within=sum(items.filter(x=>x.timing==='in_horizon')),tail=sum(items.filter(x=>x.timing==='after_horizon')),openingScheduled=sum(items.filter(x=>x.origin==='opening')),newScheduled=sum(items.filter(x=>x.origin==='new'))
  const opening=money(c.opening_balance),unscheduled=money(c.opening_unscheduled),tax=money(c.sales_tax_accrual),sourceClose=money(c.closing_balance)
  check(opening===money(p.summary.opening_balance_sheet.buckets[bucket])&&openingScheduled===money(c.opening_scheduled)&&opening===openingScheduled+unscheduled&&newScheduled===money(c.new_accruals)&&within===money(c.settled_in_horizon)&&tail===money(c.scheduled_after_horizon)&&sourceClose===tail+unscheduled+tax,'MATURITY_ACCOUNT_RECONCILIATION_FAILED',bucket)
  const manualDelta=p.vouchers.filter(v=>manual.has(v.id.toLowerCase())).reduce((n,v)=>n+v.lines.filter(l=>l.bucket===bucket).reduce((s,l)=>s+(bucket==='trade_receivables'?money(l.debit)-money(l.credit):money(l.credit)-money(l.debit)),0n),0n)
  const projected=money(p.summary.closing_balance_sheet.buckets[bucket])
  check(projected===sourceClose+manualDelta,'MATURITY_MANUAL_RECONCILIATION_FAILED',bucket)
  return {bucket,direction:direction(bucket),opening_balance:fmt(opening),opening_scheduled:fmt(openingScheduled),opening_unscheduled:fmt(unscheduled),new_scheduled:fmt(newScheduled),settled_in_horizon:fmt(within),scheduled_after_horizon:fmt(tail),unscheduled_sales_tax:fmt(tax),source_closing_balance:fmt(sourceClose),manual_net_balance_effect:fmt(manualDelta),projected_closing_balance:fmt(projected),reconciled:true}
 })
 rows.sort((a,b)=>a.due_date.localeCompare(b.due_date)||a.direction.localeCompare(b.direction)||a.source_id.localeCompare(b.source_id))
 const within=rows.filter(r=>r.timing==='in_horizon'),tail=rows.filter(r=>r.timing==='after_horizon')
 const groups=[{id:'days_1_30',min:1,max:30},{id:'days_31_60',min:31,max:60},{id:'days_61_90',min:61,max:90},{id:'days_91_plus',min:91,max:null}]
 let cumulative=0n
 const ladder=groups.map(g=>{
  const items=tail.filter(r=>{const offset=daysBetween(end,r.due_date)+1;return offset>=g.min&&(g.max===null||offset<=g.max)})
  const collections=sum(items.filter(r=>r.direction==='collection')),payments=sum(items.filter(r=>r.direction==='payment')),net=collections-payments
  cumulative+=net
  return {id:g.id,from_day:g.min,to_day:g.max,collections:fmt(collections),payments:fmt(payments),net:fmt(net),cumulative_scheduled_net:fmt(cumulative),items:items.length}
 })
 check(ladder.reduce((n,g)=>n+g.items,0)===tail.length,'MATURITY_LADDER_COVERAGE_FAILED')
 const monthly=aggregate(rows,r=>r.due_date.slice(0,7)+'-01')
 const daily=aggregate(rows,r=>r.due_date)
 return {schema_version:1,source:'verified_operating_maturity_calendar',organization_id:r.organization_id,scenario_id:r.scenario_id,revision_id:r.revision_id,input_sha256:r.input_sha256,classification_version_id:r.classification_version_id,currency_code:p.currency_code,start_month:start,end_month_exclusive:end,account_controls:accountControls,schedule:rows,daily,monthly,after_horizon_ladder:ladder,concentration:{within_horizon:Object.fromEntries(directions.map(d=>[d,concentration(within,d)])),after_horizon:Object.fromEntries(directions.map(d=>[d,concentration(tail,d)])),all_scheduled:Object.fromEntries(directions.map(d=>[d,concentration(rows,d)]))},summary:{scheduled_items:rows.length,in_horizon_items:within.length,after_horizon_items:tail.length,manual_events:manual.size,unallocated_balance_accounts:accountControls.filter(a=>money(a.opening_unscheduled)!==0n||money(a.unscheduled_sales_tax)!==0n||money(a.manual_net_balance_effect)!==0n).length},policies:{scope:'verified_operating_source_only_manual_effects_reconciled_separately',calendar:'contractual_assumptions_not_actual_payments_or_aging',future:'scheduled_movements_only_no_future_cash_forecast',weighted_days:'gross_amount_weighted_new_scheduled_maturities_only',concentration:'by_due_date_and_source_row_not_counterparty',unscheduled:'opening_unallocated_balances_and_sales_tax_excluded_from_dates',ladder:'day_1_is_first_day_after_projection_horizon',official_ledger_writes:0}}
}
export async function loadOperatingMaturities(client,org,scenario,revision){
 const replay=await replayScenarioRevision(client,org,scenario,revision)
 return replay?analyzeOperatingMaturities(replay):null
}
