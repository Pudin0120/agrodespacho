import test from 'node:test'
import assert from 'node:assert/strict'
import {taxonomy} from '../features/financial-intelligence/foundation.mjs'
import {runProjectionLedger} from '../features/financial-intelligence/projection-ledger.mjs'
import {analyzeCashBridge} from '../features/financial-intelligence/cash-bridge.mjs'
import {analyzeCashVariance,parseCashVarianceReserve} from '../features/financial-intelligence/cash-variance.mjs'
const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0'),org=id(1),period=id(2),version=id(3)
const balances=Object.fromEntries(Object.entries(taxonomy).filter(([,c])=>['asset','liability','equity'].includes(c)).map(([k])=>[k,'0.00']))
Object.assign(balances,{cash:'1000',inventory:'500',contributed_capital:'1500'})
const statement={schema_version:1,source:'approved_closed_ledger',organization_id:org,period_id:period,currency_code:'COP',month_start:'2026-11-01',classification:{id:version,organization_id:org,period_id:period,status:'approved'},control:{reconciliation:'reconciled'},projection:{ready:true,classification_version_id:version,opening_month:'2026-12-01',opening_balances:balances}}
const e=(n,month,kind,payload)=>({id:id(n),business_date:month+'-05',sequence:n,kind,description:'Cash bridge fixture',payload})
const events=[
 e(10,'2026-12','sale',{revenue_bucket:'agricultural_sales',payment_bucket:'trade_receivables',net_amount:'200',output_tax:'38'}),
 e(11,'2026-12','cost_of_sale',{amount:'80'}),
 e(12,'2026-12','inventory_purchase',{payment_bucket:'producer_payables',net_amount:'100',recoverable_tax:'0'}),
 e(13,'2026-12','loan_draw',{debt_bucket:'long_term_debt',amount:'50'}),
 e(14,'2026-12','capex',{asset_bucket:'property_plant_equipment',payment_bucket:'cash',net_amount:'100',recoverable_tax:'0'}),
 e(15,'2026-12','depreciation',{asset_bucket:'property_plant_equipment',amount:'10'}),
 e(16,'2027-01','collection',{amount:'238'}),
 e(17,'2027-01','liability_payment',{liability_bucket:'producer_payables',amount:'100',cash_flow:'operating'}),
 e(18,'2027-01','liability_payment',{liability_bucket:'tax_payables',amount:'38',cash_flow:'operating'}),
 e(19,'2027-01','loan_repayment',{debt_bucket:'long_term_debt',principal:'10',interest:'2',interest_cash_flow:'financing'})
]
const run=()=>runProjectionLedger(statement,{id:id(4),organization_id:org,classification_version_id:version,months:2,events})
test('noncash balances, inventory, taxes, investment and debt reconcile to total cash',()=>{
 const r=analyzeCashBridge(run()),a=r.months[0],b=r.months[1]
 assert.equal(a.effects.net_profit,'110.00')
 assert.equal(a.effects.operating_working_capital,'-158.00')
 assert.equal(a.effects.tax_balances,'38.00')
 assert.equal(a.effects.noncurrent_assets,'-90.00')
 assert.equal(a.effects.financial_debt,'50.00')
 assert.equal(a.effects.equity_excluding_period_profit,'0.00')
 assert.equal(a.cash_change,'-50.00')
 assert.deepEqual(a.direct_cash_flow,{operating:'0.00',investing:'-100.00',financing:'50.00'})
 assert.equal(b.effects.net_profit,'-2.00')
 assert.equal(b.effects.operating_working_capital,'138.00')
 assert.equal(b.effects.tax_balances,'-38.00')
 assert.equal(b.effects.financial_debt,'-10.00')
 assert.equal(b.cash_change,'88.00')
 assert.equal(r.summary.cash_change,'38.00')
 assert.equal(r.summary.closing_cash,'1038.00')
 assert.equal(r.summary.effects.operating_working_capital,'-20.00')
 assert.equal(r.summary.effects.net_profit,'108.00')
 assert.equal(r.summary.effects.equity_excluding_period_profit,'0.00')
 assert.equal(r.summary.buckets.retained_earnings.profit_transfer_removed,'-108.00')
})
test('cash bridge fails closed if accounting or retained earnings transfer changes',()=>{
 const r=run();r.months[0].control.simulated_retained_earnings_transfer='0'
 assert.throws(()=>analyzeCashBridge(r),e=>e.code==='CASH_BRIDGE_PROFIT_TRANSFER_MISMATCH')
})

