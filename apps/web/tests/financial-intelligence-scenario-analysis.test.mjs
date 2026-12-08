import test from 'node:test'
import assert from 'node:assert/strict'
import {taxonomy} from '../features/financial-intelligence/foundation.mjs'
import {runProjectionLedger} from '../features/financial-intelligence/projection-ledger.mjs'
import {compileOperatingPlan} from '../features/financial-intelligence/operating-plan.mjs'
import {compareScenarioRevisions,parseRevisionRefs} from '../features/financial-intelligence/scenario-comparison.mjs'
import {runOperatingSensitivity,applyOperatingStress,zeroStress,parseStressParams} from '../features/financial-intelligence/operating-sensitivity.mjs'
import {analyzeDecisionFrontier,validateFrontierMetrics} from '../features/financial-intelligence/decision-frontier.mjs'
import {analyzeConstrainedFrontier} from '../features/financial-intelligence/constrained-frontier.mjs'
import {analyzeWeightedScenarios,parseWeightedScenarioParams} from '../features/financial-intelligence/weighted-scenarios.mjs'
import {discreteMoneyDistribution,probabilityBounds} from '../features/financial-intelligence/discrete-distribution.mjs'
const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0'),org=id(1),period=id(2),version=id(3)
function baseline(){
 const balances=Object.fromEntries(Object.entries(taxonomy).filter(([,c])=>['asset','liability','equity'].includes(c)).map(([k])=>[k,'0.00']))
 Object.assign(balances,{cash:'1000',inventory:'500',contributed_capital:'1500'})
 return {schema_version:1,source:'approved_closed_ledger',organization_id:org,period_id:period,currency_code:'COP',month_start:'2026-11-01',classification:{id:version,organization_id:org,period_id:period,status:'approved'},control:{reconciliation:'reconciled'},projection:{ready:true,classification_version_id:version,opening_month:'2026-12-01',opening_balances:balances}}
}
const terms=[{lag_days:0,share_bps:5000},{lag_days:30,share_bps:5000}]
function fixture(n,unit='100'){
 const statement=baseline(),plan={id:id(4+n),organization_id:org,classification_version_id:version,months:2,sales:[{id:id(40),label:'Venta de papa',date:'2026-12-20',quantity:'2',unit_price:unit,unit_cost:'40',revenue_bucket:'agricultural_sales',output_tax_bps:0,collection_terms:terms}],purchases:[],expenses:[{id:id(41),label:'Gasto fijo',date:'2026-12-21',amount:'10',expense_bucket:'administrative_expense',payable_bucket:'trade_payables',recoverable_tax_bps:0,payment_terms:[{lag_days:0,share_bps:10000}]}],opening_settlements:[]}
 const events=compileOperatingPlan(statement,plan).scenario.events,scenario=id(10+n),revision={status:'saved_inputs',organization_id:org,scenario_id:scenario,revision_id:id(20+n),revision:1,period_id:period,classification_version_id:version,input_sha256:'a'.repeat(64),months:2,title:'Plan '+n,events,operating_source:{compiler_version:1,plan}}
 return {statement,plan,replay:{schema_version:1,revision,projection:runProjectionLedger(statement,{id:scenario,organization_id:org,classification_version_id:version,months:2,events})}}
}
test('comparison fixes scope and differentiates horizon flows from closing balances',()=>{
 const a=fixture(1),b=fixture(2,'110'),r=compareScenarioRevisions(org,[a.replay,b.replay]),v=r.variants[1]
 assert.equal(v.horizon.net_profit.delta,'20.00')
 assert.equal(v.horizon.closing_cash.delta,'20.00')
 assert.equal(v.horizon.total_assets.reference,'1610.00')
 assert.equal(v.months[0].metrics.closing_cash.delta,'10.00')
 assert.equal(v.months[1].metrics.closing_cash.delta,'20.00')
 assert.equal(v.horizon.minimum_cash.delta,'0.00')
 assert.equal(r.reference_revision_id,a.replay.revision.revision_id)
 assert.throws(()=>compareScenarioRevisions(org,[a.replay,a.replay]),e=>e.code==='DUPLICATE_COMPARISON_REVISION')
 assert.throws(()=>compareScenarioRevisions(org,[a.replay,{...b.replay,revision:{...b.replay.revision,organization_id:id(99)}}]),e=>e.code==='INVALID_COMPARISON_REVISION')
})
test('reference list rejects ambiguous or duplicate revisions',()=>{
 const a=id(1)+':'+id(2),b=id(1)+':'+id(3)
 assert.equal(parseRevisionRefs([a,b]).length,2)
 assert.throws(()=>parseRevisionRefs([a,a]),e=>e.code==='INVALID_COMPARISON_REFS')
})
test('stress recomputes quantity, price, cost, cash and maturities; isolates each driver',()=>{
 const {statement,replay,plan}=fixture(1)
 const s={...zeroStress,sales_price_bps:-1000,sales_quantity_bps:-2000,collection_delay_days:60}
 const result=runOperatingSensitivity(statement,replay,s),combined=result.variants[0]
 assert.equal(result.base.net_profit,'110.00')
 assert.equal(combined.result.operating_revenue,'144.00')
 assert.equal(combined.result.net_profit,'70.00')
 assert.equal(combined.result.closing_cash,'990.00')
 assert.equal(combined.result.collections_after_horizon,'144.00')
 assert.equal(combined.delta.net_profit,'-40.00')
 assert.equal(result.variants.length,4)
 assert.equal(result.variants.find(x=>x.key==='collection_delay_days').result.net_profit,'110.00')
 assert.equal(plan.sales[0].unit_price,'100')
 assert.equal(plan.sales[0].quantity,'2')
})
test('zero stress reproduces baseline and invalid maturity is explicit',()=>{
 const {statement,replay,plan}=fixture(1),r=runOperatingSensitivity(statement,replay,zeroStress)
 assert.equal(r.variants[0].delta.net_profit,'0.00')
 assert.deepEqual(r.variants[0].result,r.base)
 assert.throws(()=>applyOperatingStress({...plan,sales:[{...plan.sales[0],collection_terms:[{lag_days:730,share_bps:10000}]}]},{...zeroStress,collection_delay_days:1}),e=>e.code==='STRESS_MATURITY_OUT_OF_RANGE')
 const q=new URLSearchParams(Object.entries(zeroStress).map(([k,v])=>[k,String(v)]))
 assert.deepEqual(parseStressParams(q),zeroStress)
 q.append('sales_price_bps','1');assert.throws(()=>parseStressParams(q),e=>e.code==='INVALID_STRESS_VALUE')
})
test('manual events may not silently disappear during sensitivity analysis',()=>{
 const {statement,replay}=fixture(1)
 const r={...replay,revision:{...replay.revision,events:[...replay.revision.events,{id:id(99),business_date:'2026-12-01',sequence:1,kind:'capital_contribution',description:'Funding',payload:{amount:'1.00'}}]}}
 assert.throws(()=>runOperatingSensitivity(statement,r,zeroStress),e=>e.code==='STRESS_MANUAL_EVENTS_UNSUPPORTED')
})

