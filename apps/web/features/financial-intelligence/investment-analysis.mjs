import {moneyToMinor,minorToMoney} from './foundation.mjs'
import {ProjectionError} from './projection-ledger.mjs'
import {loadScenarioComparison,parseRevisionRefs} from './scenario-comparison.mjs'
const check=(ok,code,detail=null)=>{if(!ok)throw new ProjectionError(code,detail)}
const money=moneyToMinor,fmt=minorToMoney,abs=n=>n<0n?-n:n
const B=10000n
const signedMoney=/^-?\d{1,22}(?:\.\d{1,2})?$/
const unsignedMoney=/^\d{1,22}(?:\.\d{1,2})?$/
function rounded(n,d){check(d>0n,'INVALID_VALUATION_DENOMINATOR');return (n<0n?-1n:1n)*((abs(n)+d/2n)/d)}
function options(input){
 check(input&&typeof input==='object'&&!Array.isArray(input)&&Object.keys(input).length===3&&['initial_outlay','terminal_cash','monthly_discount_bps'].every(k=>Object.hasOwn(input,k)),'INVALID_INVESTMENT_OPTIONS')
 check(typeof input.initial_outlay==='string'&&unsignedMoney.test(input.initial_outlay)&&typeof input.terminal_cash==='string'&&signedMoney.test(input.terminal_cash),'INVALID_INVESTMENT_AMOUNT')
 check(Number.isSafeInteger(input.monthly_discount_bps)&&input.monthly_discount_bps>=0&&input.monthly_discount_bps<=20000,'INVALID_INVESTMENT_RATE')
 return {initial_outlay:fmt(money(input.initial_outlay)),terminal_cash:fmt(money(input.terminal_cash)),monthly_discount_bps:input.monthly_discount_bps}
}
export function parseInvestmentParams(q){
 const values={}
 for(const k of ['initial_outlay','terminal_cash','monthly_discount_bps']){
  const v=q.getAll(k);check(v.length===1,'INVALID_INVESTMENT_OPTIONS',k);values[k]=v[0]
 }
 check(/^\d{1,5}$/.test(values.monthly_discount_bps),'INVALID_INVESTMENT_RATE')
 return options({...values,monthly_discount_bps:Number(values.monthly_discount_bps)})
}
// Exact rational common-denominator present values: no floating point or
// per-period rounding before cumulative amounts and decision boundaries.
function pv(flows,bps){
 const d=B+BigInt(bps),n=flows.length-1
 check(d>0n&&n>=1&&n<=36,'INVALID_INVESTMENT_HORIZON')
 const denominator=d**BigInt(n)
 const terms=flows.map((f,i)=>f*B**BigInt(i)*d**BigInt(n-i))
 return {terms,denominator,total:terms.reduce((a,b)=>a+b,0n)}
}
function irr(flows){
 const nonzero=flows.filter(v=>v!==0n)
 if(!nonzero.some(v=>v<0n)||!nonzero.some(v=>v>0n))return {status:'undefined',reason:'requires_initial_outlay_and_positive_receipts',lower_bps:null,upper_bps:null,exact_bps:null}
 const firstPositive=nonzero.findIndex(v=>v>0n)
 // One negative-to-positive sign change permits a unique root for r>-1.
 // Leading zeros and multi-month construction costs are allowed. Dividing by
 // the last negative period's discount factor makes the positive and negative
 // sides monotone in opposite directions. Never guess among multiple roots.
 if(firstPositive===0||nonzero.slice(firstPositive).some(v=>v<0n))return {status:'undefined',reason:'nonconventional_cash_flows',lower_bps:null,upper_bps:null,exact_bps:null}
 let lo=-9900,hi=20000
 const f=r=>pv(flows,r).total
 const exact=v=>({status:'exact',reason:null,lower_bps:v,upper_bps:v,exact_bps:v})
 const low=f(lo),high=f(hi)
 if(low===0n)return exact(lo)
 if(high===0n)return exact(hi)
 if(low<0n||high>0n)return {status:'outside_supported_range',reason:'root_outside_monthly_rate_bounds',lower_bps:null,upper_bps:null,exact_bps:null}
 while(hi-lo>1){const mid=Math.floor((hi+lo)/2),v=f(mid);if(v===0n)return exact(mid);if(v>0n)lo=mid;else hi=mid}
 return {status:'bracketed',reason:null,lower_bps:lo,upper_bps:hi,exact_bps:null}
}
function recovery(values){
 // First break-even can be reversed by future losses; sustained recovery is
 // the first nonnegative cumulative value after the final negative balance.
 let total=0n,first=null,lastNegative=-1
 for(let i=0;i<values.length;i++){total+=values[i];if(total<0n)lastNegative=i;else if(first===null)first=i}
 return {first_period:first,sustained_period:lastNegative===values.length-1?null:lastNegative+1}
}
export function evaluateCashInvestment(monthly,input){
 const policy=options(input)
 check(Array.isArray(monthly)&&monthly.length>=1&&monthly.length<=36,'INVALID_INVESTMENT_HORIZON')
 let previous=null
 const rows=monthly.map(m=>{
  check(m&&typeof m.month_start==='string'&&/^(?!0000)\d{4}-(0[1-9]|1[0-2])-01$/.test(m.month_start),'INVALID_INVESTMENT_MONTH')
  if(previous!==null){const d=new Date(previous+'T00:00:00Z');d.setUTCMonth(d.getUTCMonth()+1);check(d.toISOString().slice(0,10)===m.month_start,'INVESTMENT_MONTH_DISCONTINUITY')}
  previous=m.month_start
  return {month_start:m.month_start,operating:money(m.operating),investing:money(m.investing),excluded_financing:money(m.excluded_financing)}
 })
 const initial=money(policy.initial_outlay),terminal=money(policy.terminal_cash)
 const flows=[-initial,...rows.map((m,i)=>m.operating+m.investing+(i===rows.length-1?terminal:0n))]
 const present=pv(flows,policy.monthly_discount_bps)
 let nominal=flows[0],discounted=present.terms[0]
 const detail=[{period:0,month_start:null,operating:'0.00',investing:'0.00',excluded_financing:'0.00',terminal_cash:'0.00',cash_flow:fmt(-initial),discounted_cash_flow:fmt(-initial),cumulative_cash_flow:fmt(nominal),cumulative_discounted_cash_flow:fmt(rounded(discounted,present.denominator))}]
 for(let i=0;i<rows.length;i++){
  const m=rows[i],t=i+1;nominal+=flows[t];discounted+=present.terms[t]
  detail.push({period:t,month_start:m.month_start,operating:fmt(m.operating),investing:fmt(m.investing),excluded_financing:fmt(m.excluded_financing),terminal_cash:fmt(i===rows.length-1?terminal:0n),cash_flow:fmt(flows[t]),discounted_cash_flow:fmt(rounded(present.terms[t],present.denominator)),cumulative_cash_flow:fmt(nominal),cumulative_discounted_cash_flow:fmt(rounded(discounted,present.denominator))})
 }
 check(discounted===present.total,'INVESTMENT_RECONCILIATION_FAILED')
 const inflows=present.terms.filter(v=>v>0n).reduce((a,b)=>a+b,0n),outflows=-present.terms.filter(v=>v<0n).reduce((a,b)=>a+b,0n)
 const ratio=outflows===0n?null:(()=>{const v=rounded(inflows*10000n,outflows);return String(v/10000n)+'.'+String(v%10000n).padStart(4,'0')})()
 return {schema_version:1,policy,summary:{net_present_value:fmt(rounded(present.total,present.denominator)),npv_sign:present.total===0n?'zero':present.total>0n?'positive':'negative',net_nominal_cash:fmt(nominal),present_inflows:fmt(rounded(inflows,present.denominator)),present_outflows:fmt(rounded(outflows,present.denominator)),benefit_cost_ratio:ratio,nominal_recovery:recovery(flows),discounted_recovery:recovery(present.terms),monthly_irr:irr(flows)},periods:detail,policies:{cash_basis:'incremental_operating_plus_investing_as_classified',financing:'reported_financing_excluded; operating_classified_interest_may_remain',initial_outlay:'explicit_extra_time_zero_cash_only_avoid_double_count',terminal_cash:'explicit_extra_final_month_cash_no_automatic_residual_or_working_capital_release',timing:'initial_time_zero_then_month_end',discount_rate:'effective_monthly_bps_not_annual',rounding:'exact_rational_then_half_away_from_zero_at_display',irr:'single_negative_to_positive_sign_change_ignoring_zeros; bracket_in_integer_monthly_bps',recovery:'first_and_sustained_period_boundary_no_interpolation',official_ledger_writes:0}}
}
export function evaluateScenarioInvestment(comparison,input){
 check(comparison?.source==='pinned_scenario_comparison'&&comparison.policies?.official_ledger_writes===0&&comparison.variants?.length===2,'INVESTMENT_TWO_REVISIONS_REQUIRED')
 const [reference,alternative]=comparison.variants
 check(reference.revision_id===comparison.reference_revision_id&&reference.revision_id!==alternative.revision_id&&reference.months.length===alternative.months.length,'INVESTMENT_SCOPE_MISMATCH')
 const monthly=alternative.months.map((m,i)=>{
  check(m.month_start===reference.months[i].month_start,'INVESTMENT_SCOPE_MISMATCH')
  const values={}
  for(const k of ['operating_cash_flow','investing_cash_flow','financing_cash_flow']){
   const v=m.metrics[k],b=reference.months[i].metrics[k]
   check(money(v.reference)===money(b.alternative)&&money(v.delta)===money(v.alternative)-money(v.reference),'INVESTMENT_RECONCILIATION_FAILED',k)
   values[k]=v.delta
  }
  return {month_start:m.month_start,operating:values.operating_cash_flow,investing:values.investing_cash_flow,excluded_financing:values.financing_cash_flow}
 })
 return {...evaluateCashInvestment(monthly,input),source:'pinned_incremental_investment_analysis',organization_id:comparison.organization_id,classification_version_id:comparison.classification_version_id,currency_code:comparison.currency_code,start_month:comparison.start_month,end_month_exclusive:comparison.end_month_exclusive,reference:{scenario_id:reference.scenario_id,revision_id:reference.revision_id,title:reference.title,input_sha256:reference.input_sha256},alternative:{scenario_id:alternative.scenario_id,revision_id:alternative.revision_id,title:alternative.title,input_sha256:alternative.input_sha256}}
}
export async function loadScenarioInvestment(client,org,refs,input){
 const parsed=parseRevisionRefs(refs.map(r=>r.scenario_id+':'+r.revision_id))
 check(parsed.length===2,'INVESTMENT_TWO_REVISIONS_REQUIRED')
 return evaluateScenarioInvestment(await loadScenarioComparison(client,org,parsed),input)
}