function replay(n,events){
 const scenario=id(100+n),revision={status:'saved_inputs',organization_id:org,scenario_id:scenario,revision_id:id(200+n),revision:1,period_id:period,classification_version_id:version,input_sha256:'a'.repeat(64),months:2,title:'Cash comparison '+n}
 return {schema_version:1,revision,projection:runProjectionLedger(statement,{id:scenario,organization_id:org,classification_version_id:version,months:2,events})}
}
test('payment timing creates daily exposure differences despite identical total profit and closing cash',()=>{
 const a=replay(1,[e(10,'2026-12','sale',{revenue_bucket:'agricultural_sales',payment_bucket:'trade_receivables',net_amount:'200',output_tax:'0'}),e(11,'2027-01','collection',{amount:'200'})])
 const b=replay(2,[e(10,'2026-12','sale',{revenue_bucket:'agricultural_sales',payment_bucket:'trade_receivables',net_amount:'200',output_tax:'0'}),{...e(11,'2026-12','collection',{amount:'200'}),business_date:'2026-12-15'}])
 const r=analyzeCashVariance(org,[a,b],'1100')
 assert.equal(r.summary.closing_cash.delta,'0.00')
 assert.equal(r.summary.effects.net_profit.delta,'0.00')
 assert.equal(r.summary.effects.operating_working_capital.delta,'0.00')
 assert.equal(r.months[0].effects.operating_working_capital.delta,'200.00')
 assert.equal(r.months[1].effects.operating_working_capital.delta,'-200.00')
 assert.equal(r.summary.relative_closing_extremes.highest_relative_close.date,'2026-12-15')
 assert.equal(r.summary.relative_closing_extremes.highest_relative_close.delta,'200.00')
 assert.equal(r.summary.exposure.reserve_close_transition.reference_only,21)
 assert.equal(r.summary.exposure.reserve_close_transition.alternative_only,0)
 assert.equal(r.summary.exposure.reserve_intraday_transition.reference_only,21)
})
test('profit and financing differences reconcile independently at monthly and daily levels',()=>{
 const a=replay(1,[]),b=replay(2,[e(10,'2026-12','loan_draw',{debt_bucket:'long_term_debt',amount:'100'}),e(11,'2027-01','expense',{expense_bucket:'administrative_expense',payment_bucket:'cash',net_amount:'20',recoverable_tax:'0',cash_flow:'operating'})])
 const r=analyzeCashVariance(org,[a,b])
 assert.equal(r.summary.closing_cash.delta,'80.00')
 assert.equal(r.summary.effects.net_profit.delta,'-20.00')
 assert.equal(r.summary.effects.financial_debt.delta,'100.00')
 assert.equal(r.summary.direct_cash_flow.financing.delta,'100.00')
 assert.equal(r.summary.direct_cash_flow.operating.delta,'-20.00')
 assert.equal(r.summary.exposure.negative_close_transition.neither,62)
 assert.equal(r.summary.relative_closing_extremes.highest_relative_close.delta,'100.00')
 assert.throws(()=>analyzeCashVariance(org,[a,a]),e=>e.code==='DUPLICATE_COMPARISON_REVISION')
 assert.throws(()=>parseCashVarianceReserve('-0.01'),e=>e.code==='INVALID_CASH_VARIANCE_RESERVE')
})
