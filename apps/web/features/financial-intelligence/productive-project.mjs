import {moneyToMinor,minorToMoney} from './foundation.mjs'
const B=10000n,money=moneyToMinor,fmt=minorToMoney
const abs=n=>n<0n?-n:n
const check=(ok,code)=>{if(!ok)throw Error(code)}
const round=(n,d)=>(n<0n?-1n:1n)*((abs(n)+d/2n)/d)
const own=(o,k)=>!!o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===k.length&&k.every(x=>Object.hasOwn(o,x))
const int=(n,min,max)=>Number.isSafeInteger(n)&&n>=min&&n<=max
const amount=(v,signed=false)=>{check(typeof v==='string'&&(signed?/^-?\d{1,22}(?:\.\d{1,2})?$/:/^\d{1,22}(?:\.\d{1,2})?$/).test(v),'INVALID_PROJECT_AMOUNT');return fmt(money(v))}
const fields=['revenue','cash_eligible_operating_cost','cash_taxes','replacement_capex','closing_working_capital']
export const projectFields=Object.freeze({revenue:'Ingresos devengados',cash_eligible_operating_cost:'Costos operativos devengados desembolsables',cash_taxes:'Impuestos pagados',replacement_capex:'Inversiones y reposiciones posteriores',closing_working_capital:'Capital de trabajo operativo al cierre'})
export const projectStressFields=Object.freeze({revenue_bps:'Ingresos',cost_bps:'Costos operativos',capex_bps:'Inversión inicial y reposiciones',salvage_bps:'Valor residual neto'})
const stressKeys=Object.keys(projectStressFields)
export function defaultProjectPolicy(currency='COP'){
 const years=Array.from({length:5},(_,i)=>({year:i+1,...Object.fromEntries(fields.map(k=>[k,'0.00']))}))
 return validateProjectPolicy({title:'Proyecto productivo',currency_code:currency,price_basis:'nominal',annual_discount_bps:1200,initial_capex:'0.00',initial_working_capital:'0.00',terminal_salvage_net:'0.00',working_capital_recovery_bps:10000,years,stress:{revenue_bps:0,cost_bps:0,capex_bps:0,salvage_bps:0},rates_bps:[0,800,1200,1600,2000]})
}
export function validateProjectPolicy(p){
 check(own(p,['title','currency_code','price_basis','annual_discount_bps','initial_capex','initial_working_capital','terminal_salvage_net','working_capital_recovery_bps','years','stress','rates_bps']),'INVALID_PROJECT_POLICY')
 check(typeof p.title==='string'&&p.title.trim().length>=3&&p.title.trim().length<=120&&typeof p.currency_code==='string'&&/^[A-Z]{3}$/.test(p.currency_code)&&['nominal','real'].includes(p.price_basis)&&int(p.annual_discount_bps,0,20000)&&int(p.working_capital_recovery_bps,0,10000),'INVALID_PROJECT_SCOPE')
 check(Array.isArray(p.years)&&p.years.length>=1&&p.years.length<=20,'INVALID_PROJECT_HORIZON')
 const years=p.years.map((r,i)=>{
  check(own(r,['year',...fields])&&r.year===i+1,'INVALID_PROJECT_YEAR')
  return {year:r.year,...Object.fromEntries(fields.map(k=>[k,amount(r[k])]))}
 })
 check(own(p.stress,stressKeys)&&stressKeys.every(k=>int(p.stress[k],-9000,20000)),'INVALID_PROJECT_STRESS')
 check(Array.isArray(p.rates_bps)&&p.rates_bps.length>=1&&p.rates_bps.length<=21&&p.rates_bps.every(v=>int(v,0,20000))&&new Set(p.rates_bps).size===p.rates_bps.length&&p.rates_bps.includes(p.annual_discount_bps),'INVALID_PROJECT_RATE_GRID')
 return {title:p.title.trim(),currency_code:p.currency_code,price_basis:p.price_basis,annual_discount_bps:p.annual_discount_bps,initial_capex:amount(p.initial_capex),initial_working_capital:amount(p.initial_working_capital),terminal_salvage_net:amount(p.terminal_salvage_net,true),working_capital_recovery_bps:p.working_capital_recovery_bps,years,stress:Object.fromEntries(stressKeys.map(k=>[k,p.stress[k]])),rates_bps:[...p.rates_bps].sort((a,b)=>a-b)}
}
function flowRows(p,stress){
 const adjusted=(v,bps)=>round(money(v)*BigInt(10000+bps),B)
 const initialCapex=adjusted(p.initial_capex,stress.capex_bps),initialWC=money(p.initial_working_capital)
 let priorWC=initialWC
 const rows=[{year:0,revenue:0n,cost:0n,taxes:0n,capex:initialCapex,opening_working_capital:0n,closing_working_capital:initialWC,working_capital_change:initialWC,working_capital_release:0n,working_capital_unrecovered:0n,terminal_salvage:0n,cash_flow:-initialCapex-initialWC}]
 for(const r of p.years){
  const last=r.year===p.years.length,revenue=adjusted(r.revenue,stress.revenue_bps),cost=adjusted(r.cash_eligible_operating_cost,stress.cost_bps),taxes=money(r.cash_taxes),capex=adjusted(r.replacement_capex,stress.capex_bps),wc=money(r.closing_working_capital),change=wc-priorWC
  const release=last?round(wc*BigInt(p.working_capital_recovery_bps),B):0n
  const salvage=last?adjusted(p.terminal_salvage_net,stress.salvage_bps):0n
  rows.push({year:r.year,revenue,cost,taxes,capex,opening_working_capital:priorWC,closing_working_capital:wc,working_capital_change:change,working_capital_release:release,working_capital_unrecovered:last?wc-release:0n,terminal_salvage:salvage,cash_flow:revenue-cost-taxes-capex-change+release+salvage})
  priorWC=wc
 }
 const netWC=rows.reduce((s,r)=>s+r.working_capital_change-r.working_capital_release,0n)
 check(netWC===rows.at(-1).working_capital_unrecovered,'PROJECT_WORKING_CAPITAL_RECONCILIATION_FAILED')
 return rows
}
function valuation(rows,rate){
 const d=B+BigInt(rate),h=rows.length-1
 check(d>0n,'INVALID_PROJECT_RATE')
 const denominator=d**BigInt(h),terms=rows.map((r,i)=>r.cash_flow*B**BigInt(i)*d**BigInt(h-i))
 return {denominator,terms,total:terms.reduce((a,b)=>a+b,0n),annuity:terms.slice(1).reduce((s,_,i)=>s+B**BigInt(i+1)*d**BigInt(h-i-1),0n)}
}
const sign=v=>v<0n?'negative':v>0n?'positive':'zero'
function recovery(values){
 let cumulative=0n,first=null,lastNegative=-1
 for(let i=0;i<values.length;i++){cumulative+=values[i];if(cumulative<0n)lastNegative=i;else if(first===null)first=i}
 return {first_period:first,sustained_period:lastNegative===values.length-1?null:lastNegative+1}
}
function irr(rows){
 const flows=rows.map(r=>r.cash_flow).filter(v=>v!==0n),positive=flows.findIndex(v=>v>0n)
 if(positive<=0||flows.slice(positive).some(v=>v<0n))return {status:'undefined',lower_bps:null,upper_bps:null,reason:'requires_single_negative_to_positive_sign_change'}
 let lo=-9900,hi=20000
 const value=r=>valuation(rows,r).total
 const exact=bps=>({status:'exact',lower_bps:bps,upper_bps:bps,reason:null})
 const l=value(lo),h=value(hi)
 if(l===0n)return exact(lo)
 if(h===0n)return exact(hi)
 if(l<0n||h>0n)return {status:'outside_supported_range',lower_bps:null,upper_bps:null,reason:'root_outside_annual_rate_bounds'}
 while(hi-lo>1){const mid=Math.floor((lo+hi)/2),v=value(mid);if(v===0n)return exact(mid);if(v>0n)lo=mid;else hi=mid}
 return {status:'bracketed',lower_bps:lo,upper_bps:hi,reason:null}
}
function report(rows,rate){
 const v=valuation(rows,rate),flows=rows.map(r=>r.cash_flow)
 let nominal=0n,discounted=0n,minimum=0n
 const periods=rows.map((r,i)=>{
  nominal+=r.cash_flow;discounted+=v.terms[i];if(nominal<minimum)minimum=nominal
  return {...Object.fromEntries(Object.entries(r).map(([k,x])=>[k,k==='year'?x:fmt(x)])),discounted_cash_flow:fmt(round(v.terms[i],v.denominator)),cumulative_cash_flow:fmt(nominal),cumulative_discounted_cash_flow:fmt(round(discounted,v.denominator))}
 })
 check(discounted===v.total&&v.annuity>0n,'PROJECT_VALUE_RECONCILIATION_FAILED')
 const sum=k=>fmt(rows.reduce((s,r)=>s+r[k],0n))
 const inflows=v.terms.filter(t=>t>0n).reduce((s,t)=>s+t,0n),outflows=-v.terms.filter(t=>t<0n).reduce((s,t)=>s+t,0n)
 const ratio=outflows===0n?null:(()=>{const q=round(inflows*10000n,outflows);return String(q/10000n)+'.'+String(q%10000n).padStart(4,'0')})()
 const initialCapexNumerator=v.total+rows[0].capex*v.denominator
 return {summary:{net_present_value:fmt(round(v.total,v.denominator)),npv_sign:sign(v.total),annual_equivalent_value:fmt(round(v.total,v.annuity)),net_nominal_cash:fmt(nominal),maximum_cumulative_cash_deficit:fmt(-minimum),total_capex:sum('capex'),total_revenue:sum('revenue'),total_operating_cost:sum('cost'),total_cash_taxes:sum('taxes'),unrecovered_working_capital:sum('working_capital_unrecovered'),present_inflows:fmt(round(inflows,v.denominator)),present_outflows:fmt(round(outflows,v.denominator)),net_flow_value_ratio:ratio,annual_irr:irr(rows),nominal_recovery:recovery(flows),discounted_recovery:recovery(v.terms),maximum_value_neutral_initial_capex:initialCapexNumerator<0n?null:fmt(initialCapexNumerator/v.denominator)},periods}
}
export function evaluateProductiveProject(input){
 const p=validateProjectPolicy(input),zero=Object.fromEntries(stressKeys.map(k=>[k,0])),baseRows=flowRows(p,zero),stressRows=flowRows(p,p.stress),base=report(baseRows,p.annual_discount_bps),stressed=report(stressRows,p.annual_discount_bps)
 const grid=p.rates_bps.map(rate=>{
  const a=valuation(baseRows,rate),b=valuation(stressRows,rate)
  return {annual_discount_bps:rate,base_npv:fmt(round(a.total,a.denominator)),stressed_npv:fmt(round(b.total,b.denominator)),delta:fmt(round(b.total-a.total,a.denominator)),base_sign:sign(a.total),stressed_sign:sign(b.total)}
 })
 // Search the smallest nonnegative revenue multiplier (integer bps) giving
 // exact nonnegative NPV, holding all other base inputs fixed. No implied
 // tax or working-capital recalculation is performed.
 const at=bps=>valuation(flowRows(p,{...zero,revenue_bps:bps-10000}),p.annual_discount_bps).total
 let threshold=null,thresholdStatus='outside_tested_range'
 if(at(0)>=0n){threshold=0;thresholdStatus='found'}
 else if(at(30000)>=0n){
  let lo=0,hi=30000
  while(hi-lo>1){const mid=Math.floor((hi+lo)/2);if(at(mid)>=0n)hi=mid;else lo=mid}
  threshold=hi;thresholdStatus='found'
 }
 const av=valuation(baseRows,p.annual_discount_bps),bv=valuation(stressRows,p.annual_discount_bps)
 return {schema_version:1,source:'explicit_long_horizon_productive_project',policy:p,base,stressed,stress_delta_npv:fmt(round(bv.total-av.total,av.denominator)),rate_sensitivity:grid,revenue_break_even:{status:thresholdStatus,minimum_revenue_multiplier_bps:threshold,maximum_tested_multiplier_bps:30000},policies:{timing:'time_zero_initial_capex_and_working_capital; subsequent_annual_end_cash_flows',cash:'accrual_revenue_minus_cash_eligible_accrual_costs_minus_paid_tax_minus_operating_working_capital_change_minus_capex_plus_explicit_terminal_cash',working_capital:'explicit_nonnegative_net_operating_working_capital; final_recovery_fraction; unrecovered_amount_is_not_extra_cash_payment',tax:'manual_cash_taxes_and_net_salvage; no_tax_law_depreciation_or_automatic_shield',financing:'excluded; no_debt_schedule_or_enterprise_liquidity_guarantee',stress:'each_annual_amount_scaled_individually_to_cents; taxes_and_working_capital_unchanged',equivalent_value:'flat_rate_equivalent_annual_cash_not_proof_of_project_repeatability',break_even:'integer_bps_multiplier_of_all_base_annual_revenues_only; no_recalculation_of_other_inputs',irr:'conventional_cash_flows_only; bracket_integer_effective_annual_bps',official_ledger_writes:0}}
}

