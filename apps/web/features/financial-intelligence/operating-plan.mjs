import {moneyToMinor,minorToMoney} from './foundation.mjs'
import {nextMonth} from './closed-ledger.mjs'
import {ProjectionError,compileProjectedEvent,runProjectionLedger} from './projection-ledger.mjs'

const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const monthPattern=/^(?!0000)\d{4}-(0[1-9]|1[0-2])-01$/
const maxMinor=10n**24n-1n
const expenseBuckets=['personnel_expense','administrative_expense','commercial_expense','finance_expense','income_tax_expense','other_expense']
const purchaseBuckets=['trade_payables','producer_payables']
const expensePayables=['trade_payables','transport_payables','tax_payables','other_current_liabilities']
const openingBuckets=['trade_receivables','trade_payables','producer_payables','transport_payables','tax_payables','other_current_liabilities','other_noncurrent_liabilities']
const revenueBuckets=['agricultural_sales','commission_revenue','other_operating_revenue']
const check=(ok,code,detail=null)=>{if(!ok)throw new ProjectionError(code,detail)}
const validId=v=>typeof v==='string'&&uuid.test(v)
const label=v=>typeof v==='string'&&v.trim().length>=3&&v.length<=100
const plain=v=>v!==null&&typeof v==='object'&&!Array.isArray(v)
function fields(v,keys,code='INVALID_OPERATING_PLAN_FIELDS'){
 check(plain(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k)),code)
}
function dateValid(value){
 if(typeof value!=='string'||!/^(?!0000)\d{4}-\d{2}-\d{2}$/.test(value))return false
 const d=new Date(value+'T00:00:00Z')
 return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===value
}
function plusDays(date,days){
 const d=new Date(Date.parse(date+'T00:00:00Z')+days*86400000)
 const result=d.toISOString().slice(0,10)
 check(dateValid(result),'OPERATING_PLAN_DATE_OVERFLOW')
 return result
}
function monthsEnd(start,months){
 check(typeof start==='string'&&monthPattern.test(start)&&Number.isSafeInteger(months)&&months>=1&&months<=36,'INVALID_OPERATING_PLAN_HORIZON')
 let d=start
 for(let i=0;i<months;i++)d=nextMonth(d)
 check(monthPattern.test(d),'INVALID_OPERATING_PLAN_HORIZON')
 return d
}
function money(v,positive=false){
 check(typeof v==='string'&&/^\d{1,22}(?:\.\d{1,2})?$/.test(v),'INVALID_PLAN_MONEY')
 const n=moneyToMinor(v)
 check(n<=maxMinor&&(!positive||n>0n),'INVALID_PLAN_MONEY')
 return n
}
function quantity(v){
 check(typeof v==='string'&&/^\d{1,15}(?:\.\d{1,3})?$/.test(v),'INVALID_PLAN_QUANTITY')
 const [w,f='']=v.split('.'),n=BigInt(w)*1000n+BigInt(f.padEnd(3,'0'))
 check(n>0n,'INVALID_PLAN_QUANTITY')
 return n
}
function bounded(n){check(n>=0n&&n<=maxMinor,'PLAN_AMOUNT_OVERFLOW');return n}
function rounded(n,d){return (n+d/2n)/d}
function rate(v){check(Number.isSafeInteger(v)&&v>=0&&v<=10000,'INVALID_PLAN_RATE');return BigInt(v)}
function tax(n,bps){return bounded(rounded(n*rate(bps),10000n))}
function product(q,price,positive=true){
 const n=bounded(rounded(quantity(q)*money(price),1000n))
 check(!positive||n>0n,'PLAN_NET_ROUNDS_TO_ZERO')
 return n
}
function choose(v,choices){check(typeof v==='string'&&choices.includes(v),'INVALID_PLAN_BUCKET');return v}
function terms(v){
 check(Array.isArray(v)&&v.length>=1&&v.length<=12,'INVALID_PAYMENT_TERMS')
 const seen=new Set()
 let total=0
 const out=v.map(t=>{
  fields(t,['lag_days','share_bps'],'INVALID_PAYMENT_TERMS')
  check(Number.isSafeInteger(t.lag_days)&&t.lag_days>=0&&t.lag_days<=730&&Number.isSafeInteger(t.share_bps)&&t.share_bps>0&&t.share_bps<=10000&&!seen.has(t.lag_days),'INVALID_PAYMENT_TERMS')
  seen.add(t.lag_days);total+=t.share_bps
  return {...t}
 })
 check(total===10000,'PAYMENT_TERMS_MUST_SUM_TO_100_PERCENT')
 return out.sort((a,b)=>a.lag_days-b.lag_days)
}
// Allocate all cents exactly. Residual cents go to the greatest fractional share;
// ties go to the earlier maturity. Input order is never a rounding factor.
export function allocatePaymentTerms(amount,termsInput){
 const n=money(amount,true),parts=terms(termsInput).map(t=>{
  const numerator=n*BigInt(t.share_bps)
  return {...t,minor:numerator/10000n,remainder:numerator%10000n}
 })
 const remainder=n-parts.reduce((sum,t)=>sum+t.minor,0n)
 const ranked=[...parts].sort((a,b)=>a.remainder===b.remainder?a.lag_days-b.lag_days:a.remainder>b.remainder?-1:1)
 for(let i=0;i<Number(remainder);i++)ranked[i].minor++
 return parts.map(t=>({lag_days:t.lag_days,share_bps:t.share_bps,amount:minorToMoney(t.minor)}))
}
function eventId(namespace,ordinal){
 const prefix=namespace.slice(0,24)
 const tail=BigInt('0x'+namespace.slice(24))^BigInt(ordinal)
 return prefix+tail.toString(16).padStart(12,'0')
}
function normalizedRows(rows,start,end,kind,seen){
 check(Array.isArray(rows)&&rows.length<=240,'OPERATING_PLAN_ROW_LIMIT',kind)
 return rows.map(r=>{
  check(plain(r)&&validId(r.id)&&!seen.has(r.id)&&label(r.label)&&dateValid(r.date),'INVALID_OPERATING_PLAN_ROW',kind)
  check(r.date>=start&&(kind==='opening_settlements'?r.date<=plusDays(end,730):r.date<end),'PLAN_ROW_OUTSIDE_HORIZON',r.id)
  seen.add(r.id)
  return {...r,label:r.label.trim()}
 }).sort((a,b)=>a.date.localeCompare(b.date)||a.id.localeCompare(b.id))
}
export function compileOperatingPlan(statement,plan){
 fields(plan,['id','organization_id','classification_version_id','months','sales','purchases','expenses','opening_settlements'],'INVALID_OPERATING_PLAN')
 check(validId(plan.id)&&validId(plan.organization_id)&&validId(plan.classification_version_id),'INVALID_OPERATING_PLAN_SCOPE')
 check(statement?.organization_id===plan.organization_id&&statement.classification?.id===plan.classification_version_id&&statement.projection?.ready===true,'OPERATING_PLAN_BASE_REQUIRED')
 const start=statement.projection.opening_month,end=monthsEnd(start,plan.months)
 // Run the existing opening validation before deriving any events.
 runProjectionLedger(statement,{id:plan.id,organization_id:plan.organization_id,classification_version_id:plan.classification_version_id,months:1,events:[]})
 const seen=new Set(),rows={}
 for(const k of ['sales','purchases','expenses','opening_settlements'])rows[k]=normalizedRows(plan[k],start,end,k,seen)
 check(seen.size<=240,'OPERATING_PLAN_ROW_LIMIT')
 const items=[],tail=[],accruals=[],openingScheduled=Object.fromEntries(openingBuckets.map(k=>[k,0n]))
 const opening=statement.projection.opening_balances
 const openingAmounts=Object.fromEntries(openingBuckets.map(k=>[k,moneyToMinor(opening[k])]))
 const paid=Object.fromEntries(openingBuckets.map(k=>[k,0n]))
 const added=Object.fromEntries(openingBuckets.map(k=>[k,0n]))
 function push(row,date,phase,kind,payload,stage,bucket=null,amount=null){
  if(date>=end){
   check(stage==='collection'||stage==='payment'||stage==='opening_settlement','PLAN_EVENT_OUTSIDE_HORIZON',row.id)
   tail.push({source_id:row.id,source_label:row.label,due_date:date,stage,bucket,amount:minorToMoney(amount)})
   return
  }
  check(items.length<2000,'OPERATING_PLAN_EVENT_LIMIT')
  items.push({row,date,phase,kind,payload,stage,bucket,amount})
 }
 function settlement(row,date,bucket,amount,stage){
  if(amount===0n)return
  const isCollection=bucket==='trade_receivables'
  if(date<end)paid[bucket]+=amount
  push(row,date,isCollection?50:40,isCollection?'collection':'liability_payment',
   isCollection?{amount:minorToMoney(amount)}:{liability_bucket:bucket,amount:minorToMoney(amount),cash_flow:'operating'},stage,bucket,amount)
 }
 function maturity(row,bucket,gross,termsInput){
  const shares=allocatePaymentTerms(minorToMoney(gross),termsInput)
  for(const t of shares)settlement(row,plusDays(row.date,t.lag_days),bucket,moneyToMinor(t.amount),bucket==='trade_receivables'?'collection':'payment')
 }
 function addAccrual(row,bucket,net,vat,gross,cost=null){
  added[bucket]+=gross
  accruals.push({source_id:row.id,source_label:row.label,date:row.date,bucket,net_amount:minorToMoney(net),tax:minorToMoney(vat),gross_amount:minorToMoney(gross),cost_of_sale:cost===null?null:minorToMoney(cost)})
 }
 for(const row of rows.purchases){
  fields(row,['id','label','date','quantity','unit_cost','recoverable_tax_bps','payable_bucket','payment_terms'])
  const bucket=choose(row.payable_bucket,purchaseBuckets),net=product(row.quantity,row.unit_cost),vat=tax(net,row.recoverable_tax_bps),gross=bounded(net+vat)
  push(row,row.date,10,'inventory_purchase',{payment_bucket:bucket,net_amount:minorToMoney(net),recoverable_tax:minorToMoney(vat)},'purchase',bucket,gross)
  addAccrual(row,bucket,net,vat,gross);maturity(row,bucket,gross,row.payment_terms)
 }
 for(const row of rows.sales){
  fields(row,['id','label','date','quantity','unit_price','unit_cost','revenue_bucket','output_tax_bps','collection_terms'])
  const revenue=choose(row.revenue_bucket,revenueBuckets),net=product(row.quantity,row.unit_price),cost=product(row.quantity,row.unit_cost,false),vat=tax(net,row.output_tax_bps),gross=bounded(net+vat)
  check(revenue==='agricultural_sales'||cost===0n,'NON_INVENTORY_REVENUE_COST_NOT_SUPPORTED',row.id)
  push(row,row.date,20,'sale',{revenue_bucket:revenue,payment_bucket:'trade_receivables',net_amount:minorToMoney(net),output_tax:minorToMoney(vat)},'sale','trade_receivables',gross)
  if(cost>0n)push(row,row.date,30,'cost_of_sale',{amount:minorToMoney(cost)},'cost_of_sale','inventory',cost)
  addAccrual(row,'trade_receivables',net,vat,gross,cost);maturity(row,'trade_receivables',gross,row.collection_terms)
 }
 for(const row of rows.expenses){
  fields(row,['id','label','date','amount','expense_bucket','payable_bucket','recoverable_tax_bps','payment_terms'])
  const expense=choose(row.expense_bucket,expenseBuckets),bucket=choose(row.payable_bucket,expensePayables),net=money(row.amount,true),vat=tax(net,row.recoverable_tax_bps),gross=bounded(net+vat)
  check(expense!=='finance_expense','USE_EXPLICIT_FINANCING_EVENT',row.id)
  check(expense!=='income_tax_expense'||vat===0n,'INCOME_TAX_CANNOT_HAVE_RECOVERABLE_TAX',row.id)
  // Taxes and accrued operating expenses are explicit assumptions, not legal calculations.
  push(row,row.date,25,'expense',{expense_bucket:expense,payment_bucket:bucket,net_amount:minorToMoney(net),recoverable_tax:minorToMoney(vat),cash_flow:'operating'},'expense',bucket,gross)
  addAccrual(row,bucket,net,vat,gross);maturity(row,bucket,gross,row.payment_terms)
 }
 for(const row of rows.opening_settlements){
  fields(row,['id','label','date','bucket','amount'])
  const bucket=choose(row.bucket,openingBuckets),amount=money(row.amount,true)
  openingScheduled[bucket]+=amount
  check(openingAmounts[bucket]>=openingScheduled[bucket],'OPENING_SETTLEMENT_EXCEEDS_BALANCE',bucket)
  settlement(row,row.date,bucket,amount,'opening_settlement')
 }
 // Deliberately conservative order: purchases, sales, accrued expenses, inventory
 // costs, then cash outflows before receipts on each business day. No timestamps inferred.
 items.sort((a,b)=>a.date.localeCompare(b.date)||a.phase-b.phase||a.row.id.localeCompare(b.row.id)||a.stage.localeCompare(b.stage))
 tail.sort((a,b)=>a.due_date.localeCompare(b.due_date)||a.source_id.localeCompare(b.source_id)||a.stage.localeCompare(b.stage))
 accruals.sort((a,b)=>a.date.localeCompare(b.date)||a.source_id.localeCompare(b.source_id))
 let date=null,sequence=0
 const trace=[],events=items.map((i,index)=>{
  if(date!==i.date){date=i.date;sequence=0}
  const id=eventId(plan.id,index+1)
  const event={id,business_date:i.date,sequence:++sequence,kind:i.kind,description:i.row.label+' | '+i.stage+' | '+i.row.id,payload:i.payload}
  compileProjectedEvent(event)
  trace.push({event_id:id,source_id:i.row.id,stage:i.stage,bucket:i.bucket,amount:i.amount===null?null:minorToMoney(i.amount)})
  return event
 })
 const scenario={id:plan.id,organization_id:plan.organization_id,classification_version_id:plan.classification_version_id,months:plan.months,events}
 const projection=runProjectionLedger(statement,scenario)
 const maturityControl=openingBuckets.map(bucket=>{
  const accrued=added[bucket],settled=paid[bucket],expected=openingAmounts[bucket]+accrued-settled
  const actual=moneyToMinor(projection.summary.closing_balance_sheet.buckets[bucket])
  // Sales taxes accrue directly to tax_payables in addition to planned payables.
  const generatedSalesTax=bucket==='tax_payables'?accruals.filter(a=>a.bucket==='trade_receivables').reduce((n,a)=>n+moneyToMinor(a.tax),0n):0n
  const reconciled=expected+generatedSalesTax===actual
  check(reconciled,'OPERATING_PLAN_MATURITY_RECONCILIATION_FAILED',bucket)
  return {bucket,opening_balance:minorToMoney(openingAmounts[bucket]),opening_scheduled:minorToMoney(openingScheduled[bucket]),opening_unscheduled:minorToMoney(openingAmounts[bucket]-openingScheduled[bucket]),new_accruals:minorToMoney(accrued),sales_tax_accrual:minorToMoney(generatedSalesTax),settled_in_horizon:minorToMoney(settled),closing_balance:minorToMoney(actual),scheduled_after_horizon:minorToMoney(tail.filter(t=>t.bucket===bucket).reduce((n,t)=>n+moneyToMinor(t.amount),0n)),reconciled}
 })
 return {schema_version:1,source:'explicit_operating_assumptions',plan_id:plan.id,scenario,projection,trace,accruals,scheduled_after_horizon:tail,maturity_control:maturityControl,
  policies:{quantity_decimal_places:3,money_decimal_places:2,rounding:'half_up_per_row_largest_remainder_for_terms',same_day_cash_order:'outflows_before_inflows',taxes:'user_supplied_rates_not_tax_advice',inventory:'aggregate_value_explicit_unit_cost_not_fifo',official_ledger_writes:0}}
}
