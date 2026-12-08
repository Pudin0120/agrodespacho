import test from 'node:test'
import assert from 'node:assert/strict'
import {taxonomy} from '../features/financial-intelligence/foundation.mjs'
import {runProjectionLedger} from '../features/financial-intelligence/projection-ledger.mjs'
import {compileOperatingPlan} from '../features/financial-intelligence/operating-plan.mjs'
import {verifyOperatingPlanLink} from '../features/financial-intelligence/operating-source.mjs'
import {analyzeOperatingMaturities} from '../features/financial-intelligence/operating-maturities.mjs'
import {analyzeSourceEconomics} from '../features/financial-intelligence/source-economics.mjs'
const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0'),org=id(1),period=id(2),version=id(3),scenario=id(4)
const balances=Object.fromEntries(Object.entries(taxonomy).filter(([,c])=>['asset','liability','equity'].includes(c)).map(([k])=>[k,'0.00']))
Object.assign(balances,{cash:'1000',trade_receivables:'50',inventory:'500',producer_payables:'30',contributed_capital:'1520'})
const statement={schema_version:1,source:'approved_closed_ledger',organization_id:org,period_id:period,currency_code:'COP',month_start:'2026-11-01',classification:{id:version,organization_id:org,period_id:period,status:'approved'},control:{reconciliation:'reconciled'},projection:{ready:true,classification_version_id:version,opening_month:'2026-12-01',opening_balances:balances}}
function fixture(manual=[]){
 const plan={id:id(5),organization_id:org,classification_version_id:version,months:1,
 sales:[{id:id(6),label:'Venta papa',date:'2026-12-01',quantity:'2',unit_price:'100',unit_cost:'40',revenue_bucket:'agricultural_sales',output_tax_bps:1900,collection_terms:[{lag_days:0,share_bps:5000},{lag_days:31,share_bps:2500},{lag_days:91,share_bps:2500}]}],
 purchases:[{id:id(7),label:'Compra papa',date:'2026-12-01',quantity:'2',unit_cost:'50',recoverable_tax_bps:0,payable_bucket:'producer_payables',payment_terms:[{lag_days:0,share_bps:5000},{lag_days:61,share_bps:5000}]}],
 expenses:[{id:id(8),label:'Gasto administrativo',date:'2026-12-02',amount:'10',expense_bucket:'administrative_expense',payable_bucket:'trade_payables',recoverable_tax_bps:0,payment_terms:[{lag_days:0,share_bps:10000}]}],
 opening_settlements:[{id:id(9),label:'Cobro inicial',date:'2027-01-31',bucket:'trade_receivables',amount:'20'}]}
 const compiled=compileOperatingPlan(statement,plan),events=[...compiled.scenario.events,...manual],source={compiler_version:1,plan}
 const revision={status:'saved_inputs',organization_id:org,scenario_id:scenario,revision_id:id(10),revision:1,period_id:period,classification_version_id:version,input_sha256:'a'.repeat(64),months:plan.months,title:'Calendar',events,operating_source:source}
 const projection=runProjectionLedger(statement,{id:scenario,organization_id:org,classification_version_id:version,months:plan.months,events})
 return {schema_version:1,revision,projection,operating_source:verifyOperatingPlanLink(statement,source,plan.months,events)}
}
test('exact due calendar includes gross amounts, opening items, and future boundaries',()=>{
 const r=analyzeOperatingMaturities(fixture())
 assert.equal(r.summary.scheduled_items,7)
 assert.equal(r.summary.in_horizon_items,3)
 assert.equal(r.summary.after_horizon_items,4)
 assert.deepEqual(r.after_horizon_ladder.map(g=>[g.collections,g.payments]),[['59.50','0.00'],['20.00','50.00'],['59.50','0.00'],['0.00','0.00']])
 assert.equal(r.after_horizon_ladder.at(-1).cumulative_scheduled_net,'89.00')
 const ar=r.account_controls.find(x=>x.bucket==='trade_receivables')
 assert.equal(ar.opening_unscheduled,'30.00')
 assert.equal(ar.scheduled_after_horizon,'139.00')
 assert.equal(ar.projected_closing_balance,'169.00')
 const tax=r.account_controls.find(x=>x.bucket==='tax_payables')
 assert.equal(tax.unscheduled_sales_tax,'38.00')
 assert.equal(tax.scheduled_after_horizon,'0.00')
 assert.equal(r.concentration.all_scheduled.collection.weighted_new_maturity_days,'30.50')
 assert.equal(r.concentration.within_horizon.collection.peak_date.share_percent,'100.00')
 assert.equal(r.concentration.all_scheduled.collection.largest_driver.share_percent,'92.25')
 assert.equal(r.daily[0].net,'69.00')
})
test('manual collection and payment are reconciled separately, not assigned to source maturities',()=>{
 const manual=[{id:id(20),business_date:'2026-12-03',sequence:1,kind:'collection',description:'Manual receipt',payload:{amount:'10'}},{id:id(21),business_date:'2026-12-03',sequence:2,kind:'liability_payment',description:'Manual payment',payload:{liability_bucket:'producer_payables',amount:'5',cash_flow:'operating'}}]
 const a=analyzeOperatingMaturities(fixture()),b=analyzeOperatingMaturities(fixture(manual))
 assert.deepEqual(a.schedule,b.schedule)
 assert.equal(b.summary.manual_events,2)
 const ar=b.account_controls.find(x=>x.bucket==='trade_receivables'),ap=b.account_controls.find(x=>x.bucket==='producer_payables')
 assert.equal(ar.manual_net_balance_effect,'-10.00')
 assert.equal(ar.projected_closing_balance,'159.00')
 assert.equal(ap.manual_net_balance_effect,'-5.00')
 assert.equal(ap.projected_closing_balance,'75.00')
})
test('missing, changed, duplicated or out-of-scope maturities fail closed',()=>{
 for(const mutate of [
  r=>r.operating_source.scheduled_after_horizon.pop(),
  r=>r.operating_source.scheduled_after_horizon[0].amount='0.01',
  r=>r.operating_source.trace.push(r.operating_source.trace[0]),
  r=>r.operating_source.maturity_control[0].closing_balance='0.00',
  r=>r.operating_source.generated_event_ids.pop()
 ]){
  const r=fixture();mutate(r)
  assert.throws(()=>analyzeOperatingMaturities(r),e=>e.code?.startsWith('MATURITY_'))
 }
 const r=fixture();r.operating_source=null
 assert.throws(()=>analyzeOperatingMaturities(r),e=>e.code==='MATURITY_VERIFIED_SOURCE_REQUIRED')
})