test('frontier identifies dominance, ties and metric-wise bounds without scoring',()=>{
 const a=fixture(1),b=fixture(2,'110'),c=fixture(3,'110')
 const comparison=compareScenarioRevisions(org,[a.replay,b.replay,c.replay])
 const r=analyzeDecisionFrontier(comparison,['net_profit','closing_cash','funding_gap'])
 assert.deepEqual(r.frontier_revision_ids,[b.replay.revision.revision_id,c.replay.revision.revision_id])
 assert.equal(r.variants[0].status,'dominated')
 assert.equal(r.variants[0].metrics.net_profit.shortfall_from_best,'20.00')
 assert.equal(r.bounds.net_profit.range,'20.00')
 assert.deepEqual(r.variants[1].equal_to,[c.replay.revision.revision_id])
 assert.equal(r.pairs[2].relation,'equal')
})
test('debt and liquidity tradeoffs remain non-dominated, no aggregate rank',()=>{
 const a=fixture(1),b=fixture(2)
 const event={id:id(99),business_date:'2026-12-01',sequence:1,kind:'loan_draw',description:'Extra loan',payload:{debt_bucket:'long_term_debt',amount:'100'}}
 b.replay.projection=runProjectionLedger(b.statement,{id:b.replay.revision.scenario_id,organization_id:org,classification_version_id:version,months:2,events:[...b.replay.revision.events,event]})
 const r=analyzeDecisionFrontier(compareScenarioRevisions(org,[a.replay,b.replay]),['closing_cash','total_liabilities'])
 assert.equal(r.pairs[0].relation,'tradeoff')
 assert.equal(r.frontier_revision_ids.length,2)
 assert.equal(r.variants[0].metrics.closing_cash.shortfall_from_best,'100.00')
 assert.equal(r.variants[1].metrics.total_liabilities.shortfall_from_best,'100.00')
})
test('frontier rejects duplicates, unknown metrics and inconsistent comparisons',()=>{
 assert.throws(()=>validateFrontierMetrics(['net_profit','net_profit']),e=>e.code==='INVALID_FRONTIER_METRICS')
 assert.throws(()=>validateFrontierMetrics(['net_profit','made_up']),e=>e.code==='INVALID_FRONTIER_METRICS')
 const c=compareScenarioRevisions(org,[fixture(1).replay,fixture(2).replay])
 c.variants[1].horizon.net_profit.delta='1.00'
 assert.throws(()=>analyzeDecisionFrontier(c,['net_profit','closing_cash']),e=>e.code==='FRONTIER_VALUE_RECONCILIATION_FAILED')
})

