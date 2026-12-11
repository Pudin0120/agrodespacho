import {createHash} from 'node:crypto'
import {moneyToMinor,minorToMoney} from './foundation.mjs'
import {ProjectionError} from './projection-ledger.mjs'
import {analyzeProjectionLiquidity} from './liquidity-analysis.mjs'
import {analyzeProjectedIndicators} from './indicators.mjs'
import {validateLoan,buildLoanSchedule,loanEffectiveCost} from './term-loan.mjs'
import {replayScenarioRevision} from './scenario-replay.mjs'
const check=(ok,code,detail=null)=>{if(!ok)throw new ProjectionError(code,detail)}
const money=moneyToMinor,fmt=minorToMoney,abs=n=>n<0n?-n:n,min=(a,b)=>a<b?a:b,max=(a,b)=>a>b?a:b
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const month=/^(?!0000)\d{4}-(0[1-9]|1[0-2])-01$/
const debt=['short_term_debt','long_term_debt']
const own=(o,k)=>!!o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===k.length&&k.every(x=>Object.hasOwn(o,x))
const decimal=v=>{check(typeof v==='string'&&/^\d{1,22}(?:\.\d{1,2})?$/.test(v),'INVALID_SEASONAL_AMOUNT');return fmt(money(v))}
const ratioText=(n,d)=>{
 if(d===0n)return null
 const q=(abs(n)*10000n+d/2n)/d
 return (n<0n&&q!==0n?'-':'')+String(q/10000n)+'.'+String(q%10000n).padStart(4,'0')
}
export function validateSeasonalPolicy(p){
 check(own(p,['reserve','minimum_coverage_bps','maximum_new_principal','maximum_tail_service','require_no_operational_issues','alternatives'])&&typeof p.require_no_operational_issues==='boolean'&&(p.minimum_coverage_bps===null||Number.isSafeInteger(p.minimum_coverage_bps)&&p.minimum_coverage_bps>=0&&p.minimum_coverage_bps<=100000)&&Array.isArray(p.alternatives)&&p.alternatives.length<=6,'INVALID_SEASONAL_POLICY')
 const alternatives=p.alternatives.map(a=>{
  check(own(a,['draw_month','loan'])&&typeof a.draw_month==='string'&&month.test(a.draw_month),'INVALID_SEASONAL_DRAW_MONTH')
  return {draw_month:a.draw_month,loan:validateLoan(a.loan)}
 })
 check(new Set(alternatives.map(a=>JSON.stringify(a))).size===alternatives.length,'DUPLICATE_SEASONAL_ALTERNATIVE')
 return {reserve:decimal(p.reserve),minimum_coverage_bps:p.minimum_coverage_bps,maximum_new_principal:p.maximum_new_principal===null?null:decimal(p.maximum_new_principal),maximum_tail_service:p.maximum_tail_service===null?null:decimal(p.maximum_tail_service),require_no_operational_issues:p.require_no_operational_issues,alternatives}
}
export function parseSeasonalParams(q){
 const one=k=>{const v=q.getAll(k);check(v.length===1,'INVALID_SEASONAL_PARAMETER',k);return v[0]}
 const coverage=one('coverage'),clear=one('clear')
 check((coverage===''||/^\d{1,6}$/.test(coverage))&&['0','1'].includes(clear),'INVALID_SEASONAL_PARAMETER')
 const alternatives=q.getAll('offer').map(v=>{
  const a=v.split(':');check(a.length===7&&a.slice(2,5).every(x=>/^\d{1,5}$/.test(x)),'INVALID_SEASONAL_OFFER')
  return {draw_month:a[0],loan:{principal:a[1],monthly_rate_bps:Number(a[2]),months:Number(a[3]),grace_months:Number(a[4]),method:a[5],upfront_fee:a[6]}}
 })
 return validateSeasonalPolicy({reserve:one('reserve'),minimum_coverage_bps:coverage===''?null:Number(coverage),maximum_new_principal:one('max_principal')||null,maximum_tail_service:one('max_tail')||null,require_no_operational_issues:clear==='1',alternatives})
}
export function encodeSeasonalParams(input){
 const p=validateSeasonalPolicy(input),q=new URLSearchParams({reserve:p.reserve,coverage:p.minimum_coverage_bps===null?'':String(p.minimum_coverage_bps),max_principal:p.maximum_new_principal??'',max_tail:p.maximum_tail_service??'',clear:p.require_no_operational_issues?'1':'0'})
 for(const a of p.alternatives){const l=a.loan;q.append('offer',[a.draw_month,l.principal,l.monthly_rate_bps,l.months,l.grace_months,l.method,l.upfront_fee].join(':'))}
 return q
}
function amount(v,buckets,side){return v.lines.filter(l=>buckets.includes(l.bucket)).reduce((n,l)=>n+money(l[side]),0n)}
function debtBalance(sheet){return debt.reduce((n,k)=>n+money(sheet.buckets[k]),0n)}
export function analyzeRecordedDebt(projection,verifiedOperatingSource=null){
 const knownOperatingPayments=new Set((verifiedOperatingSource?.trace??[]).filter(t=>t.stage==='payment').map(t=>t.event_id))
 analyzeProjectedIndicators(projection)
 const liquidity=analyzeProjectionLiquidity(projection),byMonth=new Map(projection.months.map(m=>[m.month_start,[]]))
 for(const v of projection.vouchers){const key=v.business_date.slice(0,7)+'-01';check(byMonth.has(key),'DEBT_VOUCHER_SCOPE');byMonth.get(key).push(v)}
 const months=projection.months.map((m,i)=>{
  const opening=debtBalance(m.opening_balance_sheet),closing=debtBalance(m.balance_sheet)
  let draws=0n,principal=0n,interest=0n,operatingInterest=0n,otherMovement=0n
  const uncertain=[],events=[]
  for(const v of byMonth.get(m.month_start)){
   const debit=amount(v,debt,'debit'),credit=amount(v,debt,'credit'),finDebit=amount(v,['finance_expense'],'debit'),finCredit=amount(v,['finance_expense'],'credit'),cash=money(v.cash_effect),op=money(v.cash_flow.operating),fin=money(v.cash_flow.financing)
   if(v.kind==='loan_draw'){
    check(debit===0n&&credit>0n&&cash===credit&&fin===credit&&op===0n,'DEBT_DRAW_RECONCILIATION_FAILED',v.id)
    draws+=credit;events.push({id:v.id,date:v.business_date,kind:'draw',principal:fmt(credit),interest:'0.00',cash_effect:v.cash_effect})
   }else if(v.kind==='loan_repayment'){
    check(credit===0n&&finCredit===0n&&cash===-debit-finDebit&&money(v.cash_flow.investing)===0n&&((op===-finDebit&&fin===-debit)||(op===0n&&fin===-debit-finDebit)),'DEBT_SERVICE_RECONCILIATION_FAILED',v.id)
    principal+=debit;interest+=finDebit;operatingInterest-=op
    events.push({id:v.id,date:v.business_date,kind:'repayment',principal:fmt(debit),interest:fmt(finDebit),cash_effect:v.cash_effect})
   }else if(v.kind==='debt_reclassification'){
    check(debit===credit&&cash===0n,'DEBT_RECLASSIFICATION_FAILED',v.id)
    events.push({id:v.id,date:v.business_date,kind:'reclassification',principal:'0.00',interest:'0.00',cash_effect:'0.00'})
   }else{
    otherMovement+=credit-debit
    // An untyped cash settlement can include interest previously accrued in
    // ordinary liabilities. Do not assert complete debt-service classification.
    if(debit!==0n||credit!==0n||finDebit!==0n||finCredit!==0n||v.kind==='manual'||(v.kind==='liability_payment'&&!knownOperatingPayments.has(v.id))){
     uncertain.push({id:v.id,date:v.business_date,reason:debit!==0n||credit!==0n?'untyped_debt_movement':finDebit!==0n||finCredit!==0n?'untyped_finance_expense':v.kind==='manual'?'manual_voucher':'unallocated_liability_payment'})
    }
   }
  }
  check(opening+draws-principal+otherMovement===closing,'DEBT_BALANCE_RECONCILIATION_FAILED',m.month_start)
  const op=money(liquidity.months[i].operating),service=principal+interest
  return {month_start:m.month_start,opening_debt:fmt(opening),closing_debt:fmt(closing),draws:fmt(draws),principal_paid:fmt(principal),interest_paid:fmt(interest),explicit_service:fmt(service),operating_interest_paid:fmt(operatingInterest),other_debt_movement:fmt(otherMovement),operating_cash:fmt(op),operating_cash_before_explicit_interest:fmt(op+operatingInterest),classification:uncertain.length?'incomplete':'explicit_events_only',uncertain,events}
 })
 const total=k=>months.reduce((n,r)=>n+money(r[k]),0n)
 check(money(months[0].opening_debt)+total('draws')-total('principal_paid')+total('other_debt_movement')===money(months.at(-1).closing_debt),'DEBT_HORIZON_RECONCILIATION_FAILED')
 return {months,summary:{opening_debt:months[0].opening_debt,closing_debt:months.at(-1).closing_debt,draws:fmt(total('draws')),principal_paid:fmt(total('principal_paid')),interest_paid:fmt(total('interest_paid')),explicit_service:fmt(total('explicit_service')),other_debt_movement:fmt(total('other_debt_movement')),months_with_uncertain_classification:months.filter(m=>m.uncertain.length).length}}
}
function coverage(n,d,uncertain,threshold){
 if(uncertain)return {value:null,status:'unknown',reason:'unclassified_potential_debt_service'}
 if(d===0n)return {value:null,status:'not_applicable',reason:'no_explicit_service_in_period'}
 return {value:ratioText(n,d),status:threshold===null?'observed':n*10000n>=d*BigInt(threshold)?'pass':'breach',reason:null}
}
function evaluate(projection,liq,recorded,p,a){
 const schedule=a?buildLoanSchedule(a.draw_month,a.loan):null
 const scheduleByMonth=new Map((schedule?.months??[]).map(r=>[r.month_start,r]))
 const reserve=money(p.reserve),principal=schedule?money(schedule.summary.gross_disbursement):0n,fee=schedule?money(schedule.summary.upfront_fee):0n
 let incremental=0n,outstanding=0n,minimum=null,totalPaid=0n,totalInterest=0n,totalNumerator=0n,totalService=0n,unknown=false
 const months=liq.months.map((m,i)=>{
  const b=recorded.months[i],s=scheduleByMonth.get(m.month_start),draw=a?.draw_month===m.month_start?principal:0n,drawFee=draw>0n?fee:0n
  const openingIncrement=incremental,prePaymentIncrement=openingIncrement+draw-drawFee
  const payment=s?money(s.payment):0n,amort=s?money(s.principal):0n,interest=s?money(s.interest):0n
  if(s)check(outstanding+draw===money(s.opening_principal),'SEASONAL_LOAN_OPENING_MISMATCH')
  incremental=prePaymentIncrement-payment;outstanding+=draw-amort
  check(outstanding>=0n&&(!s||outstanding===money(s.closing_principal)),'SEASONAL_LOAN_CLOSING_MISMATCH')
  totalPaid+=payment;totalInterest+=interest
  const close=money(m.closing_cash)+incremental,lowest=min(money(m.minimum_cash)+prePaymentIncrement,close)
  minimum=minimum===null?lowest:min(minimum,lowest)
  const numerator=money(b.operating_cash_before_explicit_interest),service=money(b.explicit_service)+payment
  totalNumerator+=numerator;totalService+=service;unknown ||= b.uncertain.length>0
  return {month_start:m.month_start,baseline_closing_cash:m.closing_cash,baseline_minimum_cash:m.minimum_cash,new_draw:fmt(draw),new_fee:fmt(drawFee),new_principal_paid:fmt(amort),new_interest_paid:fmt(interest),new_service:fmt(payment),new_debt_closing:fmt(outstanding),total_recorded_debt_closing:fmt(money(b.closing_debt)+outstanding),cash_closing:fmt(close),cash_minimum:fmt(lowest),reserve_gap:fmt(max(0n,reserve-lowest)),funding_gap:fmt(max(0n,-lowest)),operating_cash_before_explicit_interest:fmt(numerator),recorded_service:b.explicit_service,total_explicit_service:fmt(service),coverage:coverage(numerator,service,b.uncertain.length>0,p.minimum_coverage_bps)}
 })
 check(minimum!==null&&incremental===principal-fee-totalPaid&&outstanding===principal-totalPaid+totalInterest,'SEASONAL_CASH_RECONCILIATION_FAILED')
 const tail=(schedule?.months??[]).filter(m=>m.month_start>=projection.end_month_exclusive)
 const tailService=tail.reduce((n,m)=>n+money(m.payment),0n)
 check(tail.reduce((n,m)=>n+money(m.principal),0n)===outstanding,'SEASONAL_TAIL_RECONCILIATION_FAILED')
 const blockers=[]
 if(minimum<reserve)blockers.push('reserve_gap')
 if(p.maximum_new_principal!==null&&principal>money(p.maximum_new_principal))blockers.push('principal_limit')
 if(p.maximum_tail_service!==null&&tailService>money(p.maximum_tail_service))blockers.push('tail_service_limit')
 if(p.require_no_operational_issues&&projection.summary.operational_issues>0)blockers.push('operational_issues')
 if(p.minimum_coverage_bps!==null&&months.some(m=>m.coverage.status==='breach'))blockers.push('coverage_breach')
 if(p.minimum_coverage_bps!==null&&months.some(m=>m.coverage.status==='unknown'))blockers.push('coverage_unknown')
 return {schedule,effective_cost:schedule?loanEffectiveCost(schedule):null,summary:{new_principal:fmt(principal),new_fee:fmt(fee),new_interest_in_horizon:fmt(totalInterest),new_service_in_horizon:fmt(totalPaid),new_principal_remaining:fmt(outstanding),new_service_after_horizon:fmt(tailService),total_new_financing_cost:schedule?schedule.summary.total_financing_cost:'0.00',minimum_cash:fmt(minimum),closing_cash:months.at(-1).cash_closing,maximum_reserve_gap:fmt(max(0n,reserve-minimum)),maximum_funding_gap:fmt(max(0n,-minimum)),total_explicit_service:fmt(totalService),operating_cash_before_explicit_interest:fmt(totalNumerator),aggregate_coverage:coverage(totalNumerator,totalService,unknown,p.minimum_coverage_bps),coverage_breach_months:months.filter(m=>m.coverage.status==='breach').length,coverage_unknown_months:months.filter(m=>m.coverage.status==='unknown').length,feasible:blockers.length===0,blockers},months,tail}
}
export function evaluateSeasonalFinancing(replay,input){
 const p=validateSeasonalPolicy(input),r=replay?.revision,projection=replay?.projection
 check(r?.status==='saved_inputs'&&projection?.source==='prospective_simulation_only'&&projection.organization_id===r.organization_id&&projection.scenario_id===r.scenario_id&&projection.classification_version_id===r.classification_version_id&&projection.source_period_id===r.period_id,'SEASONAL_REVISION_REQUIRED')
 check(p.alternatives.every(a=>projection.months.some(m=>m.month_start===a.draw_month)),'SEASONAL_DRAW_OUTSIDE_HORIZON')
 const recorded=analyzeRecordedDebt(projection,replay.operating_source),liq=analyzeProjectionLiquidity(projection,p.reserve)
 const cases=[null,...p.alternatives].map((a,i)=>({key:i===0?'reference':'offer_'+i,alternative:a,...evaluate(projection,liq,recorded,p,a)}))
 const feasible=cases.filter(c=>c.summary.feasible)
 const dominates=(a,b)=>{
  const x=a.summary,y=b.summary,keys=['total_new_financing_cost','new_service_after_horizon','new_principal'],less=keys.every(k=>money(x[k])<=money(y[k]))
  return less&&money(x.minimum_cash)>=money(y.minimum_cash)&&(keys.some(k=>money(x[k])<money(y[k]))||money(x.minimum_cash)>money(y.minimum_cash))
 }
 const frontier=feasible.filter(c=>!feasible.some(d=>d.key!==c.key&&dominates(d,c))).map(c=>c.key)
 const report={schema_version:1,source:'pinned_seasonal_financing_comparison',organization_id:r.organization_id,scenario_id:r.scenario_id,revision_id:r.revision_id,input_sha256:r.input_sha256,currency_code:projection.currency_code,start_month:projection.start_month,end_month_exclusive:projection.end_month_exclusive,policy:p,recorded,cases,frontier,policies:{scope:'independent_incremental_fixed_rate_loan_alternatives_not_combined_or_executed',timing:'draw_net_of_fee_before_first_event_of_selected_month; payment_after_last_event_each_month',cash:'overlay_only_no_restatement_of_tax_income_or_book_debt',coverage:'operating_cash_plus_explicit_operating_interest_over_explicit_loan_principal_and_interest_including_incremental_service; not_contractual_DSCR_or_CFADS',uncertainty:'manual_or_unallocated_liability_payment_or_finance_expense_or_untyped_debt_movement_blocks_coverage; verified_new_operating_payments_excluded_from_uncertainty; no_explicit_service_is_not_applicable',constraints:'exact_unrounded_coverage_monthly_if_threshold_set; reserve_after_draw_and_at_month_end; unknown_coverage_not_pass',tail:'incremental_loan_only_no_assumed_post_horizon_enterprise_cash_or_baseline_debt_schedule',frontier:'feasible_only; minimize_new_principal_total_cost_and_tail_service_maximize_minimum_cash',official_ledger_writes:0}}
 return {...report,fingerprint:createHash('sha256').update(JSON.stringify(report),'utf8').digest('hex')}
}
export async function loadSeasonalFinancing(client,org,scenario,revision,policy){
 check([org,scenario,revision].every(v=>typeof v==='string'&&uuid.test(v)),'INVALID_SEASONAL_SCOPE')
 const replay=await replayScenarioRevision(client,org,scenario,revision)
 return replay?evaluateSeasonalFinancing(replay,policy):null
}

