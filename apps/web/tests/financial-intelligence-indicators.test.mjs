import test from 'node:test'
import assert from 'node:assert/strict'
import {taxonomy} from '../features/financial-intelligence/foundation.mjs'
import {runProjectionLedger} from '../features/financial-intelligence/projection-ledger.mjs'
import {analyzeProjectedIndicators,analyzeHistoricalIndicators,indicatorDefinitions} from '../features/financial-intelligence/indicators.mjs'
const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0'),org=id(1),period=id(2),version=id(3)
function baseline(overrides={}){
 const balances=Object.fromEntries(Object.entries(taxonomy).filter(([,c])=>['asset','liability','equity'].includes(c)).map(([k])=>[k,'0.00']))
 Object.assign(balances,{cash:'100',trade_receivables:'40',inventory:'60',trade_payables:'50',short_term_debt:'50',contributed_capital:'100'},overrides)
 return {schema_version:1,source:'approved_closed_ledger',organization_id:org,period_id:period,currency_code:'COP',month_start:'2028-01-01',classification:{id:version,organization_id:org,period_id:period,status:'approved'},control:{reconciliation:'reconciled'},projection:{ready:true,classification_version_id:version,opening_month:'2028-02-01',opening_balances:balances}}
}
const event=(n,kind,payload)=>({id:id(n+10),business_date:'2028-02-01',sequence:n,kind,description:'Indicator fixture',payload})
const sale=event(1,'sale',{revenue_bucket:'agricultural_sales',payment_bucket:'cash',net_amount:'100',output_tax:'0'})
const cost=event(2,'cost_of_sale',{amount:'40'})
const expense=event(3,'expense',{expense_bucket:'administrative_expense',payment_bucket:'cash',net_amount:'10',recoverable_tax:'0',cash_flow:'operating'})
const run=(events=[],base=baseline())=>runProjectionLedger(base,{id:id(4),organization_id:org,classification_version_id:version,months:1,events})
test('exact margins, average returns, liquidity and calendar turnover',()=>{
 const row=analyzeProjectedIndicators(run([sale,cost,expense])).periods[0]
 const m=row.metrics
 assert.equal(row.calendar_days,29)
 assert.equal(m.current_ratio.value,'2.5000')
 assert.equal(m.quick_ratio.value,'2.3000')
 assert.equal(m.cash_ratio.value,'1.9000')
 assert.equal(m.direct_margin.value,'60.00')
 assert.equal(m.operating_margin.value,'50.00')
 assert.equal(m.net_margin.value,'50.00')
 assert.equal(m.return_on_average_assets.value,'22.22')
 assert.equal(m.return_on_average_equity.value,'40.00')
 assert.equal(m.receivable_days_proxy.value,'11.60')
 assert.equal(m.inventory_days_proxy.value,'29.00')
 assert.equal(m.payable_days_proxy.value,'36.25')
 assert.equal(m.cash_conversion_cycle_proxy.value,'4.35')
 assert.equal(m.operating_cash_to_revenue.value,'90.00')
 assert.equal(m.interest_coverage_proxy.reason,'zero_denominator')
 assert.deepEqual(Object.keys(m).sort(),Object.keys(indicatorDefinitions).sort())
})
test('zero denominators are not infinity and negative equity cannot look healthy',()=>{
 const a=analyzeProjectedIndicators(run([],baseline({cash:'100',trade_receivables:'0',inventory:'0',trade_payables:'0',short_term_debt:'0',contributed_capital:'100'}))).periods[0].metrics
 assert.equal(a.current_ratio.value,null);assert.equal(a.net_margin.reason,'zero_denominator')
 const b=analyzeProjectedIndicators(run([],baseline({cash:'100',trade_receivables:'0',inventory:'0',trade_payables:'200',short_term_debt:'0',contributed_capital:'-100'}))).periods[0].metrics
 assert.equal(b.return_on_average_equity.reason,'nonpositive_equity');assert.equal(b.debt_to_equity.reason,'negative_denominator')
})
test('historical metrics preserve cumulative equity and do not invent actual cash flow or opening stocks',()=>{
 const p=run([sale,cost,expense]),m=p.months[0],bs=structuredClone(m.balance_sheet)
 bs.buckets.retained_earnings='0.00';bs.cumulative_result='50.00'
 const historical={...baseline(),balance_sheet:bs,income_statement:m.income_statement}
 const v=analyzeHistoricalIndicators(historical).periods[0].metrics
 assert.equal(v.net_margin.value,'50.00');assert.equal(v.return_on_average_assets.reason,'opening_balance_unavailable');assert.equal(v.operating_cash_to_revenue.reason,'actual_cash_flow_unavailable')
})
test('reconciliation fails closed if stock, income or flow is tampered',()=>{
 for(const mutate of [p=>p.months[0].balance_sheet.total_assets='1',p=>p.months[0].income_statement.net_profit='1',p=>p.months[0].cash_flow.operating='1',p=>p.summary.total_net_profit='1']){
  const p=run([sale]);mutate(p);assert.throws(()=>analyzeProjectedIndicators(p),e=>e.code?.includes('RECONCILIATION_FAILED'))
 }
})
