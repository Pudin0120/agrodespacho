import test from 'node:test'
import assert from 'node:assert/strict'
import {taxonomy} from '../features/financial-intelligence/foundation.mjs'
import {runProjectionLedger} from '../features/financial-intelligence/projection-ledger.mjs'
import {evaluateRiskPolicy,parseRiskParams,validateRiskRules} from '../features/financial-intelligence/risk-policy.mjs'
import {compareRiskPolicies} from '../features/financial-intelligence/risk-comparison.mjs'
const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0'),org=id(1),period=id(2),version=id(3)
const opening=Object.fromEntries(Object.entries(taxonomy).filter(([,c])=>['asset','liability','equity'].includes(c)).map(([k])=>[k,'0.00']))
Object.assign(opening,{cash:'100',trade_payables:'20',contributed_capital:'80'})
const statement={schema_version:1,source:'approved_closed_ledger',organization_id:org,period_id:period,currency_code:'COP',month_start:'2026-11-01',classification:{id:version,organization_id:org,period_id:period,status:'approved'},control:{reconciliation:'reconciled'},projection:{ready:true,classification_version_id:version,opening_month:'2026-12-01',opening_balances:opening}}
const expense=(n,date,amount)=>({id:id(n),business_date:date,sequence:1,kind:'expense',description:'Risk expense',payload:{expense_bucket:'administrative_expense',payment_bucket:'cash',net_amount:amount,recoverable_tax:'0',cash_flow:'operating'}})
const receipt={id:id(13),business_date:'2027-02-01',sequence:1,kind:'sale',description:'Risk recovery',payload:{revenue_bucket:'agricultural_sales',payment_bucket:'cash',net_amount:'100',output_tax:'0'}}
const p=()=>runProjectionLedger(statement,{id:id(4),organization_id:org,classification_version_id:version,months:3,events:[expense(11,'2026-12-10','110'),expense(12,'2027-01-05','10'),receipt]})
test('cash limits detect contiguous breaches and distinguish opening from closing cash',()=>{
 const r=evaluateRiskPolicy(p(),{minimum_cash:'0',funding_gap:'0',negative_close_days:'0'})
 assert.deepEqual(r.months.map(m=>m.status),['breach','breach','breach'])
 assert.equal(r.summary.minimum_cash.longest_breach_run,3)
 assert.equal(r.summary.minimum_cash.first_breach_month,'2026-12-01')
 assert.equal(r.summary.minimum_cash.worst.distance,'-20.00')
 assert.equal(r.months[2].values.negative_close_days.status,'pass')
 assert.equal(r.months[2].values.minimum_cash.status,'breach')
})
test('unavailable ratios are unknown, not passed; breach overrides unknown',()=>{
 const r=evaluateRiskPolicy(p(),{net_margin:'0',minimum_cash:'0'})
 assert.equal(r.months[0].values.net_margin.status,'unknown')
 assert.equal(r.months[0].values.net_margin.reason,'zero_denominator')
 assert.equal(r.summary.net_margin.unknown_months,2)
 assert.equal(r.summary.net_margin.status,'unknown')
 assert.equal(r.months[0].status,'breach')
})
test('exact boundary is inclusive and multiples preserve four decimal places',()=>{
 const r=evaluateRiskPolicy(p(),{current_ratio:'4.0000',net_margin:'100.00'})
 assert.equal(r.months[2].values.current_ratio.value,'4.0000')
 assert.equal(r.months[2].values.current_ratio.status,'pass')
 assert.equal(r.months[2].values.current_ratio.distance,'0.0000')
 assert.equal(r.months[2].values.net_margin.status,'pass')
})
test('explicit policy accepts signed monetary and margin thresholds, rejects malformed rules',()=>{
 assert.deepEqual(validateRiskRules({net_margin:'-10',minimum_cash:'-0.01'}),{minimum_cash:'-0.01',net_margin:'-10.00'})
 assert.throws(()=>validateRiskRules({current_ratio:'-1'}),e=>e.code==='INVALID_RISK_THRESHOLD')
 assert.throws(()=>validateRiskRules({negative_close_days:'31.01'}),e=>e.code==='INVALID_RISK_THRESHOLD')
 assert.throws(()=>validateRiskRules({net_margin:'1.001'}),e=>e.code==='INVALID_RISK_DECIMAL')
 assert.throws(()=>validateRiskRules({missing:'1'}),e=>e.code==='UNKNOWN_RISK_RULE')
 const q=new URLSearchParams({minimum_cash:'0',net_margin:''})
 assert.deepEqual(parseRiskParams(q),{minimum_cash:'0.00'})
 q.append('minimum_cash','1');assert.throws(()=>parseRiskParams(q),e=>e.code==='DUPLICATE_RISK_RULE')
})

