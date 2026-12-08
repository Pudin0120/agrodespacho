import {moneyToMinor,minorToMoney} from './foundation.mjs'
import {ProjectionError} from './projection-ledger.mjs'
import {nextMonth} from './closed-ledger.mjs'
import {analyzeProjectionLiquidity} from './liquidity-analysis.mjs'
import {replayScenarioRevision} from './scenario-replay.mjs'
const check=(ok,code,detail=null)=>{if(!ok)throw new ProjectionError(code,detail)}
const money=moneyToMinor,fmt=minorToMoney,min=(a,b)=>a<b?a:b
const keys=['principal','monthly_rate_bps','months','grace_months','method','upfront_fee']
const month=/^(?!0000)\d{4}-(0[1-9]|1[0-2])-01$/
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
export function validateLoan(input){
 check(input&&typeof input==='object'&&!Array.isArray(input)&&Object.keys(input).length===keys.length&&keys.every(k=>Object.hasOwn(input,k)),'INVALID_LOAN_INPUT')
 for(const k of ['principal','upfront_fee'])check(typeof input[k]==='string'&&/^\d{1,22}(?:\.\d{1,2})?$/.test(input[k]),'INVALID_LOAN_AMOUNT',k)
 const p=money(input.principal),fee=money(input.upfront_fee)
 check(p>0n&&fee<p,'INVALID_LOAN_AMOUNT')
 check(Number.isSafeInteger(input.monthly_rate_bps)&&input.monthly_rate_bps>=0&&input.monthly_rate_bps<=20000,'INVALID_LOAN_RATE')
 check(Number.isSafeInteger(input.months)&&input.months>=1&&input.months<=120&&Number.isSafeInteger(input.grace_months)&&input.grace_months>=0&&input.grace_months<input.months,'INVALID_LOAN_TERM')
 check(['level_payment','equal_principal'].includes(input.method),'INVALID_LOAN_METHOD')
 // Avoid a schedule with more positive amortizations than cents available.
 check(p>=BigInt(input.months-input.grace_months),'LOAN_PRINCIPAL_TOO_SMALL_FOR_TERM')
 return {...input,principal:fmt(p),upfront_fee:fmt(fee)}
}
export function parseLoanParams(q){
 const values={}
 for(const k of keys){const a=q.getAll(k);check(a.length===1,'INVALID_LOAN_INPUT',k);values[k]=a[0]}
 for(const k of ['months','grace_months','monthly_rate_bps']){check(/^\d{1,5}$/.test(values[k]),'INVALID_LOAN_INPUT',k);values[k]=Number(values[k])}
 return validateLoan(values)
}
const interest=(balance,rate)=>(balance*BigInt(rate)+5000n)/10000n
function remaining(principal,rate,periods,payment){
 let p=principal
 for(let i=0;i<periods&&p>0n;i++){
  const accrued=interest(p,rate),amort=payment-accrued
  if(amort<=0n)return p
  p-=min(p,amort)
 }
 return p
}
function levelPayment(p,rate,periods){
 // Smallest whole-cent payment that amortizes by maturity, using the actual
 // contractual rounding rule each month, not a floating-point annuity formula.
 let lo=0n,hi=p+interest(p,rate)
 while(hi-lo>1n){const mid=(hi+lo)/2n;if(remaining(p,rate,periods,mid)===0n)hi=mid;else lo=mid}
 check(remaining(p,rate,periods,hi)===0n&&remaining(p,rate,periods,hi-1n)>0n,'LOAN_PAYMENT_BOUNDARY_FAILED')
 return hi
}
export function buildLoanSchedule(startMonth,input){
 const policy=validateLoan(input)
 check(typeof startMonth==='string'&&month.test(startMonth),'INVALID_LOAN_START')
 const p=money(policy.principal),fee=money(policy.upfront_fee),n=policy.months-policy.grace_months,rate=policy.monthly_rate_bps
 const level=policy.method==='level_payment'?levelPayment(p,rate,n):null
 const equal=p/BigInt(n),residual=p%BigInt(n)
 let balance=p,totalInterest=0n,totalPrincipal=0n,totalService=0n,maxPayment=0n,period=startMonth
 const rows=[]
 for(let i=1;i<=policy.months;i++){
  check(month.test(period),'INVALID_LOAN_HORIZON')
  const opening=balance,accrued=interest(balance,rate),grace=i<=policy.grace_months
  let principal=0n
  if(!grace&&balance>0n){
   if(policy.method==='level_payment')principal=min(balance,level-accrued)
   else principal=min(balance,equal+(BigInt(i-policy.grace_months)<=residual?1n:0n))
   check(principal>0n,'LOAN_NEGATIVE_AMORTIZATION')
  }
  const payment=principal+accrued;balance-=principal;totalInterest+=accrued;totalPrincipal+=principal;totalService+=payment
  if(payment>maxPayment)maxPayment=payment
  rows.push({period:i,month_start:period,grace,opening_principal:fmt(opening),interest:fmt(accrued),principal:fmt(principal),payment:fmt(payment),closing_principal:fmt(balance),cumulative_interest:fmt(totalInterest)})
  period=nextMonth(period)
 }
 check(month.test(period)&&balance===0n&&totalPrincipal===p&&totalService===p+totalInterest,'LOAN_SCHEDULE_RECONCILIATION_FAILED')
 return {schema_version:1,source:'explicit_monthly_loan_schedule',start_month:startMonth,end_month_exclusive:period,policy,summary:{gross_disbursement:fmt(p),upfront_fee:fmt(fee),net_disbursement:fmt(p-fee),total_principal:fmt(totalPrincipal),total_interest:fmt(totalInterest),total_debt_service:fmt(totalService),total_financing_cost:fmt(totalInterest+fee),maximum_payment:fmt(maxPayment),level_payment:level===null?null:fmt(level),closing_principal:fmt(balance),reconciled:true},months:rows,policies:{rate:'explicit_effective_monthly_bps',timing:'disbursement_at_horizon_opening; payment_at_month_end',grace:'interest_only_no_capitalization',interest:'monthly_opening_principal_half_up_to_cent',level_payment:'minimum_integer_cent_payment_that_amortizes_by_maturity; final_payment_adjusted',equal_principal:'residual_cents_allocated_to_earliest_amortization_periods',fees:'single_explicit_upfront_fee_no_other_charges',official_ledger_writes:0}}
}
export function analyzeLoanOverlay(projection,input){
 const base=analyzeProjectionLiquidity(projection),schedule=buildLoanSchedule(projection.start_month,input),p=money(schedule.summary.gross_disbursement),fee=money(schedule.summary.upfront_fee)
 let incremental=p-fee,principal=p,service=0n,interestPaid=0n,minimum=null,firstGap=null
 const months=[]
 for(let i=0;i<base.months.length;i++){
  const m=base.months[i],s=schedule.months[i]
  const openingIncrement=incremental,openingPrincipal=principal
  const payment=s?money(s.payment):0n,amort=s?money(s.principal):0n,interest=s?money(s.interest):0n
  check(!s||s.month_start===m.month_start,'LOAN_MONTH_SCOPE_MISMATCH')
  incremental-=payment;principal-=amort;service+=payment;interestPaid+=interest
  const close=money(m.closing_cash)+incremental,preServiceMin=money(m.minimum_cash)+openingIncrement,lowest=min(preServiceMin,close)
  if(minimum===null||lowest<minimum)minimum=lowest
  if(lowest<0n&&firstGap===null)firstGap=m.month_start
  const op=money(m.operating),coverage=payment===0n?null:(()=>{const a=op<0n?-op:op,n=(a*10000n+payment/2n)/payment;return (op<0n&&n!==0n?'-':'')+String(n/10000n)+'.'+String(n%10000n).padStart(4,'0')})()
  check(principal>=0n&&principal===p-(service-interestPaid)&&incremental===p-fee-service,'LOAN_OVERLAY_RECONCILIATION_FAILED')
  months.push({month_start:m.month_start,baseline_closing_cash:m.closing_cash,baseline_minimum_cash:m.minimum_cash,incremental_cash_opening:fmt(openingIncrement),opening_principal:fmt(openingPrincipal),payment:fmt(payment),principal_paid:fmt(amort),interest_paid:fmt(interest),closing_principal:fmt(principal),incremental_cash_closing:fmt(incremental),closing_cash:fmt(close),minimum_cash:fmt(lowest),funding_gap:fmt(lowest<0n?-lowest:0n),baseline_operating_cash:m.operating,operating_cash_to_incremental_service:coverage})
 }
 check(minimum!==null,'LOAN_OVERLAY_RECONCILIATION_FAILED')
 const last=months.at(-1),remaining=schedule.months.slice(months.length)
 return {schema_version:1,source:'incremental_term_loan_cash_overlay',organization_id:projection.organization_id,scenario_id:projection.scenario_id,classification_version_id:projection.classification_version_id,currency_code:projection.currency_code,start_month:projection.start_month,end_month_exclusive:projection.end_month_exclusive,schedule,summary:{baseline_closing_cash:base.summary.closing_cash,baseline_minimum_cash:base.summary.minimum_cash,closing_cash:last.closing_cash,minimum_cash:fmt(minimum),maximum_funding_gap:fmt(minimum<0n?-minimum:0n),first_gap_month:firstGap,interest_paid_in_horizon:fmt(interestPaid),debt_service_in_horizon:fmt(service),principal_remaining_at_horizon:fmt(principal),service_after_horizon:fmt(remaining.reduce((n,r)=>n+money(r.payment),0n)),months_after_horizon:remaining.length,reconciled:true},months,policies:{...schedule.policies,overlay:'cash_only_not_balance_sheet_or_income_restatement',existing_debt:'preserved_in_baseline',coverage:'baseline_operating_cash_over_incremental_service_only_not_contractual_DSCR',minimum:'baseline_intramonth_minimum_plus_opening_increment_and_after_month_end_payment',official_ledger_writes:0}}
}
export async function loadLoanOverlay(client,org,scenario,revision,policy){
 check([org,scenario,revision].every(v=>typeof v==='string'&&uuid.test(v)),'INVALID_LOAN_SCOPE')
 const replay=await replayScenarioRevision(client,org,scenario,revision)
 if(!replay)return null
 return {revision_id:replay.revision.revision_id,input_sha256:replay.revision.input_sha256,...analyzeLoanOverlay(replay.projection,policy)}
}

