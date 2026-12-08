import {moneyToMinor,minorToMoney,taxonomy} from './foundation.mjs'
import {ProjectionError} from './projection-ledger.mjs'
import {analyzeOperatingMaturities} from './operating-maturities.mjs'
import {analyzeProjectedIndicators} from './indicators.mjs'
import {replayScenarioRevision} from './scenario-replay.mjs'
const check=(ok,code,detail=null)=>{if(!ok)throw new ProjectionError(code,detail)}
const money=moneyToMinor,fmt=minorToMoney,abs=n=>n<0n?-n:n
const revenues=['agricultural_sales','commission_revenue','other_operating_revenue']
const costs=Object.keys(taxonomy).filter(k=>taxonomy[k]==='cost')
const expenses=['personnel_expense','administrative_expense','commercial_expense','depreciation_amortization','other_expense']
const incomeKeys=Object.keys(taxonomy).filter(k=>['income','cost','expense'].includes(taxonomy[k]))
const totals=rows=>rows.reduce((a,r)=>({revenue:a.revenue+money(r.net_sales),cost:a.cost+money(r.direct_cost),tax:a.tax+money(r.output_tax),gross:a.gross+money(r.gross_receivable),collected:a.collected+money(r.collections_in_horizon),tail:a.tail+money(r.collections_after_horizon)}),{revenue:0n,cost:0n,tax:0n,gross:0n,collected:0n,tail:0n})
const percent=(n,d)=>d>0n?fmt((n<0n?-1n:1n)*((abs(n)*10000n+d/2n)/d)):null
const sum=(o,ks)=>ks.reduce((n,k)=>n+o[k],0n)
const zeros=()=>Object.fromEntries(incomeKeys.map(k=>[k,0n]))
function addLine(b,line){const c=taxonomy[line.bucket];if(['income','cost','expense'].includes(c))b[line.bucket]+=(c==='income'?money(line.credit)-money(line.debit):money(line.debit)-money(line.credit))}
function profit(b){const revenue=sum(b,revenues),cost=sum(b,costs),opex=sum(b,expenses),net=sum(b,incomeKeys.filter(k=>taxonomy[k]==='income'))-cost-sum(b,incomeKeys.filter(k=>taxonomy[k]==='expense'));return {operating_revenue:revenue,direct_costs:cost,direct_contribution:revenue-cost,operating_expenses:opex,operating_profit:revenue-cost-opex,net_profit:net}}
function monetaryRecord(o){return Object.fromEntries(Object.entries(o).map(([k,v])=>[k,fmt(v)]))}
function salesAggregate(rows){
 const a=totals(rows),margin=a.revenue-a.cost
 check(a.revenue+a.tax===a.gross&&a.collected+a.tail===a.gross,'SOURCE_ECONOMICS_COLLECTION_RECONCILIATION_FAILED')
 return {sales_rows:rows.length,net_sales:fmt(a.revenue),direct_cost:fmt(a.cost),direct_contribution:fmt(margin),contribution_margin_percent:percent(margin,a.revenue),output_tax:fmt(a.tax),gross_receivable:fmt(a.gross),collections_in_horizon:fmt(a.collected),collections_after_horizon:fmt(a.tail),collection_share_percent:percent(a.collected,a.gross),loss_rows:rows.filter(r=>money(r.direct_contribution)<0n).length}
}
export function analyzeSourceEconomics(replay){
 const maturity=analyzeOperatingMaturities(replay),p=replay.projection,r=replay.revision,v=replay.operating_source,plan=r.operating_source.plan
 analyzeProjectedIndicators(p)
 const accruals=new Map(v.accruals.map(a=>[a.source_id,a])),due=new Map()
 for(const item of maturity.schedule){if(!due.has(item.source_id))due.set(item.source_id,[]);due.get(item.source_id).push(item)}
 const generated=new Set(v.generated_event_ids),manual=new Set(v.manual_event_ids)
 const sales=plan.sales.map(row=>{
  const a=accruals.get(row.id),m=due.get(row.id)??[]
  check(a&&a.bucket==='trade_receivables'&&a.cost_of_sale!==null&&revenues.includes(row.revenue_bucket)&&m.every(x=>x.direction==='collection'&&x.origin==='new'),'SOURCE_ECONOMICS_SALE_MISMATCH',row.id)
  const net=money(a.net_amount),cost=money(a.cost_of_sale),tax=money(a.tax),gross=money(a.gross_amount)
  const inside=m.filter(x=>x.timing==='in_horizon').reduce((n,x)=>n+money(x.amount),0n),tail=m.filter(x=>x.timing==='after_horizon').reduce((n,x)=>n+money(x.amount),0n)
  check(net+tax===gross&&inside+tail===gross,'SOURCE_ECONOMICS_COLLECTION_RECONCILIATION_FAILED',row.id)
  return {source_id:row.id,label:row.label.trim(),date:row.date,revenue_bucket:row.revenue_bucket,quantity:row.quantity,unit_price:row.unit_price,unit_cost:row.unit_cost,net_sales:fmt(net),direct_cost:fmt(cost),direct_contribution:fmt(net-cost),contribution_margin_percent:percent(net-cost,net),output_tax:fmt(tax),gross_receivable:fmt(gross),collections_in_horizon:fmt(inside),collections_after_horizon:fmt(tail),collection_share_percent:percent(inside,gross)}
 }).sort((a,b)=>a.date.localeCompare(b.date)||a.source_id.localeCompare(b.source_id))
 const expenseRows=plan.expenses.map(row=>{
  const a=accruals.get(row.id),m=due.get(row.id)??[]
  check(a&&a.bucket===row.payable_bucket&&a.cost_of_sale===null&&taxonomy[row.expense_bucket]==='expense','SOURCE_ECONOMICS_EXPENSE_MISMATCH',row.id)
  const net=money(a.net_amount),tax=money(a.tax),gross=money(a.gross_amount),inside=m.filter(x=>x.timing==='in_horizon').reduce((n,x)=>n+money(x.amount),0n),tail=m.filter(x=>x.timing==='after_horizon').reduce((n,x)=>n+money(x.amount),0n)
  check(net+tax===gross&&inside+tail===gross,'SOURCE_ECONOMICS_PAYMENT_RECONCILIATION_FAILED',row.id)
  return {source_id:row.id,label:row.label.trim(),date:row.date,expense_bucket:row.expense_bucket,payable_bucket:row.payable_bucket,net_expense:fmt(net),recoverable_tax:fmt(tax),gross_payable:fmt(gross),payments_in_horizon:fmt(inside),payments_after_horizon:fmt(tail)}
 }).sort((a,b)=>a.date.localeCompare(b.date)||a.source_id.localeCompare(b.source_id))
 // Purchase rows affect inventory and supplier obligations, not period cost;
 // only the explicit cost-of-sale events enter direct contribution.
 const perMonth=new Map(p.months.map(m=>[m.month_start,{source:zeros(),manual:zeros(),drivers:zeros()}]))
 for(const row of sales){const m=perMonth.get(row.date.slice(0,7)+'-01');check(m,'SOURCE_ECONOMICS_MONTH_MISMATCH');m.drivers[row.revenue_bucket]+=money(row.net_sales);m.drivers.agricultural_goods_cost+=money(row.direct_cost)}
 for(const row of expenseRows){const m=perMonth.get(row.date.slice(0,7)+'-01');check(m,'SOURCE_ECONOMICS_MONTH_MISMATCH');m.drivers[row.expense_bucket]+=money(row.net_expense)}
 for(const voucher of p.vouchers){
  const m=perMonth.get(voucher.business_date.slice(0,7)+'-01'),id=voucher.id.toLowerCase()
  check(m&&generated.has(id)!==manual.has(id),'SOURCE_ECONOMICS_VOUCHER_SCOPE_MISMATCH',id)
  for(const line of voucher.lines)addLine(generated.has(id)?m.source:m.manual,line)
 }
 const horizon={source:zeros(),manual:zeros(),projected:zeros()}
 const months=p.months.map(m=>{
  const v=perMonth.get(m.month_start),projected=zeros()
  for(const k of incomeKeys){
   projected[k]=money(m.income_statement.buckets[k])
   check(v.source[k]===v.drivers[k]&&projected[k]===v.source[k]+v.manual[k],'SOURCE_ECONOMICS_BUCKET_RECONCILIATION_FAILED',k)
   horizon.source[k]+=v.source[k];horizon.manual[k]+=v.manual[k];horizon.projected[k]+=projected[k]
  }
  const expected=profit(projected)
  check(expected.net_profit===money(m.income_statement.net_profit)&&expected.operating_profit===money(m.income_statement.operating_profit),'SOURCE_ECONOMICS_RESULT_RECONCILIATION_FAILED')
  return {month_start:m.month_start,source:monetaryRecord(profit(v.source)),manual:monetaryRecord(profit(v.manual)),projected:monetaryRecord(expected)}
 })
 const summary={source:monetaryRecord(profit(horizon.source)),manual:monetaryRecord(profit(horizon.manual)),projected:monetaryRecord(profit(horizon.projected))}
 check(money(summary.projected.net_profit)===money(p.summary.total_net_profit),'SOURCE_ECONOMICS_HORIZON_RECONCILIATION_FAILED')
 const salesSummary=salesAggregate(sales)
 check(salesSummary.net_sales===summary.source.operating_revenue&&salesSummary.direct_cost===summary.source.direct_costs,'SOURCE_ECONOMICS_SALES_RECONCILIATION_FAILED')
 return {schema_version:1,source:'verified_operating_source_economics',organization_id:r.organization_id,scenario_id:r.scenario_id,revision_id:r.revision_id,input_sha256:r.input_sha256,classification_version_id:r.classification_version_id,currency_code:p.currency_code,start_month:p.start_month,end_month_exclusive:p.end_month_exclusive,sales_summary:salesSummary,sales_rows:sales,expense_rows:expenseRows,revenue_groups:revenues.map(bucket=>({bucket,...salesAggregate(sales.filter(s=>s.revenue_bucket===bucket))})),summary,months,expense_breakdown:incomeKeys.filter(k=>taxonomy[k]==='expense').map(bucket=>({bucket,source:fmt(horizon.source[bucket]),manual:fmt(horizon.manual[bucket]),projected:fmt(horizon.projected[bucket])})),policies:{scope:'source_driver_attribution_not_customer_product_or_actual_profitability',quantities:'display_per_row_only_units_not_defined_no_aggregate_quantities',cost:'explicit_sale_cost_only_purchase_amount_not_expensed_again',gross_receivable:'includes_explicit_output_tax; collections_not_revenue',overhead:'not_allocated_to_sale_rows; shown_in_operating_result_bridge',manual:'independent_net_bucket_effect_not_assigned_to_drivers',official_ledger_writes:0}}
}
export async function loadSourceEconomics(client,org,scenario,revision){
 const replay=await replayScenarioRevision(client,org,scenario,revision)
 return replay?analyzeSourceEconomics(replay):null
}