function pinned(n,events){
 const scenario=id(100+n)
 return {schema_version:1,revision:{status:'saved_inputs',organization_id:org,scenario_id:scenario,revision_id:id(200+n),revision:1,period_id:period,classification_version_id:version,input_sha256:'a'.repeat(64),months:3,title:'Risk case '+n},projection:runProjectionLedger(statement,{id:scenario,organization_id:org,classification_version_id:version,months:3,events})}
}
test('common risk rules preserve unknowns, paired transitions and worst signed headroom',()=>{
 const a=pinned(1,[expense(11,'2026-12-10','110'),expense(12,'2027-01-05','10'),receipt])
 const b=pinned(2,[receipt])
 const r=compareRiskPolicies(org,[a,b],{minimum_cash:'0',net_margin:'0'})
 assert.equal(r.coverage.scenarios,2)
 assert.deepEqual(r.coverage.scenario_months,{pass:1,breach:3,unknown:2,status:'breach'})
 assert.deepEqual(r.coverage.calendar_months,{pass:0,breach:3,unknown:0,status:'breach'})
 assert.equal(r.coverage.all_scenarios_pass_months,0)
 assert.deepEqual(r.summary.minimum_cash.observations,{pass:3,breach:3,unknown:0})
 assert.equal(r.summary.minimum_cash.some_scenarios_breach_months,3)
 assert.equal(r.summary.minimum_cash.all_scenarios_breach_months,0)
 assert.equal(r.summary.minimum_cash.worst.distance,'-20.00')
 assert.equal(r.summary.minimum_cash.worst.month_start,'2027-01-01')
 assert.deepEqual(r.summary.net_margin.observations,{pass:2,breach:0,unknown:4})
 assert.equal(r.variants[1].reference_transitions.breach_to_unknown,2)
 assert.equal(r.variants[1].reference_transitions.breach_to_pass,1)
 assert.equal(r.variants[1].rule_transitions.minimum_cash.breach_to_pass,3)
 assert.equal(r.variants[1].rule_transitions.net_margin.unknown_to_unknown,2)
})
test('all selected cases with missing ratios remain unknown, no invented worst observation',()=>{
 const a=pinned(1,[]),b=pinned(2,[])
 const r=compareRiskPolicies(org,[a,b],{net_margin:'0'})
 assert.equal(r.coverage.calendar_months.status,'unknown')
 assert.equal(r.summary.net_margin.worst,null)
 assert.equal(r.summary.net_margin.observations.unknown,6)
 assert.equal(r.coverage.all_scenarios_pass_months,0)
 assert.equal(r.variants[1].reference_transitions.unknown_to_unknown,3)
})
test('five scenarios, exact tie order and invalid comparison scope',()=>{
 const cases=[1,2,3,4,5].map(n=>pinned(n,[]))
 const r=compareRiskPolicies(org,cases,{current_ratio:'5.0000'})
 assert.equal(r.coverage.scenario_months.pass,15)
 assert.equal(r.coverage.all_scenarios_pass_months,3)
 assert.equal(r.summary.current_ratio.worst.revision_id,cases[0].revision.revision_id)
 assert.equal(r.summary.current_ratio.worst.distance,'0.0000')
 assert.throws(()=>compareRiskPolicies(org,[cases[0],cases[0]],{minimum_cash:'0'}),e=>e.code==='DUPLICATE_COMPARISON_REVISION')
 assert.throws(()=>compareRiskPolicies(org,cases,{current_ratio:'-1'}),e=>e.code==='INVALID_RISK_THRESHOLD')
})
