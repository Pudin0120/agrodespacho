import test from 'node:test'
import assert from 'node:assert/strict'
import {allocatePaymentTerms,compileOperatingPlan} from '../features/financial-intelligence/operating-plan.mjs'
import {taxonomy} from '../features/financial-intelligence/foundation.mjs'
const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0')
const org=id(1),version=id(2),period=id(3)
function baseline(overrides={}){
 const balances=Object.fromEntries(Object.entries(taxonomy).filter(([,c])=>['asset','liability','equity'].includes(c)).map(([k])=>[k,'0.00']))
 Object.assign(balances,{cash:'1000.00',trade_receivables:'100.00',inventory:'500.00',trade_payables:'200.00',contributed_capital:'1400.00'},overrides)
 return {schema_version:1,source:'approved_closed_ledger',organization_id:org,period_id:period,currency_code:'COP',month_start:'2026-11-01',classification:{id:version,organization_id:org,period_id:period,status:'approved'},control:{reconciliation:'reconciled'},projection:{ready:true,classification_version_id:version,opening_month:'2026-12-01',opening_balances:balances}}
}
const terms=[{lag_days:0,share_bps:4000},{lag_days:30,share_bps:6000}]
const immediate=[{lag_days:0,share_bps:10000}]
const sale=(n=10,patch={})=>({id:id(n),label:'Venta de papa',date:'2026-12-20',quantity:'2.500',unit_price:'100.01',unit_cost:'50.01',revenue_bucket:'agricultural_sales',output_tax_bps:1900,collection_terms:terms,...patch})
const purchase=(n=11,patch={})=>({id:id(n),label:'Compra de papa',date:'2026-12-10',quantity:'4',unit_cost:'50.01',recoverable_tax_bps:1900,payable_bucket:'producer_payables',payment_terms:terms,...patch})
const expense=(n=12,patch={})=>({id:id(n),label:'Gasto de bodega',date:'2026-12-15',amount:'20.01',expense_bucket:'administrative_expense',payable_bucket:'trade_payables',recoverable_tax_bps:0,payment_terms:immediate,...patch})
const plan=patch=>({id:id(4),organization_id:org,classification_version_id:version,months:2,sales:[],purchases:[],expenses:[],opening_settlements:[],...patch})
const code=c=>e=>e?.code===c
test('payment allocation preserves cents and resolves equal remainders by maturity',()=>{
 assert.deepEqual(allocatePaymentTerms('0.01',[{lag_days:30,share_bps:5000},{lag_days:0,share_bps:5000}]).map(x=>x.amount),['0.01','0.00'])
 const p=allocatePaymentTerms('100.01',[{lag_days:90,share_bps:3333},{lag_days:0,share_bps:3334},{lag_days:30,share_bps:3333}])
 assert.deepEqual(p.map(x=>x.amount),['33.35','33.33','33.33'])
 assert.throws(()=>allocatePaymentTerms('1',[{lag_days:0,share_bps:9999}]),code('PAYMENT_TERMS_MUST_SUM_TO_100_PERCENT'))
 assert.throws(()=>allocatePaymentTerms('1',[{lag_days:0,share_bps:5000},{lag_days:0,share_bps:5000}]),code('INVALID_PAYMENT_TERMS'))
})
test('quantity, unit price, taxes, inventory and staggered settlements reconcile exactly',()=>{
 const r=compileOperatingPlan(baseline(),plan({sales:[sale()],purchases:[purchase()],expenses:[expense()]}))
 const s=r.accruals.find(a=>a.source_id===id(10))
 assert.equal(s.net_amount,'250.03');assert.equal(s.tax,'47.51');assert.equal(s.cost_of_sale,'125.03')
 assert.equal(r.projection.months[0].income_statement.net_profit,'104.99')
 assert.equal(r.projection.months[0].balance_sheet.buckets.inventory,'575.01')
 assert.equal(r.projection.months[1].balance_sheet.buckets.trade_receivables,'100.00')
 assert.equal(r.projection.months[1].balance_sheet.buckets.producer_payables,'0.00')
 assert.equal(r.projection.summary.cash_flow.closing_cash,'1039.48')
 assert.equal(r.projection.summary.official_ledger_writes,0)
 assert.ok(r.maturity_control.every(c=>c.reconciled))
 assert.equal(r.trace.length,r.scenario.events.length)
 assert.equal(new Set(r.scenario.events.map(e=>e.id)).size,r.scenario.events.length)
})
test('maturities beyond the horizon are reported rather than booked early or discarded',()=>{
 const r=compileOperatingPlan(baseline(),plan({months:1,sales:[sale()],purchases:[purchase()]}))
 assert.equal(r.scheduled_after_horizon.length,2)
 assert.equal(r.maturity_control.find(c=>c.bucket==='trade_receivables').scheduled_after_horizon,'178.52')
 assert.equal(r.projection.summary.closing_balance_sheet.buckets.trade_receivables,'278.52')
 assert.ok(r.scenario.events.every(e=>e.business_date<'2027-01-01'))
})
test('opening obligations and receivables are explicitly scheduled, not new income or expense',()=>{
 const r=compileOperatingPlan(baseline(),plan({months:1,opening_settlements:[{id:id(20),label:'Cartera anterior',date:'2026-12-01',bucket:'trade_receivables',amount:'75.50'},{id:id(21),label:'Proveedor anterior',date:'2027-01-10',bucket:'trade_payables',amount:'120'}]}))
 assert.equal(r.projection.summary.total_net_profit,'0.00')
 assert.equal(r.projection.summary.cash_flow.closing_cash,'1075.50')
 const ar=r.maturity_control.find(c=>c.bucket==='trade_receivables'),ap=r.maturity_control.find(c=>c.bucket==='trade_payables')
 assert.equal(ar.opening_unscheduled,'24.50');assert.equal(ap.opening_unscheduled,'80.00');assert.equal(ap.scheduled_after_horizon,'120.00');assert.equal(ap.closing_balance,'200.00')
 assert.throws(()=>compileOperatingPlan(baseline(),plan({opening_settlements:[{id:id(20),label:'Exceso anterior',date:'2026-12-01',bucket:'trade_receivables',amount:'100.01'}]})),code('OPENING_SETTLEMENT_EXCEEDS_BALANCE'))
})
test('same-day order exposes conservative cash funding gap; no auto-financing',()=>{
 const b=baseline({cash:'0.00',contributed_capital:'400.00'})
 const r=compileOperatingPlan(b,plan({months:1,sales:[sale(10,{date:'2026-12-01',quantity:'1',unit_price:'200',unit_cost:'0',output_tax_bps:0,collection_terms:immediate})],purchases:[purchase(11,{date:'2026-12-01',quantity:'1',unit_cost:'100',recoverable_tax_bps:0,payment_terms:immediate})]}))
 assert.equal(r.projection.summary.cash_flow.maximum_funding_gap,'100.00')
 assert.equal(r.projection.summary.cash_flow.closing_cash,'100.00')
 assert.equal(r.projection.summary.closing_balance_sheet.buckets.short_term_debt,'0.00')
})
test('deterministic row ordering and UUID derivation across repeated compilation',()=>{
 const a=sale(10),b=sale(15,{date:'2026-12-21'}),x=compileOperatingPlan(baseline(),plan({sales:[a,b]})),y=compileOperatingPlan(baseline(),plan({sales:[b,a]}))
 assert.deepEqual(x,y)
})
test('invalid driver precision, tax and scope are rejected',()=>{
 assert.throws(()=>compileOperatingPlan(baseline(),plan({sales:[sale(10,{quantity:'1.0001'})]})),code('INVALID_PLAN_QUANTITY'))
 assert.throws(()=>compileOperatingPlan(baseline(),plan({sales:[sale(10,{unit_price:100})]})),code('INVALID_PLAN_MONEY'))
 assert.throws(()=>compileOperatingPlan(baseline(),plan({sales:[sale(10,{output_tax_bps:10001})]})),code('INVALID_PLAN_RATE'))
 assert.throws(()=>compileOperatingPlan(baseline(),plan({organization_id:id(99)})),code('OPERATING_PLAN_BASE_REQUIRED'))
 assert.throws(()=>compileOperatingPlan(baseline(),plan({sales:[sale(10)],purchases:[purchase(10)]})),code('INVALID_OPERATING_PLAN_ROW'))
 assert.throws(()=>compileOperatingPlan(baseline(),plan({sales:[sale(10,{date:'2027-02-01'})]})),code('PLAN_ROW_OUTSIDE_HORIZON'))
 assert.throws(()=>compileOperatingPlan(baseline(),plan({sales:[sale(10,{revenue_bucket:'commission_revenue'})]})),code('NON_INVENTORY_REVENUE_COST_NOT_SUPPORTED'))
 assert.throws(()=>compileOperatingPlan(baseline(),plan({expenses:[expense(10,{expense_bucket:'finance_expense'})]})),code('USE_EXPLICIT_FINANCING_EVENT'))
})
test('overflow and small-value rounding are not silently clipped',()=>{
 assert.throws(()=>compileOperatingPlan(baseline(),plan({sales:[sale(10,{quantity:'999999999999999',unit_price:'9999999999999999999999'})]})),code('PLAN_AMOUNT_OVERFLOW'))
 assert.throws(()=>compileOperatingPlan(baseline(),plan({sales:[sale(10,{quantity:'0.001',unit_price:'0.01'})]})),code('PLAN_NET_ROUNDS_TO_ZERO'))
})
test('tax accrual on sales reconciles separately from expense payables',()=>{
 const r=compileOperatingPlan(baseline(),plan({sales:[sale()],expenses:[expense(12,{expense_bucket:'income_tax_expense',payable_bucket:'tax_payables',amount:'40.00',payment_terms:immediate})]}))
 const c=r.maturity_control.find(x=>x.bucket==='tax_payables')
 assert.equal(c.new_accruals,'40.00');assert.equal(c.sales_tax_accrual,'47.51');assert.equal(c.settled_in_horizon,'40.00');assert.equal(c.closing_balance,'47.51')
})
