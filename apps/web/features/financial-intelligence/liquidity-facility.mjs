import {moneyToMinor,minorToMoney} from './foundation.mjs'
import {ProjectionError} from './projection-ledger.mjs'
import {analyzeProjectionLiquidity} from './liquidity-analysis.mjs'
import {replayScenarioRevision} from './scenario-replay.mjs'
const check=(ok,code,detail=null)=>{if(!ok)throw new ProjectionError(code,detail)}
const fmt=minorToMoney,money=moneyToMinor
const max=(a,b)=>a>b?a:b,min=(a,b)=>a<b?a:b,pos=n=>max(n,0n)
const keys=['reserve','credit_limit','annual_rate_bps','repay_surplus']
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const denominator=365n*10000n
export function validateFacility(input){
 check(input&&typeof input==='object'&&!Array.isArray(input)&&Object.keys(input).length===keys.length&&keys.every(k=>Object.hasOwn(input,k)),'INVALID_FACILITY_INPUT')
 for(const k of ['reserve','credit_limit'])check(typeof input[k]==='string'&&/^\d{1,22}(?:\.\d{1,2})?$/.test(input[k]),'INVALID_FACILITY_AMOUNT',k)
 check(Number.isSafeInteger(input.annual_rate_bps)&&input.annual_rate_bps>=0&&input.annual_rate_bps<=20000&&typeof input.repay_surplus==='boolean','INVALID_FACILITY_POLICY')
 return {reserve:fmt(money(input.reserve)),credit_limit:fmt(money(input.credit_limit)),annual_rate_bps:input.annual_rate_bps,repay_surplus:input.repay_surplus}
}
export function parseFacilityParams(q){
 const values={}
 for(const k of keys){const a=q.getAll(k);check(a.length===1,'INVALID_FACILITY_INPUT',k);values[k]=a[0]}
 check(/^\d{1,5}$/.test(values.annual_rate_bps)&&['true','false'].includes(values.repay_surplus),'INVALID_FACILITY_POLICY')
 return validateFacility({...values,annual_rate_bps:Number(values.annual_rate_bps),repay_surplus:values.repay_surplus==='true'})
}
// Incremental facility overlay: never creates vouchers, never mutates the
// original scenario, never removes existing debt or funding movements.
export function simulateLiquidityFacility(projection,input){
 const policy=validateFacility(input),reserve=money(policy.reserve),limit=money(policy.credit_limit),rate=BigInt(policy.annual_rate_bps)
 const baseline=analyzeProjectionLiquidity(projection,policy.reserve),byDate=new Map()
 for(const v of projection.vouchers){if(!byDate.has(v.business_date))byDate.set(v.business_date,[]);byDate.get(v.business_date).push(v)}
 let cash=money(baseline.summary.opening_cash),principal=0n,drawn=0n,repaid=0n,interest=0n,peak=0n,accrual=0n,minimum=null,firstBreach=null,minimumDate=null
 let breachDays=0,negativeDays=0,daysWithDraw=0,daysWithRepayment=0,run=0,longest=0
 const days=[],months=[]
 let m=null
 function monthRow(day){
  return {month_start:day.month_start,opening_cash:cash,opening_principal:principal,draws:0n,repayments:0n,interest_paid:0n,baseline_net_movement:0n,minimum_cash:null,peak_principal:principal,breach_days:0,negative_days:0}
 }
 for(let i=0;i<baseline.days.length;i++){
  const day=baseline.days[i],last=i===baseline.days.length-1,monthEnd=last||baseline.days[i+1].month_start!==day.month_start
  if(!m)m=monthRow(day)
  const openingCash=cash,openingPrincipal=principal
  let dayDraw=0n,dayRepay=0n,dayInterest=0n,dayPeak=principal,dayMinimum=null,dayBreachEvent=null,dayBreachPhase=null
  const observe=(phase,eventId=null)=>{
   if(dayMinimum===null||cash<dayMinimum)dayMinimum=cash
   if(cash<reserve&&dayBreachPhase===null){dayBreachPhase=phase;dayBreachEvent=eventId}
  }
  function cover(required){
   const amount=min(pos(required),limit-principal)
   check(amount>=0n,'FACILITY_LIMIT_RECONCILIATION_FAILED',day.date)
   principal+=amount;cash+=amount;dayDraw+=amount;drawn+=amount
   dayPeak=max(dayPeak,principal);peak=max(peak,principal)
  }
  // Draw before the day's first obligation, or before an individual voucher
  // that would otherwise breach the reserve. No fabricated intraday timestamps.
  cover(reserve-cash);observe('opening')
  for(const v of byDate.get(day.date)??[]){
   const movement=money(v.cash_effect)
   if(movement<0n)cover(reserve-(cash+movement))
   cash+=movement;observe('voucher',v.id)
  }
  // Conservative daily-peak nominal ACT/365, including intraday use even
  // if principal is repaid the same day. Accumulate exact rational cents.
  accrual+=dayPeak*rate
  if(monthEnd){
   dayInterest=(accrual+denominator/2n)/denominator;accrual=0n
   if(dayInterest>0n){cover(reserve-(cash-dayInterest));cash-=dayInterest;interest+=dayInterest;observe('interest')}
  }
  if(policy.repay_surplus&&cash>reserve&&principal>0n){
   dayRepay=min(cash-reserve,principal);principal-=dayRepay;cash-=dayRepay;repaid+=dayRepay
   observe('repayment')
  }
  check(principal>=0n&&principal<=limit&&principal===drawn-repaid,'FACILITY_PRINCIPAL_RECONCILIATION_FAILED',day.date)
  check(cash===money(day.closing_cash)+principal-interest&&cash-openingCash===money(day.net_movement)+dayDraw-dayRepay-dayInterest,'FACILITY_CASH_RECONCILIATION_FAILED',day.date)
  const gap=pos(reserve-dayMinimum),negative=pos(-dayMinimum)
  if(minimum===null||dayMinimum<minimum){minimum=dayMinimum;minimumDate=day.date}
  if(gap>0n){breachDays++;firstBreach??=day.date;run++;longest=Math.max(longest,run)}else run=0
  if(negative>0n)negativeDays++
  if(dayDraw>0n)daysWithDraw++
  if(dayRepay>0n)daysWithRepayment++
  m.draws+=dayDraw;m.repayments+=dayRepay;m.interest_paid+=dayInterest;m.baseline_net_movement+=money(day.net_movement)
  m.minimum_cash=m.minimum_cash===null?dayMinimum:min(m.minimum_cash,dayMinimum);m.peak_principal=max(m.peak_principal,dayPeak)
  if(gap>0n)m.breach_days++
  if(negative>0n)m.negative_days++
  days.push({date:day.date,month_start:day.month_start,baseline_closing_cash:day.closing_cash,baseline_minimum_cash:day.minimum_cash,opening_cash:fmt(openingCash),opening_principal:fmt(openingPrincipal),draws:fmt(dayDraw),repayments:fmt(dayRepay),interest_paid:fmt(dayInterest),closing_cash:fmt(cash),minimum_cash:fmt(dayMinimum),closing_principal:fmt(principal),peak_principal:fmt(dayPeak),unused_limit:fmt(limit-principal),reserve_gap:fmt(gap),funding_gap:fmt(negative),first_breach_phase:dayBreachPhase,first_breach_event_id:dayBreachEvent})
  if(monthEnd){
   check(cash-m.opening_cash===m.baseline_net_movement+m.draws-m.repayments-m.interest_paid&&principal-m.opening_principal===m.draws-m.repayments,'FACILITY_MONTH_RECONCILIATION_FAILED',m.month_start)
   months.push({...Object.fromEntries(Object.entries(m).map(([k,v])=>[k,typeof v==='bigint'?fmt(v):v])),closing_cash:fmt(cash),closing_principal:fmt(principal),reserve_gap:fmt(pos(reserve-m.minimum_cash))});m=null
  }
 }
 check(accrual===0n&&minimum!==null&&drawn-repaid===principal&&cash===money(baseline.summary.closing_cash)+principal-interest,'FACILITY_HORIZON_RECONCILIATION_FAILED')
 return {schema_version:1,source:'incremental_revolving_credit_simulation',organization_id:projection.organization_id,scenario_id:projection.scenario_id,classification_version_id:projection.classification_version_id,currency_code:projection.currency_code,start_month:projection.start_month,end_month_exclusive:projection.end_month_exclusive,policy,
 baseline:{opening_cash:baseline.summary.opening_cash,closing_cash:baseline.summary.closing_cash,minimum_cash:baseline.summary.minimum_cash,maximum_reserve_gap:baseline.summary.maximum_reserve_gap,breach_days:baseline.summary.below_reserve_intraday.days},
 summary:{status:negativeDays>0?'uncovered_cash_shortfall':breachDays>0?'uncovered_reserve_gap':'reserve_maintained',opening_cash:baseline.summary.opening_cash,closing_cash:fmt(cash),minimum_cash:fmt(minimum),minimum_date:minimumDate,maximum_reserve_gap:fmt(pos(reserve-minimum)),maximum_funding_gap:fmt(pos(-minimum)),total_draws:fmt(drawn),total_repayments:fmt(repaid),total_interest:fmt(interest),closing_principal:fmt(principal),peak_principal:fmt(peak),unused_limit_at_peak:fmt(limit-peak),breach_days:breachDays,negative_days:negativeDays,longest_breach_days:longest,first_breach_date:firstBreach,days_with_draw:daysWithDraw,days_with_repayment:daysWithRepayment,calendar_days:days.length,reconciled:true},
 months,days,policies:{credit_limit:'explicit_user_assumption_not_credit_approval',interest:'nominal_act_365_daily_peak_principal_monthly_half_up',interest_payment:'month_end_and_horizon_end; draws for payment are not charged again that day',repayment:'optional_end_of_day_surplus_above_reserve',fees:'not_included',existing_financing:'preserved_in_baseline',accounting:'cash_overlay_only_no_integrated_balance_sheet_or_profit_restatement',official_ledger_writes:0}}
}
export async function loadLiquidityFacility(client,org,scenario,revision,policy){
 check([org,scenario,revision].every(v=>typeof v==='string'&&uuid.test(v)),'INVALID_FACILITY_SCOPE')
 const replay=await replayScenarioRevision(client,org,scenario,revision)
 if(!replay)return null
 return {revision_id:replay.revision.revision_id,input_sha256:replay.revision.input_sha256,...simulateLiquidityFacility(replay.projection,policy)}
}