export function validateSeasonalGrid(input){
 check(own(input,['constraints','draw_months','principals','terms'])&&Array.isArray(input.draw_months)&&input.draw_months.length>=1&&input.draw_months.length<=12&&input.draw_months.every(m=>typeof m==='string'&&month.test(m))&&new Set(input.draw_months).size===input.draw_months.length&&Array.isArray(input.principals)&&input.principals.length>=1&&input.principals.length<=12&&input.draw_months.length*input.principals.length<=48,'INVALID_SEASONAL_GRID')
 check(own(input.constraints,['reserve','minimum_coverage_bps','maximum_new_principal','maximum_tail_service','require_no_operational_issues']),'INVALID_SEASONAL_GRID_CONSTRAINTS')
 const {alternatives,...constraints}=validateSeasonalPolicy({...input.constraints,alternatives:[]})
 check(own(input.terms,['monthly_rate_bps','months','grace_months','method','upfront_fee']),'INVALID_SEASONAL_GRID_TERMS')
 const principals=input.principals.map(decimal).sort((a,b)=>money(a)<money(b)?-1:money(a)>money(b)?1:0)
 check(new Set(principals).size===principals.length,'DUPLICATE_SEASONAL_GRID_PRINCIPAL')
 const loans=principals.map(principal=>validateLoan({principal,...input.terms}))
 const {principal,...terms}=loans[0]
 return {constraints,draw_months:[...input.draw_months].sort(),principals,terms}
}
export function parseSeasonalGridParams(q){
 const one=k=>{const a=q.getAll(k);check(a.length===1,'INVALID_SEASONAL_GRID_PARAMETER');return a[0]}
 const whole=k=>{const x=one(k);check(/^\d{1,6}$/.test(x),'INVALID_SEASONAL_GRID_PARAMETER');return Number(x)}
 const base=parseSeasonalParams(q)
 check(base.alternatives.length===0,'INVALID_SEASONAL_GRID_PARAMETER')
 const {alternatives,...constraints}=base
 return validateSeasonalGrid({constraints,draw_months:q.getAll('draw'),principals:one('principals').split(','),terms:{monthly_rate_bps:whole('grid_rate'),months:whole('grid_months'),grace_months:whole('grid_grace'),method:one('grid_method'),upfront_fee:one('grid_fee')}})
}
export function encodeSeasonalGridParams(input){
 const p=validateSeasonalGrid(input),q=encodeSeasonalParams({...p.constraints,alternatives:[]})
 for(const m of p.draw_months)q.append('draw',m)
 q.set('principals',p.principals.join(','))
 q.set('grid_rate',String(p.terms.monthly_rate_bps));q.set('grid_months',String(p.terms.months));q.set('grid_grace',String(p.terms.grace_months));q.set('grid_method',p.terms.method);q.set('grid_fee',p.terms.upfront_fee)
 return q
}
export function evaluateSeasonalGrid(replay,input){
 const grid=validateSeasonalGrid(input),r=replay?.revision,projection=replay?.projection
 check(r?.status==='saved_inputs'&&projection?.source==='prospective_simulation_only'&&projection.organization_id===r.organization_id&&projection.scenario_id===r.scenario_id&&projection.classification_version_id===r.classification_version_id&&projection.source_period_id===r.period_id,'SEASONAL_REVISION_REQUIRED')
 check(grid.draw_months.every(d=>projection.months.some(m=>m.month_start===d)),'SEASONAL_DRAW_OUTSIDE_HORIZON')
 const p={...grid.constraints,alternatives:[]},recorded=analyzeRecordedDebt(projection,replay.operating_source),liq=analyzeProjectionLiquidity(projection,p.reserve)
 const reference=evaluate(projection,liq,recorded,p,null).summary
 const rows=[]
 for(const draw_month of grid.draw_months)for(const principal of grid.principals){
  const alternative={draw_month,loan:{principal,...grid.terms}}
  const c=evaluate(projection,liq,recorded,p,alternative)
  rows.push({id:draw_month+':'+principal,alternative,summary:c.summary})
 }
 const feasible=rows.filter(r=>r.summary.feasible),cmp=(a,b)=>{
  for(const k of ['new_principal','total_new_financing_cost','new_service_after_horizon']){
   const d=money(a.summary[k])-money(b.summary[k]);if(d!==0n)return d<0n?-1:1
  }
  const d=money(b.summary.minimum_cash)-money(a.summary.minimum_cash)
  return d===0n?0:d<0n?-1:1
 }
 const ranked=[...feasible].sort(cmp),best=ranked[0]??null
 const report={schema_version:1,source:'bounded_seasonal_financing_grid',organization_id:r.organization_id,scenario_id:r.scenario_id,revision_id:r.revision_id,input_sha256:r.input_sha256,currency_code:projection.currency_code,start_month:projection.start_month,end_month_exclusive:projection.end_month_exclusive,grid,reference,rows,feasible_count:feasible.length,status:reference.feasible?'reference_feasible':feasible.length?'grid_feasible':'no_grid_feasible',smallest_tested_feasible_principal:best?.summary.new_principal??null,leading_ids:best?ranked.filter(x=>cmp(x,best)===0).map(x=>x.id):[],policies:{search:'exhaustive_explicit_cartesian_grid_maximum_48; not_continuous_optimization_or_global_minimum',ranking:'feasible_only; smaller_principal_then_total_cost_then_tail_service_then_higher_minimum_cash; exact_ties_preserved',reference:'separate_no_additional_credit_case; no_automatic_selection',timing:'same_month_open_draw_and_end_payment_as_seasonal_comparison',coverage:'explicit_service_proxy_not_contractual_DSCR; unknown_blocks_threshold',official_ledger_writes:0}}
 return {...report,fingerprint:createHash('sha256').update(JSON.stringify(report),'utf8').digest('hex')}
}
export async function loadSeasonalGrid(client,org,scenario,revision,grid){
 check([org,scenario,revision].every(v=>typeof v==='string'&&uuid.test(v)),'INVALID_SEASONAL_SCOPE')
 const replay=await replayScenarioRevision(client,org,scenario,revision)
 return replay?evaluateSeasonalGrid(replay,grid):null
}
