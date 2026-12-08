import test from 'node:test'
import assert from 'node:assert/strict'
import {buildBudgetComparison,budgetVariance,parseActualPins} from '../features/financial-intelligence/budget-comparison.mjs'
import {buildApprovedStatements} from '../features/financial-intelligence/historical-statements.mjs'
import {runProjectionLedger} from '../features/financial-intelligence/projection-ledger.mjs'
import {moneyToMinor,minorToMoney} from '../features/financial-intelligence/foundation.mjs'
const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0'),org=id(1),scenario=id(9),revision=id(10)
function fixture(n,month,amount='100',prior='0',asset='cash',currency='COP'){
 const cumulative=minorToMoney(moneyToMinor(amount)+moneyToMinor(prior))
 const p={organization_id:org,period_id:id(100+n),month_start:month,currency_code:currency}
 const envelope={schema_version:1,classification:{id:id(200+n),organization_id:org,period_id:p.period_id,revision:1,status:'approved',created_by:id(2),reviewed_by:id(3),reviewed_at:'2027-03-05T00:00:00Z'},
 snapshot:{...p,closed_by:id(2),closed_at:'2027-03-01T00:00:00Z',assets:cumulative,liabilities:'0',equity:'0',cumulative_result:cumulative,monthly_income:amount,monthly_cost:'0',monthly_expense:'0',debit_total:amount,credit_total:amount,purchase_clearing_balance:'0',consignment_clearing_balance:'0',voucher_count:'1'},
 accounts:[{organization_id:org,period_id:p.period_id,currency_code:currency,account_id:id(4),account_class:'asset',normal_side:'debit',cumulative_debit:cumulative,cumulative_credit:'0',month_debit:amount,month_credit:'0'},{organization_id:org,period_id:p.period_id,currency_code:currency,account_id:id(5),account_class:'income',normal_side:'credit',cumulative_debit:'0',cumulative_credit:cumulative,month_debit:'0',month_credit:amount}],
 mappings:[{organization_id:org,account_id:id(4),bucket:asset},{organization_id:org,account_id:id(5),bucket:'agricultural_sales'}]}
 return {p,envelope}
}
const base=fixture(1,'2026-11-01','100')
function replay(){
 const s=buildApprovedStatements(base.envelope,org,base.p.period_id)
 const events=['2026-12-01','2027-01-01','2027-02-01'].map((d,i)=>({id:id(20+i),business_date:d,sequence:1,kind:'sale',description:'Budget sale',payload:{revenue_bucket:'agricultural_sales',payment_bucket:'cash',net_amount:'120',output_tax:'0'}}))
 return {schema_version:1,revision:{status:'saved_inputs',organization_id:org,scenario_id:scenario,revision_id:revision,revision:1,period_id:base.p.period_id,classification_version_id:s.classification.id,months:3,title:'Reference budget'},projection:runProjectionLedger(s,{id:scenario,organization_id:org,classification_version_id:s.classification.id,months:3,events})}
}
const build=(a,pins={})=>buildBudgetComparison(replay(),base.envelope,a.map(x=>x.p),a.map(x=>x.envelope),pins)
const code=c=>e=>e?.code===c
test('exact signed variance, cost direction, zero budget and negative denominator',()=>{
 assert.deepEqual(budgetVariance('110','100','higher'),{budget:'100.00',actual:'110.00',variance:'10.00',variance_percent:'10.00',percent_basis:'positive_budget',effect:'favorable'})
 assert.equal(budgetVariance('110','100','lower').effect,'unfavorable')
 assert.equal(budgetVariance('10','0').variance_percent,null)
 assert.equal(budgetVariance('-50','-100','higher').variance_percent,'50.00')
 assert.equal(budgetVariance('2','3').variance_percent,'-33.33')
 assert.equal(budgetVariance('9007199254740993.01','9007199254740993.00').variance,'0.01')
})
test('continuous comparable prefix sums income flows but retains last balance only',()=>{
 const a=fixture(2,'2026-12-01','100.25','100'),b=fixture(3,'2027-01-01','140.50','200.25')
 const r=build([a,b])
 assert.deepEqual(r.months.map(m=>m.status),['comparable','comparable','no_close_snapshot'])
 assert.equal(r.months[0].metrics.operating_revenue.variance,'-19.75')
 assert.equal(r.months[1].metrics.net_profit.effect,'favorable')
 assert.equal(r.cumulative_comparable_prefix.metrics.operating_revenue.actual,'240.75')
 assert.equal(r.cumulative_comparable_prefix.metrics.operating_revenue.budget,'240.00')
 assert.equal(r.cumulative_comparable_prefix.closing_balances.cash.actual,'340.75')
 assert.equal(r.cumulative_comparable_prefix.closing_balances.cash.budget,'340.00')
 assert.equal(r.cumulative_comparable_prefix.metrics.cash,undefined)
 assert.equal(r.coverage.full_horizon_comparable,false)
 assert.equal(r.months[2].metrics.net_profit.actual,null)
 assert.equal(r.months[2].metrics.net_profit.budget,'120.00')
})
test('missing approval and later comparable isolated months never extend cumulative totals',()=>{
 const a=fixture(2,'2026-12-01','100','100'),b=fixture(3,'2027-01-01','100','200'),c=fixture(4,'2027-02-01','100','300');b.envelope=null
 const r=build([a,b,c])
 assert.deepEqual(r.months.map(m=>m.status),['comparable','no_approved_classification','comparable'])
 assert.equal(r.months[2].continuity,'not_checked')
 assert.equal(r.cumulative_comparable_prefix.months,1)
 assert.equal(r.coverage.comparable_months,2)
})
test('remapped account, currency change, and movement discontinuity prevent false comparisons',()=>{
 const a=fixture(2,'2026-12-01','100','100','inventory')
 let r=build([a]);assert.equal(r.months[0].status,'not_comparable');assert.equal(r.months[0].metrics.cash.actual,null);assert.equal(r.months[0].issues[0].code,'classification_changed')
 const b=fixture(2,'2026-12-01','100','100','cash','USD')
 r=build([b]);assert.equal(r.months[0].issues[0].code,'currency_mismatch')
 const c=fixture(2,'2026-12-01','100','0')
 r=build([c]);assert.equal(r.months[0].status,'not_comparable');assert.equal(r.months[0].continuity,'failed')
})
test('actual version pins reject duplicate months, missing snapshots and wrong versions',()=>{
 const a=fixture(2,'2026-12-01','100','100')
 assert.deepEqual(parseActualPins(['2026-12-01:'+id(202)]),{'2026-12-01':id(202)})
 assert.throws(()=>parseActualPins(['2026-12-01:'+id(202),'2026-12-01:'+id(203)]),code('INVALID_ACTUAL_PINS'))
 assert.throws(()=>build([],{'2026-12-01':id(202)}),code('PINNED_ACTUAL_NOT_FOUND'))
 assert.throws(()=>build([a],{'2026-12-01':id(999)}),code('APPROVED_VERSION_SCOPE_MISMATCH'))
 assert.equal(build([a],{'2026-12-01':id(202)}).months[0].actual_version_selection,'pinned')
 assert.throws(()=>build([a],{'2026-11-01':id(201)}),code('INVALID_ACTUAL_PINS'))
})
test('different organization and repeated period are rejected before comparisons',()=>{
 const a=fixture(2,'2026-12-01','100','100')
 assert.throws(()=>build([a,a]),code('ACTUAL_SOURCE_SCOPE_MISMATCH'))
 assert.throws(()=>build([{...a,p:{...a.p,organization_id:id(99)}}]),code('ACTUAL_SOURCE_SCOPE_MISMATCH'))
})