// If the ceiling maintains reserve at every observed stage, its draw decisions
// were never constrained. Any cap at least its peak principal yields the same
// path; a smaller cap cannot meet at least one required draw. Verify the exact
// cent boundary rather than relying on an assumed monotone numeric search.
export function sizeLiquidityFacility(projection,input){
 const policy=validateFacility(input),ceiling=simulateLiquidityFacility(projection,policy)
 const metadata={schema_version:1,source:'minimum_revolving_credit_limit_simulation',organization_id:projection.organization_id,scenario_id:projection.scenario_id,classification_version_id:projection.classification_version_id,currency_code:projection.currency_code,start_month:projection.start_month,end_month_exclusive:projection.end_month_exclusive,ceiling_policy:policy,ceiling_summary:ceiling.summary,policies:{...ceiling.policies,sizing:'smallest_feasible_cent_for_fixed_reserve_rate_repayment_and_baseline',proof:'feasible_ceiling_peak_then_replay_and_one_cent_less',outside_ceiling:'not_extrapolated'}}
 if(ceiling.summary.status!=='reserve_maintained')return {...metadata,status:'ceiling_insufficient',minimum_limit:null,minimum_result:null,predecessor:null,ceiling_result:ceiling,evaluations:1}
 const peak=money(ceiling.summary.peak_principal),ceilingAmount=money(policy.credit_limit)
 check(peak<=ceilingAmount,'FACILITY_SIZING_RECONCILIATION_FAILED')
 const minimumLimit=fmt(peak),minimum=peak===ceilingAmount?ceiling:simulateLiquidityFacility(projection,{...policy,credit_limit:minimumLimit})
 let evaluations=peak===ceilingAmount?1:2
 check(minimum.summary.status==='reserve_maintained'&&minimum.summary.peak_principal===minimumLimit,'FACILITY_SIZING_RECONCILIATION_FAILED')
 check(minimum.days.length===ceiling.days.length,'FACILITY_SIZING_RECONCILIATION_FAILED')
 for(let i=0;i<minimum.days.length;i++){
  const a=minimum.days[i],b=ceiling.days[i]
  for(const k of ['date','draws','repayments','interest_paid','closing_cash','minimum_cash','closing_principal','peak_principal','reserve_gap'])check(a[k]===b[k],'FACILITY_SIZING_RECONCILIATION_FAILED',a.date)
 }
 let predecessor=null
 if(peak>0n){
  const less=fmt(peak-1n),trial=simulateLiquidityFacility(projection,{...policy,credit_limit:less});evaluations++
  check(trial.summary.status!=='reserve_maintained'&&money(trial.summary.maximum_reserve_gap)>0n,'FACILITY_SIZING_BOUNDARY_FAILED')
  predecessor={credit_limit:less,status:trial.summary.status,maximum_reserve_gap:trial.summary.maximum_reserve_gap,first_breach_date:trial.summary.first_breach_date}
 }
 return {...metadata,status:'minimum_verified',minimum_limit:minimumLimit,minimum_result:minimum,predecessor,ceiling_result:null,evaluations}
}
export async function loadLiquidityFacilitySizing(client,org,scenario,revision,policy){
 check([org,scenario,revision].every(v=>typeof v==='string'&&uuid.test(v)),'INVALID_FACILITY_SCOPE')
 const replay=await replayScenarioRevision(client,org,scenario,revision)
 if(!replay)return null
 return {revision_id:replay.revision.revision_id,input_sha256:replay.revision.input_sha256,...sizeLiquidityFacility(replay.projection,policy)}
}
