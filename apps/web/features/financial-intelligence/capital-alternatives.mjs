import {createHash} from 'node:crypto'
import {moneyToMinor,minorToMoney} from './foundation.mjs'
import {ProjectionError} from './projection-ledger.mjs'
import {evaluateScenarioInvestment} from './investment-analysis.mjs'
import {loadScenarioComparison,parseRevisionRefs} from './scenario-comparison.mjs'
const check=(ok,code,detail=null)=>{if(!ok)throw new ProjectionError(code,detail)}
const money=moneyToMinor,fmt=minorToMoney,B=10000n
const abs=n=>n<0n?-n:n
const round=(n,d)=>(n<0n?-1n:1n)*((abs(n)+d/2n)/d)
const minimum=(...v)=>v.reduce((a,b)=>a<b?a:b)
const maximum=(...v)=>v.reduce((a,b)=>a>b?a:b)
const sign=n=>n<0n?'negative':n>0n?'positive':'zero'
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const unsigned=/^\d{1,22}(?:\.\d{1,2})?$/
const signed=/^-?\d{1,22}(?:\.\d{1,2})?$/
const own=(o,k)=>!!o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===k.length&&k.every(x=>Object.hasOwn(o,x))
const validRate=v=>Number.isSafeInteger(v)&&v>=0&&v<=20000
function amount(v,allowNegative=false){
 check(typeof v==='string'&&(allowNegative?signed:unsigned).test(v),'INVALID_CAPITAL_AMOUNT')
 return fmt(money(v))
}
export function validateCapitalPolicy(input){
 check(own(input,['monthly_discount_bps','rates_bps','maximum_extra_outlay','maximum_funding_gap','require_no_operational_issues','alternatives'])&&validRate(input.monthly_discount_bps)&&Array.isArray(input.rates_bps)&&input.rates_bps.length>=1&&input.rates_bps.length<=21&&input.rates_bps.every(validRate)&&new Set(input.rates_bps).size===input.rates_bps.length&&input.rates_bps.includes(input.monthly_discount_bps)&&typeof input.require_no_operational_issues==='boolean'&&Array.isArray(input.alternatives)&&input.alternatives.length>=1&&input.alternatives.length<=4,'INVALID_CAPITAL_POLICY')
 const seen=new Set(),alternatives=input.alternatives.map(a=>{
  check(own(a,['revision_id','initial_outlay','terminal_cash'])&&typeof a.revision_id==='string'&&uuid.test(a.revision_id)&&!seen.has(a.revision_id),'INVALID_CAPITAL_ALTERNATIVE')
  seen.add(a.revision_id)
  return {revision_id:a.revision_id,initial_outlay:amount(a.initial_outlay),terminal_cash:amount(a.terminal_cash,true)}
 })
 return {monthly_discount_bps:input.monthly_discount_bps,rates_bps:[...input.rates_bps].sort((a,b)=>a-b),maximum_extra_outlay:input.maximum_extra_outlay===null?null:amount(input.maximum_extra_outlay),maximum_funding_gap:input.maximum_funding_gap===null?null:amount(input.maximum_funding_gap),require_no_operational_issues:input.require_no_operational_issues,alternatives}
}
export function parseCapitalParams(q){
 const one=k=>{const a=q.getAll(k);check(a.length===1,'INVALID_CAPITAL_PARAMETER',k);return a[0]}
 const rate=v=>{check(/^\d{1,5}$/.test(v),'INVALID_CAPITAL_RATE');return Number(v)}
 const ids=q.getAll('alternative'),initial=q.getAll('initial_outlay'),terminal=q.getAll('terminal_cash'),required=one('require_clear')
 check(ids.length===initial.length&&ids.length===terminal.length&&['0','1'].includes(required),'INVALID_CAPITAL_PARAMETER')
 const max=one('max_outlay'),gap=one('max_gap')
 const rates=one('rates').split(',')
 return validateCapitalPolicy({monthly_discount_bps:rate(one('rate')),rates_bps:rates.map(rate),maximum_extra_outlay:max||null,maximum_funding_gap:gap||null,require_no_operational_issues:required==='1',alternatives:ids.map((revision_id,i)=>({revision_id,initial_outlay:initial[i],terminal_cash:terminal[i]}))})
}
export function encodeCapitalParams(input){
 const p=validateCapitalPolicy(input),q=new URLSearchParams({rate:String(p.monthly_discount_bps),rates:p.rates_bps.join(','),max_outlay:p.maximum_extra_outlay??'',max_gap:p.maximum_funding_gap??'',require_clear:p.require_no_operational_issues?'1':'0'})
 for(const a of p.alternatives){q.append('alternative',a.revision_id);q.append('initial_outlay',a.initial_outlay);q.append('terminal_cash',a.terminal_cash)}
 return q
}
function valuation(flows,bps){
 const n=flows.length-1,d=B+BigInt(bps),denominator=d**BigInt(n)
 const numerator=flows.reduce((sum,f,i)=>sum+f*B**BigInt(i)*d**BigInt(n-i),0n)
 return {numerator,denominator,net_present_value:fmt(round(numerator,denominator)),npv_sign:sign(numerator)}
}
// Additional time-zero cash and a final-month-end cash receipt/payment are
// overlays only. The underlying scenario already contains its own financing.
function liquidity(variant,initial,terminal){
 let opening=null,worst=null,previous=null
 const months=variant.months.map((m,i)=>{
  const v=k=>money(m.metrics[k].alternative)
  const close=v('closing_cash'),min=v('minimum_cash'),monthOpening=close-v('operating_cash_flow')-v('investing_cash_flow')-v('financing_cash_flow')
  check((previous===null||previous===monthOpening)&&min<=close&&min<=monthOpening,'CAPITAL_LIQUIDITY_RECONCILIATION_FAILED',m.month_start)
  previous=close
  if(i===0)opening=monthOpening-initial
  const extra=i===variant.months.length-1?terminal:0n,adjustedClose=close-initial+extra,adjustedMin=minimum(min-initial,adjustedClose,monthOpening-initial)
  worst=worst===null?adjustedMin:minimum(worst,adjustedMin)
  return {month_start:m.month_start,baseline_opening_cash:fmt(monthOpening),baseline_closing_cash:fmt(close),baseline_minimum_cash:fmt(min),adjusted_opening_cash:fmt(monthOpening-initial),adjusted_closing_cash:fmt(adjustedClose),adjusted_minimum_cash:fmt(adjustedMin),funding_gap:fmt(maximum(0n,-adjustedMin)),additional_terminal_cash:fmt(extra)}
 })
 check(months.length>0,'INVALID_CAPITAL_HORIZON')
 return {opening_cash_after_outlay:fmt(opening),minimum_cash:fmt(worst),closing_cash:months.at(-1).adjusted_closing_cash,maximum_funding_gap:fmt(maximum(0n,-worst)),months}
}
function constraints(v,policy){
 const failures=[]
 if(policy.maximum_extra_outlay!==null&&money(v.initial_outlay)>money(policy.maximum_extra_outlay))failures.push('extra_outlay_limit')
 if(policy.maximum_funding_gap!==null&&money(v.liquidity.maximum_funding_gap)>money(policy.maximum_funding_gap))failures.push('funding_gap_limit')
 if(policy.require_no_operational_issues&&v.operational_issues>0)failures.push('operational_issues')
 return failures
}
export function evaluateCapitalAlternatives(comparison,input){
 const policy=validateCapitalPolicy(input)
 check(comparison?.source==='pinned_scenario_comparison'&&comparison.policies?.official_ledger_writes===0&&Array.isArray(comparison.variants)&&comparison.variants.length>=2&&comparison.variants.length<=5,'INVALID_CAPITAL_COMPARISON')
 const [base,...alternatives]=comparison.variants
 check(comparison.reference_revision_id===base.revision_id&&base.months.length>=1&&base.months.length<=36&&policy.alternatives.length===alternatives.length&&alternatives.every(v=>policy.alternatives.some(a=>a.revision_id===v.revision_id)),'CAPITAL_SCOPE_MISMATCH')
 const entries=[{revision_id:base.revision_id,scenario_id:base.scenario_id,title:base.title,input_sha256:base.input_sha256,is_reference:true,initial_outlay:'0.00',terminal_cash:'0.00',operational_issues:base.operational_issues,valuation:null,flows:Array(base.months.length+1).fill(0n),liquidity:liquidity(base,0n,0n)}]
 for(const v of alternatives){
  const p=policy.alternatives.find(a=>a.revision_id===v.revision_id)
  const result=evaluateScenarioInvestment({...comparison,variants:[base,v]},{initial_outlay:p.initial_outlay,terminal_cash:p.terminal_cash,monthly_discount_bps:policy.monthly_discount_bps})
  const flows=result.periods.map(m=>money(m.cash_flow))
  const exact=valuation(flows,policy.monthly_discount_bps)
  check(result.summary.net_present_value===exact.net_present_value&&result.summary.npv_sign===exact.npv_sign,'CAPITAL_NPV_RECONCILIATION_FAILED')
  entries.push({revision_id:v.revision_id,scenario_id:v.scenario_id,title:v.title,input_sha256:v.input_sha256,is_reference:false,initial_outlay:p.initial_outlay,terminal_cash:p.terminal_cash,operational_issues:v.operational_issues,valuation:result,flows,liquidity:liquidity(v,money(p.initial_outlay),money(p.terminal_cash))})
 }
 const evaluated=entries.map(e=>{
  check(Number.isSafeInteger(e.operational_issues)&&e.operational_issues>=0,'INVALID_CAPITAL_OPERATIONAL_ISSUES')
  const reasons=constraints(e,policy),exact=valuation(e.flows,policy.monthly_discount_bps)
  const breakEvenNumerator=exact.numerator+money(e.initial_outlay)*exact.denominator
  // Maximum extra time-zero outlay in whole cents at nonnegative NPV.
  // Negative support means even zero extra outlay cannot reach break-even.
  const outlayCap=breakEvenNumerator<0n?null:fmt(breakEvenNumerator/exact.denominator)
  return {...e,feasible:reasons.length===0,blockers:reasons,exact,maximum_value_neutral_extra_outlay:e.is_reference?null:outlayCap}
 })
 function ranking(rate){
  const rows=evaluated.map(e=>({entry:e,value:valuation(e.flows,rate)}))
  rows.sort((a,b)=>a.value.numerator===b.value.numerator?0:a.value.numerator>b.value.numerator?-1:1)
  const feasible=rows.filter(r=>r.entry.feasible),best=feasible[0]?.value.numerator
  return {monthly_discount_bps:rate,best_feasible_revision_ids:feasible.filter(r=>r.value.numerator===best).map(r=>r.entry.revision_id),rows:rows.map((r,i)=>({revision_id:r.entry.revision_id,rank:1+rows.filter(v=>v.value.numerator>r.value.numerator).length,net_present_value:r.value.net_present_value,npv_sign:r.value.npv_sign,feasible:r.entry.feasible,delta_to_best_feasible:best===undefined?null:fmt(round(r.value.numerator-best,r.value.denominator))}))}
 }
 const grid=policy.rates_bps.map(ranking),selected=grid.find(r=>r.monthly_discount_bps===policy.monthly_discount_bps)
 const feasibleBest=selected.best_feasible_revision_ids
 const switches=grid.slice(1).flatMap((r,i)=>{
  const prev=grid[i]
  return [...r.best_feasible_revision_ids].sort().join(',')===[...prev.best_feasible_revision_ids].sort().join(',')?[]:[{lower_tested_bps:prev.monthly_discount_bps,upper_tested_bps:r.monthly_discount_bps,lower_leaders:prev.best_feasible_revision_ids,upper_leaders:r.best_feasible_revision_ids}]
 })
 const assumption_sha256=createHash('sha256').update(JSON.stringify({version:1,scope:comparison.organization_id,refs:entries.map(e=>({revision_id:e.revision_id,input_sha256:e.input_sha256})),policy}),'utf8').digest('hex')
 return {schema_version:1,source:'mutually_exclusive_agricultural_capital_alternatives',organization_id:comparison.organization_id,classification_version_id:comparison.classification_version_id,currency_code:comparison.currency_code,start_month:comparison.start_month,end_month_exclusive:comparison.end_month_exclusive,reference_revision_id:base.revision_id,assumption_sha256,policy,status:feasibleBest.length?'feasible_alternatives':'no_feasible_alternative',selected,grid,switches,alternatives:evaluated.map(({flows,exact,...e})=>({...e,net_present_value:exact.net_present_value,npv_sign:exact.npv_sign})),policies:{decision:'mutually_exclusive_alternatives_against_common_reference_including_no_change; not_additive_portfolio',ranking:'exact_rational_npv_before_rounding; ties_preserved; feasibility_separate_from_value',constraints:'maximum_extra_time_zero_outlay_and_overlay_funding_gap_not_total_capex_or_new_financing_commitment',cash:'initial_extra_outlay_before_first_month; terminal_extra_cash_after_last_month_operations; no_automatic_financing_or_accounting',rates:'effective_monthly_integer_bps; switches_between_tested_points_not_exact_crossovers',source:'pinned_revisions_same_opening_and_horizon; financing_flows_excluded_from_valuation_but_retained_in_liquidity',official_ledger_writes:0}}
}
export async function loadCapitalAlternatives(client,org,refs,input){
 check(typeof org==='string'&&uuid.test(org),'INVALID_CAPITAL_SCOPE')
 const parsed=parseRevisionRefs(refs.map(r=>r.scenario_id+':'+r.revision_id))
 return evaluateCapitalAlternatives(await loadScenarioComparison(client,org,parsed),input)
}
