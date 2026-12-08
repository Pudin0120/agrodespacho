import test from 'node:test'
import assert from 'node:assert/strict'
import {taxonomy} from '../features/financial-intelligence/foundation.mjs'
import {runProjectionLedger} from '../features/financial-intelligence/projection-ledger.mjs'
import {compileOperatingPlan} from '../features/financial-intelligence/operating-plan.mjs'
import {verifyOperatingPlanLink} from '../features/financial-intelligence/operating-source.mjs'
import {analyzeOperatingVariance} from '../features/financial-intelligence/operating-variance.mjs'
const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0'),org=id(1),period=id(2),version=id(3)
const balances=Object.fromEntries(Object.entries(taxonomy).filter(([,c])=>['asset','liability','equity'].includes(c)).map(([k])=>[k,'0.00']))
Object.assign(balances,{cash:'1000',inventory:'500',contributed_capital:'1500'})
const statement={schema_version:1,source:'approved_closed_ledger',organization_id:org,period_id:period,currency_code:'COP',month_start:'2026-11-01',classification:{id:version,organization_id:org,period_id:period,status:'approved'},control:{reconciliation:'reconciled'},projection:{ready:true,classification_version_id:version,opening_month:'2026-12-01',opening_balances:balances}}
const sale=(n,patch={})=>({id:id(n),label:'Venta papa '+n,date:'2026-12-10',quantity:'2',unit_price:'100',unit_cost:'40',revenue_bucket:'agricultural_sales',output_tax_bps:0,collection_terms:[{lag_days:0,share_bps:5000},{lag_days:90,share_bps:5000}],...patch})
function fixture(n,sales,amount='10',manual=[]){
 const scenario=id(100+n),plan={id:id(200+n),organization_id:org,classification_version_id:version,months:2,sales,purchases:[],expenses:[{id:id(40),label:'Gasto administrativo',date:'2026-12-11',amount,expense_bucket:'administrative_expense',payable_bucket:'trade_payables',recoverable_tax_bps:0,payment_terms:[{lag_days:0,share_bps:10000}]}],opening_settlements:[]}
 const compiled=compileOperatingPlan(statement,plan),events=[...compiled.scenario.events,...manual],source={compiler_version:1,plan}
 const revision={status:'saved_inputs',organization_id:org,scenario_id:scenario,revision_id:id(300+n),revision:1,period_id:period,classification_version_id:version,input_sha256:'a'.repeat(64),months:plan.months,title:'Fixture '+n,events,operating_source:source}
 const projection=runProjectionLedger(statement,{id:scenario,organization_id:org,classification_version_id:version,months:plan.months,events})
 return {schema_version:1,revision,projection,operating_source:verifyOperatingPlanLink(statement,source,plan.months,events)}
}
test('quantity, price, cost, expenses and manual effects reconcile exactly',()=>{
 const a=fixture(1,[sale(5)]),b=fixture(2,[sale(5,{quantity:'3',unit_price:'110',unit_cost:'45'})],'12',[{id:id(90),business_date:'2027-01-03',sequence:1,kind:'expense',description:'Manual finance expense',payload:{expense_bucket:'finance_expense',payment_bucket:'cash',net_amount:'3',recoverable_tax:'0',cash_flow:'financing'}}])
 const r=analyzeOperatingVariance(org,[a,b])
 assert.equal(r.summary.effects.quantity,'60.00')
 assert.equal(r.summary.effects.price,'30.00')
 assert.equal(r.summary.effects.unit_cost,'-15.00')
 assert.equal(r.summary.effects.operating_expenses,'-2.00')
 assert.equal(r.summary.effects.nonoperating,'-3.00')
 assert.equal(r.summary.operating_profit_delta,'73.00')
 assert.equal(r.summary.net_profit_delta,'70.00')
 assert.equal(r.coverage.matched,1)
 assert.equal(r.collection_delta.net_sales,'130.00')
 assert.equal(r.collection_delta.collections_in_horizon,'65.00')
 assert.equal(r.months[1].net_profit_delta,'-3.00')
})
test('added, removed and moved rows are not falsely attributed to price or volume',()=>{
 const a=fixture(1,[sale(5),sale(6,{quantity:'1'}),sale(7,{quantity:'1'})]),b=fixture(2,[sale(5,{date:'2027-01-10'}),sale(6,{quantity:'1',revenue_bucket:'commission_revenue',unit_cost:'0'}),sale(8,{quantity:'1'})])
 const r=analyzeOperatingVariance(org,[a,b])
 assert.deepEqual(r.coverage,{matched:0,added:1,removed:1,structural:2,unattributed:0})
 assert.equal(r.summary.effects.structural,'40.00')
 assert.equal(r.summary.effects.new_sales,'60.00')
 assert.equal(r.summary.effects.removed_sales,'-60.00')
 assert.equal(r.months[0].effects.structural,'-80.00')
 assert.equal(r.months[1].effects.structural,'120.00')
 assert.equal(r.summary.operating_profit_delta,'40.00')
 assert.equal(r.summary.effects.price,'0.00')
})
test('half-cent rounding has no unexplained residual, even across quantity and price changes',()=>{
 const a=fixture(1,[sale(5,{quantity:'2.500',unit_price:'100.01',unit_cost:'0'})]),b=fixture(2,[sale(5,{quantity:'2.501',unit_price:'100.02',unit_cost:'0'})])
 const r=analyzeOperatingVariance(org,[a,b])
 assert.equal(r.rows[0].reference.net_sales,'250.03')
 assert.equal(r.rows[0].alternative.net_sales,'250.15')
 assert.equal(r.summary.effects.quantity,'0.10')
 assert.equal(r.summary.effects.price,'0.02')
 assert.equal(r.summary.direct_contribution_delta,'0.12')
})
test('scope, duplicates and absent provenance fail closed',()=>{
 const a=fixture(1,[sale(5)]),b=fixture(2,[sale(5)])
 assert.throws(()=>analyzeOperatingVariance(org,[a,a]),e=>e.code==='DUPLICATE_COMPARISON_REVISION')
 assert.throws(()=>analyzeOperatingVariance(org,[a,{...b,operating_source:null}]),e=>e.code==='VARIANCE_VERIFIED_SOURCES_REQUIRED')
 assert.throws(()=>analyzeOperatingVariance(id(999),[a,b]),e=>e.code==='INVALID_COMPARISON_REVISION')
})

test('a cross-product outside the supported amount domain is explicitly unattributed',()=>{
 const a=fixture(1,[sale(5,{quantity:'1',unit_price:'1000000000000000000000',unit_cost:'0'})])
 const b=fixture(2,[sale(5,{quantity:'999999999999999',unit_price:'0.01',unit_cost:'0'})])
 const r=analyzeOperatingVariance(org,[a,b])
 assert.equal(r.coverage.unattributed,1)
 assert.equal(r.rows[0].reason,'counterfactual_amount_outside_compiler_limits')
 assert.equal(r.summary.effects.quantity,'0.00')
 assert.equal(r.summary.effects.price,'0.00')
 assert.equal(r.summary.effects.unattributed,r.summary.operating_profit_delta)
})
