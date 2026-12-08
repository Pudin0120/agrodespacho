import {moneyToMinor,minorToMoney} from './foundation.mjs'
import {ProjectionError} from './projection-ledger.mjs'
import {verifyOperatingPlanLink} from './operating-source.mjs'
import {compileOperatingPlan} from './operating-plan.mjs'
import {applyOperatingStress,zeroStress,isStressDomainError} from './operating-sensitivity.mjs'
import {analyzeProjectionLiquidity} from './liquidity-analysis.mjs'
import {loadApprovedStatements} from './historical-statements.mjs'
import {replayScenarioRevision} from './scenario-replay.mjs'
const check=(ok,code,detail=null)=>{if(!ok)throw new ProjectionError(code,detail)}
const money=moneyToMinor,fmt=minorToMoney
const keys=['price_down_bps','price_up_bps','quantity_down_bps','quantity_up_bps']
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
export function validateStressGrid(input){
 check(input&&typeof input==='object'&&!Array.isArray(input)&&Object.keys(input).length===keys.length&&keys.every(k=>Object.hasOwn(input,k)),'INVALID_STRESS_GRID')
 for(const k of keys){const v=input[k];check(Number.isSafeInteger(v)&&(k.includes('_down_')?v>=-9000&&v<0:v>0&&v<=20000),'INVALID_STRESS_GRID_VALUE',k)}
 return {...input}
}
export function parseStressGridParams(q){
 const input={}
 for(const k of keys){const a=q.getAll(k);check(a.length===1&&/^-?\d{1,5}$/.test(a[0]),'INVALID_STRESS_GRID_VALUE',k);input[k]=Number(a[0])}
 return validateStressGrid(input)
}
function summarize(compiled){
 const p=compiled.projection,l=analyzeProjectionLiquidity(p)
 const total=k=>fmt(p.months.reduce((n,m)=>n+money(m.income_statement[k]),0n))
 return {operating_revenue:total('operating_revenue'),operating_profit:total('operating_profit'),net_profit:p.summary.total_net_profit,closing_cash:p.summary.cash_flow.closing_cash,minimum_cash:p.summary.cash_flow.minimum_cash,funding_gap:p.summary.cash_flow.maximum_funding_gap,closing_inventory:p.summary.closing_balance_sheet.buckets.inventory,closing_receivables:p.summary.closing_balance_sheet.buckets.trade_receivables,negative_close_days:l.summary.negative_close.days,operational_issues:p.summary.operational_issues,status:p.status}
}
const amountKeys=['operating_revenue','operating_profit','net_profit','closing_cash','minimum_cash','funding_gap','closing_inventory','closing_receivables']
export function evaluateStressGrid(statement,replay,input){
 const policy=validateStressGrid(input),r=replay?.revision
 check(r?.status==='saved_inputs'&&r.operating_source&&r.organization_id===statement.organization_id&&r.classification_version_id===statement.classification.id,'STRESS_GRID_SOURCE_REQUIRED')
 const verified=verifyOperatingPlanLink(statement,r.operating_source,r.months,r.events)
 check(verified.manual_event_ids.length===0,'STRESS_GRID_MANUAL_EVENTS_UNSUPPORTED')
 const plan=r.operating_source.plan
 check(plan.sales.length>0,'STRESS_GRID_SALES_REQUIRED')
 const base=compileOperatingPlan(statement,plan),baseline=summarize(base),p=base.projection
 const prices=[policy.price_down_bps,0,policy.price_up_bps],quantities=[policy.quantity_down_bps,0,policy.quantity_up_bps],cells=[]
 for(const price of prices)for(const quantity of quantities){
  try{
   const result=price===0&&quantity===0?baseline:summarize(compileOperatingPlan(statement,applyOperatingStress(plan,{...zeroStress,sales_price_bps:price,sales_quantity_bps:quantity})))
   cells.push({price_bps:price,quantity_bps:quantity,status:'calculated',result,delta:Object.fromEntries(amountKeys.map(k=>[k,fmt(money(result[k])-money(baseline[k]))])),error:null})
  }catch(e){
   if(!isStressDomainError(e))throw e
   cells.push({price_bps:price,quantity_bps:quantity,status:'invalid_assumption',result:null,delta:null,error:e.code})
  }
 }
 const calculated=cells.filter(c=>c.result!==null),valid=c=>c.result!==null
 check(cells.length===9&&valid(cells[4])&&cells[4].result===baseline,'STRESS_GRID_RECONCILIATION_FAILED')
 const worst=(key,larger=false)=>{
  const row=calculated.reduce((a,b)=>(larger?money(b.result[key])>money(a.result[key]):money(b.result[key])<money(a.result[key]))?b:a)
  return {price_bps:row.price_bps,quantity_bps:row.quantity_bps,value:row.result[key]}
 }
 return {schema_version:1,source:'deterministic_price_quantity_stress_grid',organization_id:r.organization_id,scenario_id:r.scenario_id,revision_id:r.revision_id,input_sha256:r.input_sha256,classification_version_id:r.classification_version_id,currency_code:statement.currency_code,start_month:p.start_month,end_month_exclusive:p.end_month_exclusive,policy,prices_bps:prices,quantities_bps:quantities,baseline,cells,summary:{calculated_cells:calculated.length,invalid_cells:cells.length-calculated.length,negative_operating_profit_cells:calculated.filter(c=>money(c.result.operating_profit)<0n).length,cash_shortfall_cells:calculated.filter(c=>money(c.result.funding_gap)>0n).length,operational_issue_cells:calculated.filter(c=>c.result.operational_issues>0).length,worst_operating_profit:worst('operating_profit'),worst_minimum_cash:worst('minimum_cash'),largest_funding_gap:worst('funding_gap',true)},policies:{grid:'nine_explicit_cases_including_baseline_no_probabilities',price_quantity:'uniform_changes_to_all_sale_rows; rounded_before_compilation',purchase_quantities:'unchanged; inventory_shortfalls_are_reported_not_automatically_purchased',unit_cost_expense_tax_rates_terms:'unchanged',worst_case:'observed_calculated_grid_only; invalid_cells_excluded',ties:'first_case_in_price_then_quantity_ascending_order',manual_events:'unsupported',official_ledger_writes:0}}
}
export async function loadStressGrid(client,org,scenario,revision,input){
 check([org,scenario,revision].every(v=>typeof v==='string'&&uuid.test(v)),'INVALID_STRESS_GRID_SCOPE')
 const replay=await replayScenarioRevision(client,org,scenario,revision)
 if(!replay)return null
 const r=replay.revision,statement=await loadApprovedStatements(client,org,r.period_id,r.classification_version_id)
 check(statement,'STRESS_GRID_SOURCE_REQUIRED')
 return evaluateStressGrid(statement,replay,input)
}
