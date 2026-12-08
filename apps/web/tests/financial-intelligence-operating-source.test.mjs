import test from 'node:test'
import assert from 'node:assert/strict'
import {taxonomy} from '../features/financial-intelligence/foundation.mjs'
import {compileOperatingPlan} from '../features/financial-intelligence/operating-plan.mjs'
import {verifyOperatingPlanLink} from '../features/financial-intelligence/operating-source.mjs'
const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0'),org=id(1),version=id(2),period=id(3)
function fixture(){
 const opening=Object.fromEntries(Object.entries(taxonomy).filter(([,c])=>['asset','liability','equity'].includes(c)).map(([k])=>[k,'0.00']))
 opening.cash='1000.00';opening.inventory='100.00';opening.contributed_capital='1100.00'
 const statement={schema_version:1,source:'approved_closed_ledger',organization_id:org,period_id:period,currency_code:'COP',month_start:'2026-11-01',classification:{id:version,organization_id:org,period_id:period,status:'approved'},control:{reconciliation:'reconciled'},projection:{ready:true,classification_version_id:version,opening_month:'2026-12-01',opening_balances:opening}}
 const plan={id:id(4),organization_id:org,classification_version_id:version,months:1,sales:[{id:id(5),label:'Venta prevista',date:'2026-12-20',quantity:'1',unit_price:'100',unit_cost:'50',revenue_bucket:'agricultural_sales',output_tax_bps:0,collection_terms:[{lag_days:0,share_bps:5000},{lag_days:30,share_bps:5000}]}],purchases:[],expenses:[],opening_settlements:[]}
 const source={compiler_version:1,plan},events=compileOperatingPlan(statement,plan).scenario.events
 return {statement,source,events}
}
const code=c=>e=>e?.code===c
test('source recompilation verifies exact generated events regardless of JSON key order',()=>{
 const {statement,source,events}=fixture()
 const reordered=events.map(e=>Object.fromEntries(Object.entries(e).reverse()))
 const r=verifyOperatingPlanLink(statement,source,1,reordered.reverse())
 assert.equal(r.generated_event_ids.length,3)
 assert.equal(r.manual_event_ids.length,0);assert.equal(r.scope,'generated_events_only')
 assert.equal(r.scheduled_after_horizon[0].amount,'50.00')
})
test('manual additions are separately identified and do not pretend to be generated',()=>{
 const {statement,source,events}=fixture()
 const extra={id:id(90),business_date:'2026-12-01',sequence:1,kind:'capital_contribution',description:'Aporte adicional',payload:{amount:'20.00'}}
 const r=verifyOperatingPlanLink(statement,source,1,[...events,extra])
 assert.deepEqual(r.manual_event_ids,[extra.id]);assert.equal(r.generated_event_ids.length,3)
})
test('removed, edited or substituted generated events fail closed',()=>{
 const {statement,source,events}=fixture()
 assert.throws(()=>verifyOperatingPlanLink(statement,source,1,events.slice(1)),code('OPERATING_SOURCE_EVENT_MISMATCH'))
 assert.throws(()=>verifyOperatingPlanLink(statement,source,1,events.map((e,i)=>i===0?{...e,description:'Changed description'}:e)),code('OPERATING_SOURCE_EVENT_MISMATCH'))
 assert.throws(()=>verifyOperatingPlanLink(statement,source,1,events.map((e,i)=>i===0?{...e,id:id(90)}:e)),code('OPERATING_SOURCE_EVENT_MISMATCH'))
 assert.throws(()=>verifyOperatingPlanLink(statement,source,1,[...events,events[0]]),code('DUPLICATE_PROJECTED_EVENT'))
})
test('compiler version, tenant, baseline and horizon must remain pinned',()=>{
 const {statement,source,events}=fixture()
 assert.throws(()=>verifyOperatingPlanLink(statement,{...source,compiler_version:2},1,events),code('UNSUPPORTED_OPERATING_COMPILER'))
 assert.throws(()=>verifyOperatingPlanLink(statement,source,2,events),code('OPERATING_SOURCE_SCOPE_MISMATCH'))
 assert.throws(()=>verifyOperatingPlanLink(statement,{...source,plan:{...source.plan,organization_id:id(99)}},1,events),code('OPERATING_SOURCE_SCOPE_MISMATCH'))
 assert.throws(()=>verifyOperatingPlanLink(statement,{...source,plan:{...source.plan,classification_version_id:id(99)}},1,events),code('OPERATING_SOURCE_SCOPE_MISMATCH'))
})
test('changing original assumptions without recompiling movements cannot silently pass',()=>{
 const {statement,source,events}=fixture()
 source.plan.sales[0].unit_price='110'
 assert.throws(()=>verifyOperatingPlanLink(statement,source,1,events),code('OPERATING_SOURCE_EVENT_MISMATCH'))
})
