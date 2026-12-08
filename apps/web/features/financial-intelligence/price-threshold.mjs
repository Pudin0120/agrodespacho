import {moneyToMinor,minorToMoney} from './foundation.mjs'
import {ProjectionError} from './projection-ledger.mjs'
import {compileOperatingPlan} from './operating-plan.mjs'
import {verifyOperatingPlanLink} from './operating-source.mjs'
import {applyOperatingStress,zeroStress,isStressDomainError} from './operating-sensitivity.mjs'
import {analyzeProjectionLiquidity} from './liquidity-analysis.mjs'
import {loadApprovedStatements} from './historical-statements.mjs'
import {replayScenarioRevision} from './scenario-replay.mjs'
import {parseBreakEvenTarget} from './break-even.mjs'
const check=(ok,code,detail=null)=>{if(!ok)throw new ProjectionError(code,detail)}
const money=moneyToMinor,fmt=minorToMoney,maximum=10n**24n-1n
const round=(n,d)=>(n+d/2n)/d
const qty=v=>{const [w,f='']=v.split('.');return BigInt(w)*1000n+BigInt(f.padEnd(3,'0'))}
const total=(p,k)=>p.months.reduce((n,m)=>n+money(m.income_statement[k]),0n)
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
export function parsePriceThresholdParams(q){
 const target=q.getAll('target_profit')
 check(target.length===1,'INVALID_PRICE_THRESHOLD_INPUT')
 return {target_profit:parseBreakEvenTarget(target[0])}
}
function summary(compiled){
 const p=compiled.projection,l=analyzeProjectionLiquidity(p)
 return {operating_revenue:fmt(total(p,'operating_revenue')),operating_profit:fmt(total(p,'operating_profit')),net_profit:p.summary.total_net_profit,closing_cash:p.summary.cash_flow.closing_cash,minimum_cash:p.summary.cash_flow.minimum_cash,funding_gap:p.summary.cash_flow.maximum_funding_gap,closing_receivables:p.summary.closing_balance_sheet.buckets.trade_receivables,negative_close_days:l.summary.negative_close.days,status:p.status,operational_issues:p.summary.operational_issues}
}
// Price-only inverse stress. Derive each sale with the exact v1 rounding
// rules. At fixed quantities, unit cost and expenses, net revenue is monotone
// in the uniform price multiplier. Cash is NOT used as the search predicate.
export function findPriceThreshold(statement,replay,targetInput){
 const target=money(parseBreakEvenTarget(targetInput)),r=replay?.revision
 check(r?.status==='saved_inputs'&&r.operating_source&&r.organization_id===statement.organization_id&&r.classification_version_id===statement.classification.id,'PRICE_THRESHOLD_SOURCE_REQUIRED')
 const verified=verifyOperatingPlanLink(statement,r.operating_source,r.months,r.events)
 check(verified.manual_event_ids.length===0,'PRICE_THRESHOLD_MANUAL_EVENTS_UNSUPPORTED')
 const plan=r.operating_source.plan,base=compileOperatingPlan(statement,plan),p=base.projection,baseline=summary(base)
 const costs=total(p,'total_costs'),expenses=total(p,'operating_expenses'),required=costs+expenses+target
 const metadata={schema_version:1,source:'uniform_sales_price_threshold',organization_id:r.organization_id,scenario_id:r.scenario_id,revision_id:r.revision_id,input_sha256:r.input_sha256,classification_version_id:r.classification_version_id,currency_code:statement.currency_code,start_month:p.start_month,end_month_exclusive:p.end_month_exclusive,target_profit:fmt(target),required_revenue:fmt(required),baseline,policies:{search:'uniform_sales_price_change_integer_bps_in_minus9000_to_plus20000',predicate:'operating_profit_at_or_above_target',quantity_cost_expense:'unchanged',tax:'original_rates_recompiled',cash:'verify_candidate_only_not_monotone_search',rounding:'exact_per_unit_price_then_per_sale_net_and_tax',manual_events:'unsupported',scope:'all_operating_revenue_sales_rows_including_commission',official_ledger_writes:0}}
 if(plan.sales.length===0)return {...metadata,status:'no_sales',domain:null,threshold_bps:null,predecessor:null,candidate:null,error:null}
 const sales=plan.sales.map(s=>({price:money(s.unit_price),quantity:qty(s.quantity),tax:BigInt(s.output_tax_bps)}))
 let evaluations=0
 function evaluate(bps){
  evaluations++
  let revenue=0n,tooLow=false,tooHigh=false
  for(const s of sales){
   const price=round(s.price*BigInt(10000+bps),10000n),net=round(price*s.quantity,1000n),tax=round(net*s.tax,10000n)
   if(net<=0n)tooLow=true
   if(price>maximum||net>maximum||net+tax>maximum)tooHigh=true
   revenue+=net
  }
  return {revenue,profit:revenue-costs-expenses,tooLow,tooHigh}
 }
 const origin=evaluate(0)
 check(!origin.tooLow&&!origin.tooHigh&&origin.revenue===money(baseline.operating_revenue)&&origin.profit===money(baseline.operating_profit),'PRICE_THRESHOLD_RECONCILIATION_FAILED')
 // Zero is known valid; lower invalidity (rounded net zero) and upper
 // invalidity (bounded monetary overflow) each form contiguous tails.
 let lo=-9000,hi=0
 while(lo<hi){const mid=Math.floor((lo+hi)/2);if(evaluate(mid).tooLow)lo=mid+1;else hi=mid}
 const minimum=lo
 lo=0;hi=20000
 while(lo<hi){const mid=Math.ceil((lo+hi)/2);if(evaluate(mid).tooHigh)hi=mid-1;else lo=mid}
 const maximumBps=lo,lower=evaluate(minimum),upper=evaluate(maximumBps)
 check(!lower.tooLow&&!lower.tooHigh&&!upper.tooLow&&!upper.tooHigh,'PRICE_THRESHOLD_DOMAIN_FAILED')
 const domain={minimum_bps:minimum,maximum_bps:maximumBps,minimum_profit:fmt(lower.profit),maximum_profit:fmt(upper.profit)}
 if(upper.profit<target)return {...metadata,status:'target_unreachable',domain,threshold_bps:null,predecessor:null,candidate:null,error:null,evaluations}
 lo=minimum;hi=maximumBps
 while(lo<hi){const mid=Math.floor((lo+hi)/2);if(evaluate(mid).profit>=target)hi=mid;else lo=mid+1}
 const threshold=lo,t=evaluate(threshold)
 check(t.profit>=target&&!t.tooLow&&!t.tooHigh,'PRICE_THRESHOLD_BOUNDARY_FAILED')
 const before=threshold===minimum?null:evaluate(threshold-1)
 check(before===null||before.profit<target,'PRICE_THRESHOLD_BOUNDARY_FAILED')
 const predecessor=before===null?null:{bps:threshold-1,operating_profit:fmt(before.profit),target_shortfall:fmt(target-before.profit)}
 let candidate
 try{candidate=summary(compileOperatingPlan(statement,applyOperatingStress(plan,{...zeroStress,sales_price_bps:threshold})))}catch(e){
  if(!isStressDomainError(e))throw e
  return {...metadata,status:'accounting_threshold_not_replayable',domain,threshold_bps:threshold,predecessor,candidate:null,error:e.code,evaluations}
 }
 check(money(candidate.operating_revenue)===t.revenue&&money(candidate.operating_profit)===t.profit,'PRICE_THRESHOLD_RECONCILIATION_FAILED')
 return {...metadata,status:threshold===minimum?'target_met_at_lower_bound':'threshold_verified',domain,threshold_bps:threshold,predecessor,candidate,error:null,evaluations}
}
export async function loadPriceThreshold(client,org,scenario,revision,input){
 check([org,scenario,revision].every(v=>typeof v==='string'&&uuid.test(v)),'INVALID_PRICE_THRESHOLD_SCOPE')
 const replay=await replayScenarioRevision(client,org,scenario,revision)
 if(!replay)return null
 const r=replay.revision,statement=await loadApprovedStatements(client,org,r.period_id,r.classification_version_id)
 check(statement,'PRICE_THRESHOLD_SOURCE_REQUIRED')
 return findPriceThreshold(statement,replay,input.target_profit)
}