test('constrained frontier recomputes dominance after excluding a more profitable case',()=>{
 const a=fixture(1),b=fixture(2,'110')
 const e={id:id(90),business_date:'2026-12-01',sequence:1,kind:'loan_draw',description:'Debt',payload:{debt_bucket:'short_term_debt',amount:'100'}}
 b.replay.projection=runProjectionLedger(b.statement,{id:b.replay.revision.scenario_id,organization_id:org,classification_version_id:version,months:2,events:[...b.replay.revision.events,e]})
 const r=analyzeConstrainedFrontier(org,[a.replay,b.replay],['net_profit','closing_cash'],{working_capital:'0',liabilities_to_assets:'0'})
 assert.deepEqual(r.unconstrained_frontier_revision_ids,[b.replay.revision.revision_id])
 assert.deepEqual(r.frontier_revision_ids,[a.replay.revision.revision_id])
 assert.equal(r.variants[0].status,'dominated')
 assert.equal(r.variants[0].constrained_status,'non_dominated')
 assert.equal(r.variants[1].constrained_status,'excluded')
 assert.deepEqual(r.variants[1].breached_rules,['liabilities_to_assets'])
 assert.equal(r.coverage.admissible,1)
 assert.equal(r.eligible_pairs.length,0)
 assert.equal(r.eligible_bounds.net_profit.minimum,'110.00')
})
test('unknown risk observations are never treated as feasible, including empty frontier',()=>{
 const a=fixture(1),b=fixture(2,'110')
 const r=analyzeConstrainedFrontier(org,[a.replay,b.replay],['net_profit','closing_cash'],{net_margin:'0'})
 assert.equal(r.coverage.admissible,0)
 assert.deepEqual(r.frontier_revision_ids,[])
 assert.equal(r.eligible_bounds.net_profit,null)
 assert.ok(r.variants.every(v=>v.exclusion_reasons.includes('risk_data_unknown')))
})
test('explicit cash deficit excludes a profitable scenario even without selecting funding_gap',()=>{
 const a=fixture(1),b=fixture(2,'110')
 const e={id:id(91),business_date:'2026-12-01',sequence:1,kind:'dividend',description:'Large distribution',payload:{amount:'1500'}}
 b.replay.projection=runProjectionLedger(b.statement,{id:b.replay.revision.scenario_id,organization_id:org,classification_version_id:version,months:2,events:[...b.replay.revision.events,e]})
 const r=analyzeConstrainedFrontier(org,[a.replay,b.replay],['net_profit','closing_cash'],{minimum_cash:'-1000'})
 assert.equal(r.variants[1].risk_coverage.status,'pass')
 assert.ok(r.variants[1].exclusion_reasons.includes('cash_shortfall'))
 assert.deepEqual(r.frontier_revision_ids,[a.replay.revision.revision_id])
})

test('weighted scenario distribution preserves path events and unknown risk bounds',()=>{
 const a=fixture(1),b=fixture(2,'110')
 const r=analyzeWeightedScenarios(org,[a.replay,b.replay],{weights:[2500,7500],rules:{net_margin:'0',minimum_cash:'0'}})
 assert.equal(r.distributions.net_profit.expected,'125.00')
 assert.equal(r.distributions.net_profit.p05,'110.00')
 assert.equal(r.distributions.net_profit.p50,'130.00')
 assert.equal(r.events.any_risk_breach.exact_bps,null)
 assert.equal(r.events.any_risk_breach.upper_bps,10000)
 assert.equal(r.events.any_risk_breach.lower_bps,0)
 assert.equal(r.months[0].risk_breach.exact_bps,0)
 assert.equal(r.months[1].risk_breach.unknown_bps,10000)
 assert.equal(r.events.cash_shortfall.exact_bps,0)
})
test('weighted path breach is counted once even if it persists over months',()=>{
 const a=fixture(1),b=fixture(2,'110')
 const r=analyzeWeightedScenarios(org,[a.replay,b.replay],{weights:[4000,6000],rules:{minimum_cash:'1001'}})
 assert.equal(r.events.any_risk_breach.exact_bps,10000)
 assert.equal(r.months[0].risk_breach.exact_bps,10000)
 assert.equal(r.rule_events.minimum_cash.exact_bps,10000)
 const q=new URLSearchParams({minimum_cash:'0'})
 for(const f of [a,b])q.append('ref',f.replay.revision.scenario_id+':'+f.replay.revision.revision_id)
 q.append('weight','4000');q.append('weight','6000')
 assert.deepEqual(parseWeightedScenarioParams(q).weights,[4000,6000])
 q.append('weight','0');assert.throws(()=>parseWeightedScenarioParams(q),e=>e.code==='INVALID_SCENARIO_WEIGHTS')
})
test('shared distribution handles signed rounding, exact tail mass and zero-weight extremes',()=>{
 const d=discreteMoneyDistribution([{amount:'-0.01',weight_bps:5000},{amount:'0',weight_bps:5000},{amount:'999',weight_bps:0}])
 assert.equal(d.expected,'-0.01')
 assert.equal(d.maximum,'0.00')
 assert.equal(d.p50,'-0.01')
 assert.equal(d.lower_tail_mean_5_percent,'-0.01')
 assert.equal(d.upper_tail_mean_5_percent,'0.00')
 assert.throws(()=>probabilityBounds(9000,1001),e=>e.code==='INVALID_PROBABILITY_MASS')
 assert.throws(()=>discreteMoneyDistribution([{amount:'1',weight_bps:9999}]),e=>e.code==='INVALID_PROBABILITY_MASS')
})