export function compareProductiveProjects(inputs,limitsInput){
 check(Array.isArray(inputs)&&inputs.length>=2&&inputs.length<=6&&own(limitsInput,['maximum_initial_funding','maximum_annual_deficit','require_stressed_nonnegative']),'INVALID_PROJECT_COMPARISON')
 check(typeof limitsInput.require_stressed_nonnegative==='boolean','INVALID_PROJECT_COMPARISON')
 const limits={maximum_initial_funding:limitsInput.maximum_initial_funding===null?null:amount(limitsInput.maximum_initial_funding),maximum_annual_deficit:limitsInput.maximum_annual_deficit===null?null:amount(limitsInput.maximum_annual_deficit),require_stressed_nonnegative:limitsInput.require_stressed_nonnegative}
 const projects=inputs.map(validateProjectPolicy),first=projects[0],rate=first.annual_discount_bps,horizon=first.years.length
 check(projects.every(p=>p.currency_code===first.currency_code&&p.price_basis===first.price_basis&&p.annual_discount_bps===rate&&p.years.length===horizon),'PROJECT_COMPARISON_SCOPE_MISMATCH')
 const zero=Object.fromEntries(stressKeys.map(k=>[k,0])),denominator=(B+BigInt(rate))**BigInt(horizon)
 const entries=projects.map((p,i)=>{
  const baseRows=flowRows(p,zero),stressRows=flowRows(p,p.stress),base=valuation(baseRows,rate),stressed=valuation(stressRows,rate)
  const funding=-(baseRows[0].cash_flow),stressFunding=-(stressRows[0].cash_flow)
  const deficit=rows=>{let sum=0n,min=0n;for(const r of rows){sum+=r.cash_flow;if(sum<min)min=sum}return -min}
  const baseDeficit=deficit(baseRows),stressDeficit=deficit(stressRows),maximumFunding=funding>stressFunding?funding:stressFunding,maximumDeficit=baseDeficit>stressDeficit?baseDeficit:stressDeficit
  const blockers=[]
  if(limits.maximum_initial_funding!==null&&maximumFunding>money(limits.maximum_initial_funding))blockers.push('initial_funding_limit')
  if(limits.maximum_annual_deficit!==null&&maximumDeficit>money(limits.maximum_annual_deficit))blockers.push('annual_deficit_limit')
  if(limits.require_stressed_nonnegative&&stressed.total<0n)blockers.push('negative_stressed_npv')
  return {id:'project_'+(i+1),title:p.title,base:base.total,stressed:stressed.total,funding,stressFunding,baseDeficit,stressDeficit,maximumFunding,maximumDeficit,blockers,feasible:blockers.length===0}
 })
 const reference={id:'no_investment',title:'Sin inversión adicional',base:0n,stressed:0n,funding:0n,stressFunding:0n,baseDeficit:0n,stressDeficit:0n,maximumFunding:0n,maximumDeficit:0n,blockers:[],feasible:true}
 const all=[reference,...entries]
 const dominates=(a,b)=>a.base>=b.base&&a.stressed>=b.stressed&&a.maximumFunding<=b.maximumFunding&&a.maximumDeficit<=b.maximumDeficit&&(a.base>b.base||a.stressed>b.stressed||a.maximumFunding<b.maximumFunding||a.maximumDeficit<b.maximumDeficit)
 const feasible=all.filter(a=>a.feasible)
 const best=key=>{const v=feasible.reduce((m,a)=>a[key]>m?a[key]:m,feasible[0][key]);return feasible.filter(a=>a[key]===v).map(a=>a.id)}
 const rows=all.map(a=>({id:a.id,title:a.title,base_npv:fmt(round(a.base,denominator)),base_npv_sign:sign(a.base),stressed_npv:fmt(round(a.stressed,denominator)),stressed_npv_sign:sign(a.stressed),base_initial_funding:fmt(a.funding),stressed_initial_funding:fmt(a.stressFunding),base_annual_deficit:fmt(a.baseDeficit),stressed_annual_deficit:fmt(a.stressDeficit),maximum_initial_funding:fmt(a.maximumFunding),maximum_annual_deficit:fmt(a.maximumDeficit),feasible:a.feasible,blockers:a.blockers,base_rank:1+all.filter(b=>b.base>a.base).length,stressed_rank:1+all.filter(b=>b.stressed>a.stressed).length,dominated_by:a.feasible?feasible.filter(b=>b.id!==a.id&&dominates(b,a)).map(b=>b.id):null}))
 return {schema_version:1,source:'explicit_mutually_exclusive_productive_project_comparison',currency_code:first.currency_code,price_basis:first.price_basis,annual_discount_bps:rate,horizon_years:horizon,limits,projects,rows,best_base_ids:best('base'),best_stressed_ids:best('stressed'),efficient_ids:rows.filter(r=>r.feasible&&r.dominated_by.length===0).map(r=>r.id),policies:{scope:'same_currency_price_basis_flat_discount_rate_and_common_horizon_required',reference:'explicit_no_incremental_investment_zero_flow_not_enterprise_cash',ranking:'exact_rational_npv_ties_preserved; no_automatic_selection_or_additive_portfolio',constraints:'maximum_of_base_and_project_specific_stress_initial_funding_and_annual_deficit',stress:'each_project_retains_its_own_declared_perturbations_not_common_probability_or_shock',dominance:'base_and_stressed_NPV_maximized; maximum_initial_funding_and_annual_deficit_minimized; only_feasible_alternatives',official_ledger_writes:0}}
}
