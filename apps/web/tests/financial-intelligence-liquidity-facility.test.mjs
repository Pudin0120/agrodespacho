import test from 'node:test'
import assert from 'node:assert/strict'
import {taxonomy} from '../features/financial-intelligence/foundation.mjs'
import {runProjectionLedger} from '../features/financial-intelligence/projection-ledger.mjs'
import {simulateLiquidityFacility,sizeLiquidityFacility,validateFacility,parseFacilityParams} from '../features/financial-intelligence/liquidity-facility.mjs'
import {sizeCommonFacility} from '../features/financial-intelligence/common-facility.mjs'
const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0'),org=id(1),period=id(2),version=id(3)
const balance=Object.fromEntries(Object.entries(taxonomy).filter(([,c])=>['asset','liability','equity'].includes(c)).map(([k])=>[k,'0.00']))
balance.cash='100.00';balance.contributed_capital='100.00'
const statement={schema_version:1,source:'approved_closed_ledger',organization_id:org,period_id:period,currency_code:'COP',month_start:'2028-01-01',classification:{id:version,organization_id:org,period_id:period,status:'approved'},control:{reconciliation:'reconciled'},projection:{ready:true,classification_version_id:version,opening_month:'2028-02-01',opening_balances:balance}}
const expense={id:id(10),business_date:'2028-02-01',sequence:1,kind:'expense',description:'Operating expense',payload:{expense_bucket:'administrative_expense',payment_bucket:'cash',net_amount:'150',recoverable_tax:'0',cash_flow:'operating'}}
const sale={id:id(11),business_date:'2028-02-03',sequence:1,kind:'sale',description:'Operating receipt',payload:{revenue_bucket:'agricultural_sales',payment_bucket:'cash',net_amount:'100',output_tax:'0'}}
const run=(events=[expense,sale],months=1)=>runProjectionLedger(statement,{id:id(4),organization_id:org,classification_version_id:version,months,events})
const policy={reserve:'20',credit_limit:'100',annual_rate_bps:3650,repay_surplus:true}
const simulate=(patch={},events,months)=>simulateLiquidityFacility(run(events,months),{...policy,...patch})
test('draw before outflow, repay from surplus and accrue daily peak interest exactly',()=>{
 const r=simulate()
 assert.equal(r.summary.status,'reserve_maintained')
 assert.equal(r.summary.total_draws,'70.00')
 assert.equal(r.summary.total_repayments,'70.00')
 assert.equal(r.summary.total_interest,'0.21')
 assert.equal(r.summary.closing_cash,'49.79')
 assert.equal(r.summary.closing_principal,'0.00')
 assert.equal(r.summary.peak_principal,'70.00')
 assert.equal(r.days[0].minimum_cash,'20.00')
 assert.equal(r.days[2].repayments,'70.00')
 assert.equal(r.days.at(-1).interest_paid,'0.21')
 assert.equal(r.summary.calendar_days,29)
 assert.equal(r.baseline.maximum_reserve_gap,'70.00')
})
test('capped facility shows uncovered gaps rather than unlimited funding',()=>{
 const r=simulate({credit_limit:'40',annual_rate_bps:0})
 assert.equal(r.summary.status,'uncovered_cash_shortfall')
 assert.equal(r.summary.peak_principal,'40.00')
 assert.equal(r.summary.maximum_reserve_gap,'30.00')
 assert.equal(r.summary.maximum_funding_gap,'10.00')
 assert.equal(r.summary.breach_days,3)
 assert.equal(r.days[0].first_breach_event_id,expense.id)
 assert.equal(r.summary.closing_cash,'50.00')
})
test('zero cap reproduces original trajectory without interest',()=>{
 const r=simulate({credit_limit:'0',annual_rate_bps:20000})
 assert.equal(r.summary.total_interest,'0.00')
 assert.equal(r.summary.closing_cash,r.baseline.closing_cash)
 assert.equal(r.summary.minimum_cash,r.baseline.minimum_cash)
 assert.equal(r.summary.maximum_reserve_gap,r.baseline.maximum_reserve_gap)
})
test('no automatic repayment retains incremental debt and charges through horizon',()=>{
 const r=simulate({repay_surplus:false})
 assert.equal(r.summary.total_draws,'70.00')
 assert.equal(r.summary.total_repayments,'0.00')
 assert.equal(r.summary.total_interest,'2.03')
 assert.equal(r.summary.closing_cash,'117.97')
 assert.equal(r.summary.closing_principal,'70.00')
})
test('interest at month end can consume remaining limit without inventing funds',()=>{
 const r=simulate({credit_limit:'70'},[expense])
 assert.equal(r.summary.total_interest,'2.03')
 assert.equal(r.summary.closing_cash,'17.97')
 assert.equal(r.summary.status,'uncovered_reserve_gap')
 assert.equal(r.days.at(-1).first_breach_phase,'interest')
 assert.equal(r.summary.closing_principal,'70.00')
})
test('initial reserve and intraday obligations use deterministic sequence; source unchanged',()=>{
 const p=run([expense,{...sale,business_date:expense.business_date,sequence:2}])
 const original=JSON.stringify(p),r=simulateLiquidityFacility(p,{...policy,reserve:'120',credit_limit:'200'})
 assert.equal(r.days[0].peak_principal,'170.00')
 assert.equal(r.days[0].minimum_cash,'120.00')
 assert.equal(r.summary.total_interest,'2.13')
 assert.equal(JSON.stringify(p),original)
})
test('invalid or duplicate parameters and tampered projection fail closed',()=>{
 assert.throws(()=>validateFacility({...policy,credit_limit:'-1'}),e=>e.code==='INVALID_FACILITY_AMOUNT')
 assert.throws(()=>validateFacility({...policy,annual_rate_bps:20001}),e=>e.code==='INVALID_FACILITY_POLICY')
 const q=new URLSearchParams({reserve:'20',credit_limit:'100',annual_rate_bps:'3650',repay_surplus:'true'})
 assert.deepEqual(parseFacilityParams(q),validateFacility(policy))
 q.append('reserve','10');assert.throws(()=>parseFacilityParams(q),e=>e.code==='INVALID_FACILITY_INPUT')
 const p=run();p.vouchers[0].cash_effect='1.00';assert.throws(()=>simulateLiquidityFacility(p,policy),e=>e.code==='LIQUIDITY_RECONCILIATION_FAILED')
})