// Borrower effective cost is the unique rate equating net disbursement with
// the rounded repayment schedule. Include the upfront fee once, not twice.
// Bound the calculation to a declared monthly interval; never extrapolate.
export function loanEffectiveCost(schedule){
 check(schedule?.source==='explicit_monthly_loan_schedule'&&Array.isArray(schedule.months)&&schedule.months.length===schedule.policy?.months&&schedule.months.length>=1&&schedule.months.length<=120&&schedule.summary?.reconciled===true,'INVALID_LOAN_COST_SCHEDULE')
 const net=money(schedule.summary.net_disbursement),gross=money(schedule.summary.gross_disbursement),fee=money(schedule.summary.upfront_fee)
 check(net>0n&&fee>=0n&&gross-fee===net,'LOAN_COST_RECONCILIATION_FAILED')
 const flows=schedule.months.map((r,i)=>{
  check(r.period===i+1,'LOAN_COST_RECONCILIATION_FAILED')
  const payment=money(r.payment),principal=money(r.principal),interest=money(r.interest)
  check(payment>=0n&&principal>=0n&&interest>=0n&&payment===principal+interest,'LOAN_COST_RECONCILIATION_FAILED')
  return payment
 })
 const total=flows.reduce((a,b)=>a+b,0n)
 check(total===money(schedule.summary.total_debt_service)&&total>=gross,'LOAN_COST_RECONCILIATION_FAILED')
 const sign=bps=>{
  const b=10000n,d=b+BigInt(bps),n=BigInt(flows.length)
  let numerator=-net*d**n
  for(let i=0;i<flows.length;i++)if(flows[i]!==0n)numerator+=flows[i]*b**BigInt(i+1)*d**BigInt(flows.length-i-1)
  return numerator
 }
 function result(lo,hi,status){
  // Outward bounds for effective annual equivalent, in basis points.
  const b=10000n,den=b**12n,annual=r=>((b+BigInt(r))**12n-den)*b
  const a=annual(lo),z=annual(hi)
  return {status,monthly_lower_bps:lo,monthly_upper_bps:hi,annual_lower_bps:(a/den).toString(),annual_upper_bps:((z+den-1n)/den).toString(),reason:null}
 }
 let lo=0,hi=20000
 if(sign(lo)===0n)return result(0,0,'exact')
 const upper=sign(hi)
 if(upper>0n)return {status:'outside_supported_range',monthly_lower_bps:null,monthly_upper_bps:null,annual_lower_bps:null,annual_upper_bps:null,reason:'effective_cost_exceeds_200_percent_monthly'}
 if(upper===0n)return result(hi,hi,'exact')
 while(hi-lo>1){const mid=Math.floor((lo+hi)/2),v=sign(mid);if(v===0n)return result(mid,mid,'exact');if(v>0n)lo=mid;else hi=mid}
 return result(lo,hi,'bracketed')
}
export function compareLoanMethods(projection,input){
 const policy=validateLoan(input),methods=['level_payment','equal_principal']
 const alternatives=methods.map(method=>{const overlay=analyzeLoanOverlay(projection,{...policy,method});return {method,overlay,effective_cost:loanEffectiveCost(overlay.schedule)}})
 const [a,b]=alternatives
 const d=(x,y)=>fmt(money(y)-money(x))
 check(a.overlay.schedule.summary.net_disbursement===b.overlay.schedule.summary.net_disbursement&&a.overlay.schedule.end_month_exclusive===b.overlay.schedule.end_month_exclusive,'LOAN_COMPARISON_SCOPE_MISMATCH')
 const horizon={}
 for(const k of ['closing_cash','minimum_cash','maximum_funding_gap','interest_paid_in_horizon','debt_service_in_horizon','principal_remaining_at_horizon','service_after_horizon'])horizon[k]=d(a.overlay.summary[k],b.overlay.summary[k])
 for(const k of ['total_interest','total_financing_cost','maximum_payment'])horizon[k]=d(a.overlay.schedule.summary[k],b.overlay.schedule.summary[k])
 return {schema_version:1,source:'same_terms_loan_method_comparison',organization_id:projection.organization_id,scenario_id:projection.scenario_id,classification_version_id:projection.classification_version_id,currency_code:projection.currency_code,start_month:projection.start_month,end_month_exclusive:projection.end_month_exclusive,alternatives,delta_equal_principal_minus_level_payment:horizon,policies:{fixed_terms:'same_gross_principal_fee_rate_term_grace_and_baseline',effective_cost:'net_disbursement_against_rounded_monthly_payments; monthly_integer_bps_bracket; effective_annual_outward_bounds',ranking:'none',official_ledger_writes:0}}
}
export async function loadLoanMethodComparison(client,org,scenario,revision,policy){
 check([org,scenario,revision].every(v=>typeof v==='string'&&uuid.test(v)),'INVALID_LOAN_SCOPE')
 const replay=await replayScenarioRevision(client,org,scenario,revision)
 if(!replay)return null
 return {revision_id:replay.revision.revision_id,input_sha256:replay.revision.input_sha256,...compareLoanMethods(replay.projection,policy)}
}