test('source economics distinguishes cost of goods sold, purchases, tax and cash collection',()=>{
 const r=analyzeSourceEconomics(fixture())
 assert.equal(r.sales_summary.net_sales,'200.00')
 assert.equal(r.sales_summary.direct_cost,'80.00')
 assert.equal(r.sales_summary.direct_contribution,'120.00')
 assert.equal(r.sales_summary.contribution_margin_percent,'60.00')
 assert.equal(r.sales_summary.output_tax,'38.00')
 assert.equal(r.sales_summary.collections_in_horizon,'119.00')
 assert.equal(r.sales_summary.collections_after_horizon,'119.00')
 assert.equal(r.sales_summary.collection_share_percent,'50.00')
 assert.equal(r.summary.source.operating_expenses,'10.00')
 assert.equal(r.summary.source.operating_profit,'110.00')
 assert.equal(r.summary.source.net_profit,'110.00')
 assert.deepEqual(r.summary.source,r.summary.projected)
 assert.equal(r.revenue_groups[1].contribution_margin_percent,null)
})
test('manual revenue, expense and direct cost are separate and reconcile exactly',()=>{
 const manual=[
 {id:id(20),business_date:'2026-12-03',sequence:1,kind:'sale',description:'Independent commission',payload:{revenue_bucket:'commission_revenue',payment_bucket:'cash',net_amount:'10',output_tax:'0'}},
 {id:id(21),business_date:'2026-12-03',sequence:2,kind:'expense',description:'Independent expense',payload:{expense_bucket:'commercial_expense',payment_bucket:'cash',net_amount:'5',recoverable_tax:'0',cash_flow:'operating'}},
 {id:id(22),business_date:'2026-12-03',sequence:3,kind:'cost_of_sale',description:'Independent cost',payload:{amount:'2.00'}}
 ]
 const a=analyzeSourceEconomics(fixture()),b=analyzeSourceEconomics(fixture(manual))
 assert.deepEqual(b.sales_rows,a.sales_rows)
 assert.equal(b.summary.manual.operating_revenue,'10.00')
 assert.equal(b.summary.manual.direct_costs,'2.00')
 assert.equal(b.summary.manual.operating_profit,'3.00')
 assert.equal(b.summary.projected.operating_profit,'113.00')
})
