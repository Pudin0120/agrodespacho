import {moneyToMinor,minorToMoney,taxonomy} from './foundation.mjs'
import {ProjectionError} from './projection-ledger.mjs'
import {analyzeProjectedIndicators} from './indicators.mjs'
import {analyzeProjectionLiquidity} from './liquidity-analysis.mjs'
import {replayScenarioRevision} from './scenario-replay.mjs'
const money=moneyToMinor,fmt=minorToMoney
const check=(ok,code,detail=null)=>{if(!ok)throw new ProjectionError(code,detail)}
const stockKeys=Object.keys(taxonomy).filter(k=>k!=='cash'&&['asset','liability','equity'].includes(taxonomy[k]))
const groups=Object.freeze({
 operating_working_capital:['trade_receivables','producer_advances','inventory','trade_payables','producer_payables','transport_payables'],
 tax_balances:['tax_receivables','tax_payables'],
 other_current_balances:['other_current_assets','other_current_liabilities'],
 noncurrent_assets:['property_plant_equipment','intangible_assets','other_noncurrent_assets'],
 financial_debt:['short_term_debt','long_term_debt'],
 other_noncurrent_liabilities:['other_noncurrent_liabilities'],
 equity_excluding_period_profit:['contributed_capital','retained_earnings','other_equity']
})
export const cashBridgeLabels=Object.freeze({net_profit:'Resultado neto',operating_working_capital:'Variación de capital de trabajo operativo',tax_balances:'Variación de saldos tributarios',other_current_balances:'Variación de otros saldos corrientes',noncurrent_assets:'Variación de activos no corrientes',financial_debt:'Variación de deuda financiera',other_noncurrent_liabilities:'Variación de otros pasivos no corrientes',equity_excluding_period_profit:'Variación de patrimonio sin resultado del período'})
const allGroupKeys=Object.values(groups).flat()
check(new Set(allGroupKeys).size===stockKeys.length&&allGroupKeys.length===stockKeys.length&&stockKeys.every(k=>allGroupKeys.includes(k)),'CASH_BRIDGE_TAXONOMY_MISMATCH')
const groupKeys=Object.keys(groups)
function build(open,close,netProfit,flow){
 const profit=money(netProfit),buckets={}
 for(const k of stockKeys){
  const before=money(open.buckets[k]),after=money(close.buckets[k]),movement=after-before
  const signed=taxonomy[k]==='asset'?-movement:movement
  const adjustment=k==='retained_earnings'?-profit:0n
  buckets[k]={opening:fmt(before),closing:fmt(after),balance_change:fmt(movement),profit_transfer_removed:fmt(adjustment),bridge_effect:fmt(signed+adjustment)}
 }
 const amounts=Object.fromEntries(groupKeys.map(g=>[g,groups[g].reduce((n,k)=>n+money(buckets[k].bridge_effect),0n)]))
 const before=money(open.buckets.cash),after=money(close.buckets.cash),delta=after-before
 const direct=Object.fromEntries(['operating','investing','financing'].map(k=>[k,money(flow[k])]))
 const net=profit+Object.values(amounts).reduce((a,b)=>a+b,0n)
 check(net===delta&&Object.values(direct).reduce((a,b)=>a+b,0n)===delta,'CASH_BRIDGE_RECONCILIATION_FAILED')
 return {opening_cash:fmt(before),closing_cash:fmt(after),cash_change:fmt(delta),effects:{net_profit:fmt(profit),...Object.fromEntries(groupKeys.map(k=>[k,fmt(amounts[k])]))},buckets,direct_cash_flow:Object.fromEntries(Object.entries(direct).map(([k,v])=>[k,fmt(v)])),reconciled:true}
}
export function analyzeCashBridge(projection){
 analyzeProjectedIndicators(projection)
 analyzeProjectionLiquidity(projection)
 const months=projection.months.map(m=>{
  check(money(m.control.simulated_retained_earnings_transfer)===money(m.income_statement.net_profit),'CASH_BRIDGE_PROFIT_TRANSFER_MISMATCH',m.month_start)
  return {month_start:m.month_start,...build(m.opening_balance_sheet,m.balance_sheet,m.income_statement.net_profit,m.cash_flow)}
 })
 const summary=build(projection.summary.opening_balance_sheet,projection.summary.closing_balance_sheet,projection.summary.total_net_profit,projection.summary.cash_flow)
 // Across a continuous horizon, each balance-change effect telescopes.
 for(const k of Object.keys(cashBridgeLabels))check(months.reduce((n,m)=>n+money(m.effects[k]),0n)===money(summary.effects[k]),'CASH_BRIDGE_HORIZON_RECONCILIATION_FAILED',k)
 for(const k of stockKeys)check(months.reduce((n,m)=>n+money(m.buckets[k].bridge_effect),0n)===money(summary.buckets[k].bridge_effect),'CASH_BRIDGE_BUCKET_CONTINUITY_FAILED',k)
 for(const k of ['operating','investing','financing'])check(months.reduce((n,m)=>n+money(m.direct_cash_flow[k]),0n)===money(summary.direct_cash_flow[k]),'CASH_BRIDGE_FLOW_CONTINUITY_FAILED',k)
 return {schema_version:1,source:'reconciled_profit_to_total_cash_bridge',organization_id:projection.organization_id,scenario_id:projection.scenario_id,classification_version_id:projection.classification_version_id,currency_code:projection.currency_code,start_month:projection.start_month,end_month_exclusive:projection.end_month_exclusive,summary,months,policies:{bridge:'accounting_equation_profit_plus_signed_non_cash_balance_changes_minus_profit_transfer',classification:'balance_change_effects_are_not_cash_flow_categories; noncash_transactions_may_offset',direct_cash_flow:'separately_reconciled_original_voucher_cash_classification',operating_working_capital:'trade_receivables_inventory_producer_advances_less_trade_producer_transport_payables',tax_balances:'separate_from_operating_working_capital',period:'stocks_at_opening_and_closing; not_sum_of_month_end_balances',official_ledger_writes:0}}
}
export async function loadCashBridge(client,org,scenario,revision){
 const replay=await replayScenarioRevision(client,org,scenario,revision)
 return replay?{revision_id:replay.revision.revision_id,input_sha256:replay.revision.input_sha256,...analyzeCashBridge(replay.projection)}:null
}
