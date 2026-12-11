import {moneyToMinor,minorToMoney,taxonomy} from './foundation.mjs'
import {nextMonth} from './closed-ledger.mjs'
import {ProjectionError} from './projection-ledger.mjs'

const categories=['operating','investing','financing']
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const check=(ok,code,detail=null)=>{if(!ok)throw new ProjectionError(code,detail)}
const zeros=()=>Object.fromEntries(categories.map(k=>[k,0n]))
const fmt=minorToMoney
const positive=n=>n>0n?n:0n
const min=(a,b)=>a<b?a:b
const max=(a,b)=>a>b?a:b
function exact(v,detail){
 try{return moneyToMinor(v)}catch{throw new ProjectionError('INVALID_LIQUIDITY_AMOUNT',detail)}
}
function same(v,n,detail){check(exact(v,detail)===n,'LIQUIDITY_RECONCILIATION_FAILED',detail)}
function validDate(s){
 if(typeof s!=='string'||!/^(?!0000)\d{4}-\d{2}-\d{2}$/.test(s))return false
 const d=new Date(s+'T00:00:00Z')
 return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===s
}
function month(s){return validDate(s)&&s.endsWith('-01')}
function nextDay(s){return new Date(Date.parse(s+'T00:00:00Z')+86400000).toISOString().slice(0,10)}
function readVoucher(v){
 check(v&&typeof v.id==='string'&&uuid.test(v.id)&&validDate(v.business_date)&&Number.isSafeInteger(v.sequence)&&v.sequence>=1&&v.sequence<=1000000&&Array.isArray(v.lines)&&v.lines.length>=2&&v.lines.length<=36,'INVALID_LIQUIDITY_VOUCHER',v?.id)
 let cash=0n,debit=0n,credit=0n
 const seen=new Set()
 for(const l of v.lines){
  check(l&&typeof l.bucket==='string'&&Object.hasOwn(taxonomy,l.bucket)&&!seen.has(l.bucket),'INVALID_LIQUIDITY_VOUCHER',v.id)
  seen.add(l.bucket)
  const d=exact(l.debit,v.id),c=exact(l.credit,v.id)
  check((d>0n&&c===0n)||(c>0n&&d===0n),'INVALID_LIQUIDITY_VOUCHER',v.id)
  debit+=d;credit+=c
  if(l.bucket==='cash')cash+=d-c
 }
 check(debit===credit&&debit>0n,'INVALID_LIQUIDITY_VOUCHER',v.id)
 same(v.total_debit,debit,v.id);same(v.total_credit,credit,v.id);same(v.cash_effect,cash,v.id)
 const flow=Object.fromEntries(categories.map(k=>[k,exact(v.cash_flow?.[k],v.id)]))
 check(categories.reduce((n,k)=>n+flow[k],0n)===cash,'LIQUIDITY_RECONCILIATION_FAILED',v.id)
 return {id:v.id.toLowerCase(),date:v.business_date,sequence:v.sequence,cash,flow}
}
function createCounter(){return {days:0,first:null,last:null,current_run:0,longest_run:0}}
function mark(c,breach,date){
 if(breach){c.days++;c.first??=date;c.last=date;c.current_run++;c.longest_run=Math.max(c.longest_run,c.current_run)}
 else c.current_run=0
}
function summaryCounter(c){return {days:c.days,first_date:c.first,last_date:c.last,longest_consecutive_days:c.longest_run}}
function accum(dst,src){for(const k of categories)dst[k]+=src[k]}
function serializedFlow(v){return Object.fromEntries(categories.map(k=>[k,fmt(v[k])]))}

