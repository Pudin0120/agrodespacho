import test from 'node:test'
import assert from 'node:assert/strict'
import {taxonomy} from '../features/financial-intelligence/foundation.mjs'
import {runProjectionLedger} from '../features/financial-intelligence/projection-ledger.mjs'
import {compileOperatingPlan} from '../features/financial-intelligence/operating-plan.mjs'
import {analyzeBreakEven,parseBreakEvenTarget} from '../features/financial-intelligence/break-even.mjs'
import {findPriceThreshold,parsePriceThresholdParams} from '../features/financial-intelligence/price-threshold.mjs'
const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0'),org=id(1),period=id(2),version=id(3)
const balances=Object.fromEntries(Object.entries(taxonomy).filter(([,c])=>['asset','liability','equity'].includes(c)).map(([k])=>[k,'0.00']))
Object.assign(balances,{cash:'1000',inventory:'500',contributed_capital:'1500'})
const statement={schema_version:1,source:'approved_closed_ledger',organization_id:org,period_id:period,currency_code:'COP',month_start:'2026-11-01',classification:{id:version,organization_id:org,period_id:period,status:'approved'},control:{reconciliation:'reconciled'},projection:{ready:true,classification_version_id:version,opening_month:'2026-12-01',opening_balances:balances}}
const terms=[{lag_days:60,share_bps:10000}]
function fixture(patch={}){
 const plan={id:id(4),organization_id:org,classification_version_id:version,months:2,sales:[{id:id(5),label:'Venta papa',date:'2026-12-20',quantity:'2',unit_price:'100',unit_cost:'40',revenue_bucket:'agricultural_sales',output_tax_bps:0,collection_terms:terms}],purchases:[],expenses:[{id:id(6),label:'Gasto fijo',date:'2026-12-21',amount:'10',expense_bucket:'administrative_expense',payable_bucket:'trade_payables',recoverable_tax_bps:0,payment_terms:[{lag_days:0,share_bps:10000}]}],opening_settlements:[],...patch}
 const compiled=compileOperatingPlan(statement,plan),revision={status:'saved_inputs',organization_id:org,scenario_id:id(7),revision_id:id(8),revision:1,period_id:period,classification_version_id:version,input_sha256:'a'.repeat(64),months:plan.months,title:'Break even',events:compiled.scenario.events,operating_source:{compiler_version:1,plan}}
 const projection=runProjectionLedger(statement,{id:id(7),organization_id:org,classification_version_id:version,months:plan.months,events:revision.events})
 return {plan,replay:{schema_version:1,revision,projection}}
}
test('cost-volume profit uses exact rounded-up break-even sales, not cash receipts',()=>{
 const {replay}=fixture(),r=analyzeBreakEven(replay.projection,'20')
 assert.equal(r.months[0].break_even_revenue,'16.67')
 assert.equal(r.months[0].target_revenue,'50.00')
 assert.equal(r.months[0].safety_margin,'183.33')
 assert.equal(r.months[0].contribution_margin_percent,'60.00')
 assert.equal(r.months[1].status,'unavailable')
 assert.equal(r.summary.target_revenue,'83.34')
 assert.equal(r.summary.target_operating_profit,'40.00')
 assert.equal(r.summary.operating_profit,'110.00')
 assert.equal(replay.projection.summary.cash_flow.closing_cash,'990.00')
})
test('no positive contribution does not produce a misleading threshold',()=>{
 const {plan}=fixture(),{replay}=fixture({sales:[{...plan.sales[0],unit_cost:'100'}]})
 const r=analyzeBreakEven(replay.projection)
 assert.equal(r.summary.reason,'nonpositive_contribution_margin')
 assert.equal(r.summary.break_even_revenue,null)
 assert.throws(()=>parseBreakEvenTarget('-1'),e=>e.code==='INVALID_BREAK_EVEN_TARGET')
})
test('price floor finds smallest bps including row rounding and verifies actual replay',()=>{
 const {replay}=fixture(),r=findPriceThreshold(statement,replay,'0')
 assert.equal(r.status,'threshold_verified')
 assert.equal(r.threshold_bps,-5500)
 assert.equal(r.predecessor.bps,-5501)
 assert.equal(r.predecessor.operating_profit,'-0.02')
 assert.equal(r.candidate.operating_profit,'0.00')
 assert.equal(r.candidate.operating_revenue,'90.00')
 assert.equal(r.candidate.closing_cash,'990.00')
 assert.equal(r.candidate.closing_receivables,'90.00')
 assert.equal(r.required_revenue,'90.00')
 assert.ok(r.evaluations<60)
})
test('target not attainable within explicit bound, no sales, manual events',()=>{
 const {replay,plan}=fixture()
 assert.equal(findPriceThreshold(statement,replay,'600').status,'target_unreachable')
 const empty=fixture({sales:[]})
 assert.equal(findPriceThreshold(statement,empty.replay,'0').status,'no_sales')
 const altered={...replay,revision:{...replay.revision,events:[...replay.revision.events,{id:id(90),business_date:'2026-12-01',sequence:1,kind:'capital_contribution',description:'Extra funds',payload:{amount:'1'}}]}}
 assert.throws(()=>findPriceThreshold(statement,altered,'0'),e=>e.code==='PRICE_THRESHOLD_MANUAL_EVENTS_UNSUPPORTED')
 assert.equal(plan.sales[0].unit_price,'100')
})
test('price domain handles rounding plateaus and lower bound',()=>{
 const {plan}=fixture(),{replay}=fixture({sales:[{...plan.sales[0],quantity:'1',unit_price:'0.01',unit_cost:'0'}],expenses:[]})
 const r=findPriceThreshold(statement,replay,'0')
 assert.equal(r.status,'target_met_at_lower_bound')
 assert.equal(r.threshold_bps,-5000)
 assert.equal(r.candidate.operating_profit,'0.01')
 assert.equal(r.predecessor,null)
 const q=new URLSearchParams({target_profit:'0'})
 assert.deepEqual(parsePriceThresholdParams(q),{target_profit:'0.00'})
 q.append('target_profit','1');assert.throws(()=>parsePriceThresholdParams(q),e=>e.code==='INVALID_PRICE_THRESHOLD_INPUT')
})
