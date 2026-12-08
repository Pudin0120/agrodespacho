import test from 'node:test'
import assert from 'node:assert/strict'
import {taxonomy} from '../features/financial-intelligence/foundation.mjs'
import {runProjectionLedger} from '../features/financial-intelligence/projection-ledger.mjs'
import {buildLoanSchedule,analyzeLoanOverlay,parseLoanParams,loanEffectiveCost,compareLoanMethods} from '../features/financial-intelligence/term-loan.mjs'
const input={principal:'100',monthly_rate_bps:100,months:3,grace_months:0,method:'equal_principal',upfront_fee:'1'}
test('equal principal allocates remainder cents deterministically, exact interest',()=>{
 const r=buildLoanSchedule('2027-01-01',input)
 assert.deepEqual(r.months.map(m=>m.principal),['33.34','33.33','33.33'])
 assert.deepEqual(r.months.map(m=>m.interest),['1.00','0.67','0.33'])
 assert.equal(r.summary.total_debt_service,'102.00')
 assert.equal(r.summary.total_financing_cost,'3.00')
 assert.equal(r.summary.net_disbursement,'99.00')
})
test('level payment uses smallest feasible cent and adjusts last installment',()=>{
 const r=buildLoanSchedule('2027-01-01',{...input,method:'level_payment'})
 assert.equal(r.summary.level_payment,'34.01')
 assert.deepEqual(r.months.map(m=>m.payment),['34.01','34.01','33.99'])
 assert.equal(r.summary.total_interest,'2.01')
 assert.equal(r.summary.closing_principal,'0.00')
})
test('grace is interest-only, zero rate and long terms reconcile',()=>{
 const r=buildLoanSchedule('2027-01-01',{...input,months:4,grace_months:1})
 assert.equal(r.months[0].principal,'0.00');assert.equal(r.months[0].payment,'1.00')
 assert.equal(r.summary.total_interest,'3.00')
 const z=buildLoanSchedule('2027-01-01',{...input,principal:'120',months:120,monthly_rate_bps:0,upfront_fee:'0',method:'level_payment'})
 assert.equal(z.summary.level_payment,'1.00');assert.equal(z.summary.total_interest,'0.00')
 assert.equal(z.months.length,120);assert.equal(z.end_month_exclusive,'2037-01-01')
})
test('invalid terms, fee and duplicate query keys fail closed',()=>{
 assert.throws(()=>buildLoanSchedule('2027-01-01',{...input,grace_months:3}),e=>e.code==='INVALID_LOAN_TERM')
 assert.throws(()=>buildLoanSchedule('2027-01-01',{...input,upfront_fee:'100'}),e=>e.code==='INVALID_LOAN_AMOUNT')
 const q=new URLSearchParams(Object.entries(input).map(([k,v])=>[k,String(v)]))
 assert.equal(parseLoanParams(q).months,3);q.append('months','3')
 assert.throws(()=>parseLoanParams(q),e=>e.code==='INVALID_LOAN_INPUT')
})
const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0'),org=id(1),period=id(2),version=id(3)
function projection(){
 const balances=Object.fromEntries(Object.entries(taxonomy).filter(([,c])=>['asset','liability','equity'].includes(c)).map(([k])=>[k,'0.00']))
 Object.assign(balances,{cash:'100',contributed_capital:'100'})
 const statement={schema_version:1,source:'approved_closed_ledger',organization_id:org,period_id:period,currency_code:'COP',month_start:'2026-12-01',classification:{id:version,organization_id:org,period_id:period,status:'approved'},control:{reconciliation:'reconciled'},projection:{ready:true,classification_version_id:version,opening_month:'2027-01-01',opening_balances:balances}}
 const event={id:id(7),business_date:'2027-01-02',sequence:1,kind:'expense',description:'Expense',payload:{expense_bucket:'administrative_expense',payment_bucket:'cash',net_amount:'150',recoverable_tax:'0',cash_flow:'operating'}}
 return runProjectionLedger(statement,{id:id(4),organization_id:org,classification_version_id:version,months:1,events:[event]})
}
test('overlay preserves baseline, captures debt after horizon and does not invent DSCR',()=>{
 const p=projection(),before=JSON.stringify(p),r=analyzeLoanOverlay(p,input)
 assert.equal(r.summary.baseline_closing_cash,'-50.00')
 assert.equal(r.summary.closing_cash,'14.66')
 assert.equal(r.summary.minimum_cash,'14.66')
 assert.equal(r.summary.principal_remaining_at_horizon,'66.66')
 assert.equal(r.summary.service_after_horizon,'67.66')
 assert.equal(r.months[0].operating_cash_to_incremental_service,'-4.3681')
 assert.equal(JSON.stringify(p),before)
})

test('effective borrowing cost uses net advance and exact rounded payment flow',()=>{
 const r=loanEffectiveCost(buildLoanSchedule('2027-01-01',{...input,months:1,upfront_fee:'10',monthly_rate_bps:1000}))
 assert.equal(r.status,'bracketed')
 assert.equal(r.monthly_lower_bps,2222);assert.equal(r.monthly_upper_bps,2223)
 assert.ok(BigInt(r.annual_upper_bps)>BigInt(r.annual_lower_bps))
 const exact=loanEffectiveCost(buildLoanSchedule('2027-01-01',{...input,months:1,upfront_fee:'0',monthly_rate_bps:100}))
 assert.equal(exact.status,'exact');assert.equal(exact.monthly_lower_bps,100)
 assert.equal(exact.annual_lower_bps,'1268');assert.equal(exact.annual_upper_bps,'1269')
 const free=loanEffectiveCost(buildLoanSchedule('2027-01-01',{...input,upfront_fee:'0',monthly_rate_bps:0}))
 assert.equal(free.monthly_lower_bps,0);assert.equal(free.annual_upper_bps,'0')
 const outside=loanEffectiveCost(buildLoanSchedule('2027-01-01',{...input,months:1,upfront_fee:'99',monthly_rate_bps:0}))
 assert.equal(outside.status,'outside_supported_range')
})
test('compare loan methods uses the same assumptions, shows differences without ranking',()=>{
 const r=compareLoanMethods(projection(),input)
 assert.equal(r.alternatives.length,2)
 assert.equal(r.delta_equal_principal_minus_level_payment.total_financing_cost,'-0.01')
 assert.equal(r.delta_equal_principal_minus_level_payment.maximum_payment,'0.33')
 assert.equal(r.delta_equal_principal_minus_level_payment.closing_cash,'-0.33')
 assert.equal(r.alternatives[0].overlay.schedule.summary.net_disbursement,'99.00')
 assert.equal(r.alternatives[1].overlay.schedule.summary.net_disbursement,'99.00')
 assert.equal(r.policies.ranking,'none')
})
