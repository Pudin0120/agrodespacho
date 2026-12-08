import {moneyToMinor,minorToMoney} from './foundation.mjs'
import {ProjectionError} from './projection-ledger.mjs'
import {analyzeProjectedIndicators} from './indicators.mjs'
import {replayScenarioRevision} from './scenario-replay.mjs'
const money=moneyToMinor,fmt=minorToMoney,abs=n=>n<0n?-n:n
const check=(ok,code,detail=null)=>{if(!ok)throw new ProjectionError(code,detail)}
const ceil=(n,d)=>(n+d-1n)/d
const percent=(n,d)=>d>0n?fmt((n<0n?-1n:1n)*((abs(n)*10000n+d/2n)/d)):null
export function parseBreakEvenTarget(value){
 check(typeof value==='string'&&/^\d{1,22}(?:\.\d{1,2})?$/.test(value),'INVALID_BREAK_EVEN_TARGET')
 return fmt(money(value))
}
function calculate(revenue,cost,expenses,target){
 const contribution=revenue-cost,profit=contribution-expenses
 const result={operating_revenue:fmt(revenue),direct_costs:fmt(cost),direct_contribution:fmt(contribution),operating_expenses:fmt(expenses),operating_profit:fmt(profit),target_operating_profit:fmt(target),contribution_margin_percent:null,break_even_revenue:null,target_revenue:null,safety_margin:null,safety_margin_percent:null,profit_gap:fmt(profit-target),status:'unavailable',reason:null}
 if(revenue<0n||cost<0n||expenses<0n)return {...result,reason:'negative_input_not_cost_volume_model'}
 if(revenue===0n)return {...result,reason:'no_positive_sales_mix'}
 result.contribution_margin_percent=percent(contribution,revenue)
 if(contribution<=0n)return {...result,reason:'nonpositive_contribution_margin'}
 const threshold=ceil(expenses*revenue,contribution),targetThreshold=ceil((expenses+target)*revenue,contribution)
 // Safety margin is the difference from the rounded-up required sales.
 const margin=revenue-threshold
 return {...result,break_even_revenue:fmt(threshold),target_revenue:fmt(targetThreshold),safety_margin:fmt(margin),safety_margin_percent:percent(margin,revenue),status:profit>=target?'target_met':'below_target',reason:null}
}
export function analyzeBreakEven(projection,monthlyTarget='0.00'){
 const target=money(parseBreakEvenTarget(monthlyTarget))
 const indicators=analyzeProjectedIndicators(projection)
 const aggregate={revenue:0n,cost:0n,expenses:0n,profit:0n},months=[]
 for(let i=0;i<projection.months.length;i++){
  const m=projection.months[i],p=m.income_statement
  const revenue=money(p.operating_revenue),cost=money(p.total_costs),expenses=money(p.operating_expenses),profit=money(p.operating_profit)
  check(profit===revenue-cost-expenses&&m.month_start===indicators.periods[i].month_start,'BREAK_EVEN_RECONCILIATION_FAILED',m.month_start)
  aggregate.revenue+=revenue;aggregate.cost+=cost;aggregate.expenses+=expenses;aggregate.profit+=profit
  months.push({month_start:m.month_start,...calculate(revenue,cost,expenses,target)})
 }
 const horizon=calculate(aggregate.revenue,aggregate.cost,aggregate.expenses,target*BigInt(months.length))
 // A pooled mix is not interpretable if a constituent period has negative
 // net inputs: offsetting credit notes cannot establish cost behavior.
 const signedPeriod=months.some(m=>m.reason==='negative_input_not_cost_volume_model')
 const summary=signedPeriod?{...horizon,break_even_revenue:null,target_revenue:null,safety_margin:null,safety_margin_percent:null,contribution_margin_percent:null,status:'unavailable',reason:'negative_input_not_cost_volume_model'}:horizon
 check(money(summary.operating_profit)===aggregate.profit,'BREAK_EVEN_RECONCILIATION_FAILED')
 return {schema_version:1,source:'conditional_cost_volume_profit_analysis',organization_id:projection.organization_id,scenario_id:projection.scenario_id,classification_version_id:projection.classification_version_id,currency_code:projection.currency_code,start_month:projection.start_month,end_month_exclusive:projection.end_month_exclusive,monthly_target:fmt(target),summary,months,policies:{cost_behavior:'assume_all_direct_costs_proportional_and_all_operating_expenses_fixed; not_estimated_from_history',sales_mix:'constant_within_each_calculated_period; horizon_uses_pooled_mix',target:'monthly_operating_profit_target_times_horizon_months',threshold:'round_required_revenue_up_to_cent',safety_margin:'actual_minus_rounded_up_break_even_revenue',scope:'operating_profit_only_excludes_financing_income_tax_and_cash_timing',unavailable:'no_positive_sales_or_contribution_or_negative_inputs',official_ledger_writes:0}}
}
export async function loadBreakEven(client,org,scenario,revision,target){
 const replay=await replayScenarioRevision(client,org,scenario,revision)
 if(!replay)return null
 return {revision_id:replay.revision.revision_id,input_sha256:replay.revision.input_sha256,...analyzeBreakEven(replay.projection,target)}
}
