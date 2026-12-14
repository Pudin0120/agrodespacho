import test from 'node:test'
import assert from 'node:assert/strict'
import {evaluateCashInvestment,parseInvestmentParams,evaluateScenarioInvestment} from '../features/financial-intelligence/investment-analysis.mjs'
const row=(month,operating,investing='0',excluded_financing='0')=>({month_start:month,operating,investing,excluded_financing})
const input={initial_outlay:'100',terminal_cash:'0',monthly_discount_bps:1000}
test('exact one-period NPV, IRR, present benefit/cost and recovery',()=>{
 const r=evaluateCashInvestment([row('2027-01-01','110','0','1000')],input)
 assert.equal(r.summary.net_present_value,'0.00');assert.equal(r.summary.npv_sign,'zero')
 assert.equal(r.summary.monthly_irr.exact_bps,1000)
 assert.equal(r.summary.benefit_cost_ratio,'1.0000')
 assert.deepEqual(r.summary.discounted_recovery,{first_period:1,sustained_period:1})
 assert.equal(r.periods[1].excluded_financing,'1000.00')
})
test('fractional roots are bracketed; NPV sign is not lost by rounding',()=>{
 const r=evaluateCashInvestment([row('2027-01-01','110.01')],input)
 assert.equal(r.summary.monthly_irr.lower_bps,1001)
 assert.equal(r.summary.monthly_irr.exact_bps,1001)
 const a=evaluateCashInvestment([row('2027-01-01','0.01')],{...input,initial_outlay:'0.01',monthly_discount_bps:1})
 assert.equal(a.summary.net_present_value,'0.00');assert.equal(a.summary.npv_sign,'negative')
 const b=evaluateCashInvestment([row('2027-01-01','60'),row('2027-02-01','60')],input)
 assert.equal(b.summary.monthly_irr.status,'bracketed')
 assert.equal(b.summary.monthly_irr.upper_bps-b.summary.monthly_irr.lower_bps,1)
 assert.equal(b.summary.net_present_value,'4.13')
})
test('temporary recovery is not sustained; negative later flows disable conventional IRR',()=>{
 const r=evaluateCashInvestment([row('2027-01-01','120'),row('2027-02-01','0','-50'),row('2027-03-01','40')],{...input,monthly_discount_bps:0})
 assert.deepEqual(r.summary.nominal_recovery,{first_period:1,sustained_period:3})
 assert.equal(r.summary.monthly_irr.reason,'nonconventional_cash_flows')
 assert.equal(r.summary.net_present_value,'10.00')
})
test('terminal cash is explicit and only recognized once at final month',()=>{
 const r=evaluateCashInvestment([row('2027-01-01','0'),row('2027-02-01','0')],{...input,monthly_discount_bps:0,terminal_cash:'120'})
 assert.equal(r.summary.net_present_value,'20.00')
 assert.equal(r.periods[1].terminal_cash,'0.00')
 assert.equal(r.periods[2].terminal_cash,'120.00')
 assert.equal(r.summary.nominal_recovery.sustained_period,2)
})
test('limits, zero outflows, large exact cents and contiguous months',()=>{
 const r=evaluateCashInvestment([row('2027-01-01','9007199254740993.01')],{initial_outlay:'9007199254740993.00',terminal_cash:'0',monthly_discount_bps:0})
 assert.equal(r.summary.net_present_value,'0.01')
 const x=evaluateCashInvestment([row('2027-01-01','10')],{...input,initial_outlay:'0'})
 assert.equal(x.summary.benefit_cost_ratio,null)
 assert.equal(x.summary.monthly_irr.status,'undefined')
 assert.throws(()=>evaluateCashInvestment([row('2027-01-01','1'),row('2027-03-01','1')],input),e=>e.code==='INVESTMENT_MONTH_DISCONTINUITY')
 const q=new URLSearchParams({initial_outlay:'100',terminal_cash:'0',monthly_discount_bps:'1000'})
 assert.deepEqual(parseInvestmentParams(q),{...input,initial_outlay:'100.00',terminal_cash:'0.00'})
 q.append('terminal_cash','1');assert.throws(()=>parseInvestmentParams(q),e=>e.code==='INVALID_INVESTMENT_OPTIONS')
})
test('pinned comparison excludes financing and rejects forged delta',()=>{
 const metrics=(a,b)=>({operating_cash_flow:{reference:'10',alternative:a,delta:String(Number(a)-10)},investing_cash_flow:{reference:'0',alternative:'0',delta:'0'},financing_cash_flow:{reference:'0',alternative:b,delta:b}})
 const v=(id,m)=>({scenario_id:id,revision_id:id,title:id,input_sha256:'a'.repeat(64),months:[{month_start:'2027-01-01',metrics:m}]})
 const c={source:'pinned_scenario_comparison',policies:{official_ledger_writes:0},reference_revision_id:'a',variants:[v('a',metrics('10','0')),v('b',metrics('120','1000'))]}
 const r=evaluateScenarioInvestment(c,input)
 assert.equal(r.summary.net_present_value,'0.00')
 assert.equal(r.periods[1].excluded_financing,'1000.00')
 c.variants[1].months[0].metrics.operating_cash_flow.delta='111'
 assert.throws(()=>evaluateScenarioInvestment(c,input),e=>e.code==='INVESTMENT_RECONCILIATION_FAILED')
})

test('conventional staged investment supports leading zero and multiple negative periods',()=>{
 const r=evaluateCashInvestment([row('2027-01-01','0','-100'),row('2027-02-01','0','-100'),row('2027-03-01','231')],{initial_outlay:'0',terminal_cash:'0',monthly_discount_bps:1000})
 assert.equal(r.summary.monthly_irr.exact_bps,1000)
 assert.equal(r.summary.net_present_value,'0.00')
 const reversed=evaluateCashInvestment([row('2027-01-01','100'),row('2027-02-01','0','-110')],{initial_outlay:'0',terminal_cash:'0',monthly_discount_bps:1000})
 assert.equal(reversed.summary.monthly_irr.reason,'nonconventional_cash_flows')
})

import {defaultProjectPolicy,evaluateProductiveProject} from '../features/financial-intelligence/productive-project.mjs'
test('a zero opening before deferred capex does not count as recovery',()=>{
 for(const proceeds of ['50','120']){
  const monthly=evaluateCashInvestment([row('2027-01-01','-100'),row('2027-02-01',proceeds)],{...input,initial_outlay:'0',monthly_discount_bps:0})
  const policy=defaultProjectPolicy()
  policy.years.length=2
  policy.years[0].replacement_capex='100'
  policy.years[1].revenue=proceeds
  policy.annual_discount_bps=0
  const annual=evaluateProductiveProject(policy)
  const expected=proceeds==='120'?2:null
  for(const result of [monthly,annual.base,annual.stressed]){
   for(const key of ['nominal_recovery','discounted_recovery']){
    assert.deepEqual(result.summary[key],{first_period:expected,sustained_period:expected})
   }
  }
 }
})