export function analyzeProjectionLiquidity(projection,reserveAmount='0.00'){
 check(typeof reserveAmount==='string'&&/^\d{1,22}(?:\.\d{1,2})?$/.test(reserveAmount),'INVALID_LIQUIDITY_RESERVE')
 const reserve=exact(reserveAmount,'reserve')
 check(projection?.schema_version===1&&projection.source==='prospective_simulation_only'&&projection.summary?.official_ledger_writes===0&&month(projection.start_month)&&month(projection.end_month_exclusive)&&Array.isArray(projection.months)&&projection.months.length>=1&&projection.months.length<=36&&Array.isArray(projection.vouchers)&&projection.vouchers.length<=2000,'INVALID_LIQUIDITY_PROJECTION')
 let cursor=projection.start_month
 for(const m of projection.months){check(m?.month_start===cursor&&m.control?.reconciled===true,'INVALID_LIQUIDITY_MONTH',cursor);cursor=nextMonth(cursor)}
 check(cursor===projection.end_month_exclusive,'INVALID_LIQUIDITY_HORIZON')
 const byDate=new Map(),ids=new Set()
 let last=null
 for(const raw of projection.vouchers){
  const v=readVoucher(raw)
  check(v.date>=projection.start_month&&v.date<projection.end_month_exclusive&&!ids.has(v.id),'INVALID_LIQUIDITY_VOUCHER',v.id)
  check(!last||v.date>last.date||(v.date===last.date&&v.sequence>last.sequence),'INVALID_LIQUIDITY_VOUCHER_ORDER',v.id)
  ids.add(v.id);last=v
  if(!byDate.has(v.date))byDate.set(v.date,[])
  byDate.get(v.date).push(v)
 }
 const opening=exact(projection.summary.cash_flow?.opening_cash,'horizon opening')
 same(projection.summary.opening_balance_sheet?.buckets?.cash,opening,'opening balance sheet')
 let cash=opening,overallMin=opening,eventCount=0,overallIn=0n,overallOut=0n
 const allFlow=zeros(),days=[],months=[]
 const intraday=createCounter(),endOfDay=createCounter(),reserveIntraday=createCounter(),reserveEndOfDay=createCounter()
 let minDate=null,minimumEventId=null
 for(const projectedMonth of projection.months){
  const start=projectedMonth.month_start,stop=nextMonth(start),monthlyOpening=cash
  const monthlyFlow=zeros(),mIntraday=createCounter(),mEndOfDay=createCounter(),mReserveIntraday=createCounter(),mReserveEndOfDay=createCounter()
  let monthlyMin=cash,monthlyIn=0n,monthlyOut=0n,monthlyEvents=0
  same(projectedMonth.cash_flow?.opening_cash,cash,start+' opening')
  same(projectedMonth.opening_balance_sheet?.buckets?.cash,cash,start+' opening balance sheet')
  for(let date=start;date<stop;date=nextDay(date)){
   const openingDay=cash,flow=zeros()
   let minimum=cash,inflow=0n,outflow=0n,firstNegativeEvent=null,firstReserveEvent=null,dayMinimumEvent=null
   const vouchers=byDate.get(date)??[]
   for(const v of vouchers){
    cash+=v.cash
    if(v.cash>0n)inflow+=v.cash
    if(v.cash<0n)outflow-=v.cash
    if(cash<minimum){minimum=cash;dayMinimumEvent=v.id}
    if(cash<0n&&firstNegativeEvent===null)firstNegativeEvent=v.id
    if(cash<reserve&&firstReserveEvent===null)firstReserveEvent=v.id
    accum(flow,v.flow)
   }
   // Opening shortfalls are not attributed to a later event that merely inherited them.
   if(openingDay<0n)firstNegativeEvent=null
   if(openingDay<reserve)firstReserveEvent=null
   if(minimum<overallMin){overallMin=minimum;minDate=date;minimumEventId=dayMinimumEvent}
   monthlyMin=min(monthlyMin,minimum)
   check(cash-openingDay===inflow-outflow&&cash-openingDay===categories.reduce((n,k)=>n+flow[k],0n),'LIQUIDITY_RECONCILIATION_FAILED',date)
   const negative=minimum<0n,negativeClose=cash<0n,belowReserve=minimum<reserve,reserveClose=cash<reserve
   for(const c of [intraday,mIntraday])mark(c,negative,date)
   for(const c of [endOfDay,mEndOfDay])mark(c,negativeClose,date)
   for(const c of [reserveIntraday,mReserveIntraday])mark(c,belowReserve,date)
   for(const c of [reserveEndOfDay,mReserveEndOfDay])mark(c,reserveClose,date)
   accum(monthlyFlow,flow);monthlyIn+=inflow;monthlyOut+=outflow;monthlyEvents+=vouchers.length
   days.push({date,month_start:start,opening_cash:fmt(openingDay),inflows:fmt(inflow),outflows:fmt(outflow),...serializedFlow(flow),net_movement:fmt(cash-openingDay),closing_cash:fmt(cash),minimum_cash:fmt(minimum),funding_gap:fmt(positive(-minimum)),reserve_gap:fmt(positive(reserve-minimum)),negative_intraday:negative,negative_close:negativeClose,below_reserve_intraday:belowReserve,below_reserve_close:reserveClose,event_count:vouchers.length,minimum_event_id:dayMinimumEvent,first_negative_event_id:firstNegativeEvent,first_reserve_breach_event_id:firstReserveEvent})
  }
  const control=projectedMonth.cash_flow
  for(const k of categories)same(control[k],monthlyFlow[k],start+' '+k)
  same(control.closing_cash,cash,start+' closing');same(control.minimum_cash,monthlyMin,start+' minimum');same(control.funding_gap,positive(-monthlyMin),start+' funding gap');same(control.net_cash_movement,cash-monthlyOpening,start+' net movement')
  same(projectedMonth.balance_sheet?.buckets?.cash,cash,start+' closing balance sheet')
  check(projectedMonth.control?.event_count===monthlyEvents,'LIQUIDITY_RECONCILIATION_FAILED',start+' event count')
  accum(allFlow,monthlyFlow);overallIn+=monthlyIn;overallOut+=monthlyOut;eventCount+=monthlyEvents
  months.push({month_start:start,opening_cash:fmt(monthlyOpening),closing_cash:fmt(cash),minimum_cash:fmt(monthlyMin),inflows:fmt(monthlyIn),outflows:fmt(monthlyOut),net_movement:fmt(cash-monthlyOpening),...serializedFlow(monthlyFlow),funding_gap:fmt(positive(-monthlyMin)),reserve_gap:fmt(positive(reserve-monthlyMin)),event_count:monthlyEvents,negative_intraday:summaryCounter(mIntraday),negative_close:summaryCounter(mEndOfDay),below_reserve_intraday:summaryCounter(mReserveIntraday),below_reserve_close:summaryCounter(mReserveEndOfDay)})
 }
 const summary=projection.summary
 for(const k of categories)same(summary.cash_flow[k],allFlow[k],'horizon '+k)
 same(summary.cash_flow.closing_cash,cash,'horizon closing');same(summary.closing_balance_sheet?.buckets?.cash,cash,'horizon closing balance sheet');same(summary.cash_flow.minimum_cash,overallMin,'horizon minimum');same(summary.cash_flow.maximum_funding_gap,positive(-overallMin),'horizon funding gap')
 check(eventCount===projection.vouchers.length&&eventCount===summary.event_count&&cash-opening===overallIn-overallOut,'LIQUIDITY_RECONCILIATION_FAILED','horizon movements')
 return {schema_version:1,source:'reconciled_prospective_vouchers',organization_id:projection.organization_id,scenario_id:projection.scenario_id,classification_version_id:projection.classification_version_id,currency_code:projection.currency_code,start_month:projection.start_month,end_month_exclusive:projection.end_month_exclusive,minimum_reserve:fmt(reserve),
  summary:{opening_cash:fmt(opening),closing_cash:fmt(cash),minimum_cash:fmt(overallMin),minimum_date:minDate??projection.start_month,minimum_event_id:minimumEventId,inflows:fmt(overallIn),outflows:fmt(overallOut),net_movement:fmt(cash-opening),...serializedFlow(allFlow),maximum_funding_gap:fmt(positive(-overallMin)),maximum_reserve_gap:fmt(positive(reserve-overallMin)),negative_intraday:summaryCounter(intraday),negative_close:summaryCounter(endOfDay),below_reserve_intraday:summaryCounter(reserveIntraday),below_reserve_close:summaryCounter(reserveEndOfDay),event_count:eventCount,calendar_days:days.length,reconciled:true},
  months,days}
}
