import test from 'node:test'
import assert from 'node:assert/strict'
import {taxonomy} from '../features/financial-intelligence/foundation.mjs'
import {buildDispatchDrafts} from '../features/financial-intelligence/dispatch-plan-template.mjs'
import {buildDraftPlan} from '../features/financial-intelligence/operating-plan-editor.mjs'
import {compileOperatingPlan} from '../features/financial-intelligence/operating-plan.mjs'
import {buildDirectCostEvent} from '../features/financial-intelligence/direct-cost-event.mjs'
import {runProjectionLedger} from '../features/financial-intelligence/projection-ledger.mjs'
import {verifyOperatingPlanLink} from '../features/financial-intelligence/operating-source.mjs'
import {analyzeAgriculturalPlanBridge} from '../features/financial-intelligence/agricultural-plan-bridge.mjs'
import {analyzeOperatingMaturities} from '../features/financial-intelligence/operating-maturities.mjs'
const id=n=>'abcdef00-0000-4000-8000-'+String(n).padStart(12,'0')
const org=id(11),version=id(12),period=id(13),scenario=id(14),opening='2026-12-01',end='2027-01-01'
function fixture(){
 const balances=Object.fromEntries(Object.entries(taxonomy).filter(([,c])=>['asset','liability','equity'].includes(c)).map(([k])=>[k,'0.00']))
 Object.assign(balances,{cash:'1000.00',trade_receivables:'100.00',inventory:'500.00',trade_payables:'200.00',contributed_capital:'1400.00'})
 const statement={schema_version:1,source:'approved_closed_ledger',organization_id:org,period_id:period,currency_code:'COP',month_start:'2026-11-01',classification:{id:version,organization_id:org,period_id:period,status:'approved'},control:{reconciliation:'reconciled'},projection:{ready:true,classification_version_id:version,opening_month:opening,opening_balances:balances}}
 const input={label:'Papa',purchase_date:'2026-12-10',sale_date:'2026-12-20',purchased_kg:'4',sold_kg:'2.5',purchase_price_per_kg:'50.01',sale_price_per_kg:'100.01',purchase_tax_percent:'19',sale_tax_percent:'19',purchase_payable:'producer_payables',payment_days:'0',collection_days:'30',freight_estimate:'10',unloading_estimate:'5',other_direct_estimate:'0'}
 const built=buildDispatchDrafts(input,opening,end,[id(101),id(102)]),plan=buildDraftPlan(org,version,scenario,1,built.drafts)
 plan.opening_settlements=[{id:id(103),label:'Cartera inicial',date:opening,bucket:'trade_receivables',amount:'75.50'},{id:id(104),label:'Pago anterior',date:'2027-01-15',bucket:'trade_payables',amount:'120.00'}]
 const compiled=compileOperatingPlan(statement,plan)
 const manual=buildDirectCostEvent({label:'Flete',date:opening,bucket:'direct_logistics_cost',counterpart:'cash',net:'15.00',tax:'0'},opening,end,compiled.scenario.events,id(150))
 const events=[...compiled.scenario.events,manual],source={compiler_version:1,plan}
 const projection=runProjectionLedger(statement,{...compiled.scenario,events})
 const verified=verifyOperatingPlanLink(statement,source,1,events)
 return {preview:built.preview,replay:{schema_version:1,engine_version:1,revision:{status:'saved_inputs',organization_id:org,period_id:period,classification_version_id:version,scenario_id:scenario,revision_id:id(15),input_sha256:'a'.repeat(64),months:1,operating_source:source,events},projection,operating_source:verified}}
}
test('agricultural template, verified maturities and independent freight reconcile exactly',()=>{
 const {preview,replay}=fixture(),b=analyzeAgriculturalPlanBridge(replay)
 assert.equal(preview.purchase_net,'200.04');assert.equal(preview.sale_net,'250.03');assert.equal(preview.goods_cost,'125.03')
 assert.equal(b.summary.inventory.closing,'575.01');assert.equal(b.summary.contribution.total,'110.00')
 assert.equal(b.summary.cash.manual_net,'-15.00');assert.equal(b.summary.cash.opening_collections,'75.50')
 assert.equal(b.summary.after_horizon.collections,'297.54');assert.equal(b.summary.after_horizon.payments,'120.00')
 assert.equal(b.opening_settlements_outside_origin_months.payments,'120.00')
 assert.equal(b.summary.cash.closing,replay.projection.summary.cash_flow.closing_cash)
 assert.equal(b.purchases[0].net,'200.04');assert.equal(b.purchases[0].gross,'238.05');assert.equal(b.purchases[0].paid,'238.05')
 assert.equal(b.purchases[0].after_horizon,'0.00')
})
test('modified maturity amount is rejected before economics are exposed',()=>{
 const {replay}=fixture()
 replay.operating_source.scheduled_after_horizon[0].amount='1.00'
 assert.throws(()=>analyzeOperatingMaturities(replay),e=>e?.code==='MATURITY_DUE_MISMATCH')
 assert.throws(()=>analyzeAgriculturalPlanBridge(replay),e=>e?.code==='MATURITY_DUE_MISMATCH')
})
test('manual inventory adjustment cannot be silently attributed to generated purchases',()=>{
 const {replay}=fixture()
 const manual=replay.projection.vouchers.find(v=>v.kind==='manual')
 manual.lines[0].bucket='inventory'
 assert.throws(()=>analyzeAgriculturalPlanBridge(replay))
})