test('dimensioning verifies the smallest cent and identical trajectory at the feasible peak',()=>{
 const r=sizeLiquidityFacility(run(),policy)
 assert.equal(r.status,'minimum_verified')
 assert.equal(r.minimum_limit,'70.00')
 assert.equal(r.predecessor.credit_limit,'69.99')
 assert.equal(r.predecessor.maximum_reserve_gap,'0.01')
 assert.equal(r.minimum_result.summary.total_interest,'0.21')
 assert.equal(r.minimum_result.summary.closing_cash,'49.79')
 assert.equal(r.evaluations,3)
})
test('dimensioning includes financing of accrued interest and refuses infeasible ceiling',()=>{
 const p=run([expense])
 const r=sizeLiquidityFacility(p,{...policy,credit_limit:'100'})
 assert.equal(r.minimum_limit,'72.03')
 assert.equal(r.minimum_result.summary.closing_cash,'20.00')
 assert.equal(r.predecessor.maximum_reserve_gap,'0.01')
 const impossible=sizeLiquidityFacility(p,{...policy,credit_limit:'70'})
 assert.equal(impossible.status,'ceiling_insufficient')
 assert.equal(impossible.minimum_limit,null)
 assert.equal(impossible.ceiling_result.summary.maximum_reserve_gap,'2.03')
})
test('no required facility is a verified zero, not an unknown estimate',()=>{
 const r=sizeLiquidityFacility(run([]),policy)
 assert.equal(r.minimum_limit,'0.00')
 assert.equal(r.predecessor,null)
 assert.equal(r.minimum_result.summary.total_interest,'0.00')
})

function pinned(n,events){
 const scenario=id(100+n)
 return {schema_version:1,revision:{status:'saved_inputs',organization_id:org,scenario_id:scenario,revision_id:id(200+n),revision:1,period_id:period,classification_version_id:version,input_sha256:'a'.repeat(64),months:1,title:'Credit case '+n},projection:runProjectionLedger(statement,{id:scenario,organization_id:org,classification_version_id:version,months:1,events})}
}
test('common revolving limit is maximum verified need rather than sum of exclusive cases',()=>{
 const a=pinned(1,[expense,sale]),b=pinned(2,[expense]),c=pinned(3,[])
 const r=sizeCommonFacility(org,[a,b,c],policy)
 assert.equal(r.status,'minimum_verified')
 assert.equal(r.common_minimum_limit,'72.03')
 assert.deepEqual(r.binding_revision_ids,[b.revision.revision_id])
 assert.deepEqual(r.variants.map(v=>v.minimum_limit),['70.00','72.03','0.00'])
 assert.equal(r.variants[0].common_limit_summary.total_interest,'0.21')
 assert.equal(r.variants[1].common_limit_summary.closing_cash,'20.00')
 assert.equal(r.variants[2].common_limit_summary.peak_principal,'0.00')
 assert.equal(r.predecessor_witnesses[0].credit_limit,'72.02')
 assert.equal(r.predecessor_witnesses[0].maximum_reserve_gap,'0.01')
})
test('one infeasible case blocks a common minimum and reports its residual exposure',()=>{
 const a=pinned(1,[expense,sale]),b=pinned(2,[expense])
 const r=sizeCommonFacility(org,[a,b],{...policy,credit_limit:'70'})
 assert.equal(r.status,'ceiling_insufficient')
 assert.equal(r.common_minimum_limit,null)
 assert.equal(r.coverage.feasible_scenarios,1)
 assert.equal(r.coverage.insufficient_scenarios,1)
 assert.equal(r.coverage.worst_ceiling_gap.amount,'2.03')
 assert.deepEqual(r.binding_revision_ids,[])
 assert.equal(r.variants[0].minimum_limit,'70.00')
 assert.equal(r.variants[1].common_limit_summary,null)
})
test('zero common limit and tied positive binding scenarios retain complete witnesses',()=>{
 const a=pinned(1,[]),b=pinned(2,[])
 const z=sizeCommonFacility(org,[a,b],policy)
 assert.equal(z.common_minimum_limit,'0.00')
 assert.deepEqual(z.predecessor_witnesses,[])
 const x=pinned(3,[expense]),y=pinned(4,[expense])
 const r=sizeCommonFacility(org,[x,y],policy)
 assert.equal(r.binding_revision_ids.length,2)
 assert.equal(r.predecessor_witnesses.length,2)
 assert.throws(()=>sizeCommonFacility(org,[x,x],policy),e=>e.code==='DUPLICATE_COMPARISON_REVISION')
})
