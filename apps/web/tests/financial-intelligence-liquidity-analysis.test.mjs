import test from 'node:test'
import assert from 'node:assert/strict'
import {taxonomy} from '../features/financial-intelligence/foundation.mjs'
import {runProjectionLedger} from '../features/financial-intelligence/projection-ledger.mjs'
import {analyzeProjectionLiquidity} from '../features/financial-intelligence/liquidity-analysis.mjs'
const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0')
const org=id(1),period=id(2),version=id(3)
function base(month='2026-11-01',start='2026-12-01',cash='100.00'){
 const balances=Object.fromEntries(Object.entries(taxonomy).filter(([,c])=>['asset','liability','equity'].includes(c)).map(([k])=>[k,'0.00']))
 balances.cash=cash;balances.contributed_capital=cash
 return {schema_version:1,source:'approved_closed_ledger',organization_id:org,period_id:period,currency_code:'COP',month_start:month,classification:{id:version,organization_id:org,period_id:period,status:'approved'},control:{reconciliation:'reconciled'},projection:{ready:true,classification_version_id:version,opening_month:start,opening_balances:balances}}
}
function event(n,date,kind,payload,seq=n){return {id:id(n+10),business_date:date,sequence:seq,kind,description:'Projected liquidity movement',payload}}
const expense=(n,date,amount)=>event(n,date,'expense',{expense_bucket:'administrative_expense',payment_bucket:'cash',net_amount:amount,recoverable_tax:'0',cash_flow:'operating'})
const contribution=(n,date,amount)=>event(n,date,'capital_contribution',{amount})
const run=(events=[],months=2,b=base())=>runProjectionLedger(b,{id:id(4),organization_id:org,classification_version_id:version,months,events})
const code=c=>e=>e?.code===c
test('daily minimum detects temporary shortfall even when end of day is positive',()=>{
 const p=run([expense(1,'2026-12-01','150'),contribution(2,'2026-12-01','100')],1)
 const r=analyzeProjectionLiquidity(p,'75')
 assert.equal(r.days.length,31)
 assert.equal(r.days[0].minimum_cash,'-50.00');assert.equal(r.days[0].closing_cash,'50.00')
 assert.equal(r.days[0].first_negative_event_id,id(11))
 assert.equal(r.summary.maximum_funding_gap,'50.00')
 assert.equal(r.summary.maximum_reserve_gap,'125.00')
 assert.equal(r.summary.negative_intraday.days,1);assert.equal(r.summary.negative_close.days,0)
 assert.equal(r.summary.below_reserve_close.days,31)
 assert.equal(r.summary.minimum_event_id,id(11))
 assert.equal(r.summary.inflows,'100.00');assert.equal(r.summary.outflows,'150.00')
})
test('cash deficits persist across calendar gaps and month boundaries',()=>{
 const p=run([expense(1,'2026-12-30','110'),contribution(2,'2027-01-03','20')],2)
 const r=analyzeProjectionLiquidity(p)
 assert.equal(r.days.length,62);assert.equal(r.summary.negative_close.days,4)
 assert.equal(r.summary.negative_intraday.days,5)
 assert.equal(r.summary.negative_close.first_date,'2026-12-30')
 assert.equal(r.summary.negative_close.last_date,'2027-01-02')
 assert.equal(r.summary.negative_close.longest_consecutive_days,4)
 assert.equal(r.days.find(d=>d.date==='2027-01-01').first_negative_event_id,null)
 assert.equal(r.months[0].negative_close.days,2)
 assert.equal(r.months[1].negative_close.days,2)
})
test('reserve shortfalls are separate from negative cash; no activity is still a calendar series',()=>{
 const r=analyzeProjectionLiquidity(run([],1),'125.01')
 assert.equal(r.summary.negative_intraday.days,0)
 assert.equal(r.summary.below_reserve_intraday.days,31)
 assert.equal(r.summary.maximum_reserve_gap,'25.01')
 assert.equal(r.summary.maximum_funding_gap,'0.00')
 assert.equal(r.summary.event_count,0);assert.equal(r.summary.minimum_date,'2026-12-01')
 assert.equal(r.summary.minimum_event_id,null)
})
test('leap February and amounts beyond safe integer remain exact',()=>{
 const p=run([contribution(1,'2028-02-29','9007199254740993.01')],1,base('2028-01-01','2028-02-01','0.00'))
 const r=analyzeProjectionLiquidity(p)
 assert.equal(r.days.length,29)
 assert.equal(r.summary.closing_cash,'9007199254740993.01')
 assert.equal(r.days[28].inflows,'9007199254740993.01')
})
test('tampered cash categories, line amounts and monthly minima fail closed',()=>{
 const p=run([expense(1,'2026-12-01','150')],1)
 const a=structuredClone(p);a.vouchers[0].cash_flow.operating='-149.99'
 assert.throws(()=>analyzeProjectionLiquidity(a),code('LIQUIDITY_RECONCILIATION_FAILED'))
 const b=structuredClone(p);b.months[0].cash_flow.minimum_cash='-49.99'
 assert.throws(()=>analyzeProjectionLiquidity(b),code('LIQUIDITY_RECONCILIATION_FAILED'))
 const c=structuredClone(p);c.vouchers[0].lines[0].debit='149.99'
 assert.throws(()=>analyzeProjectionLiquidity(c),code('INVALID_LIQUIDITY_VOUCHER'))
})
test('duplicate, missing and out-of-order vouchers never produce a daily result',()=>{
 const p=run([expense(1,'2026-12-01','5'),contribution(2,'2026-12-01','2')],1)
 const a=structuredClone(p);a.vouchers.reverse()
 assert.throws(()=>analyzeProjectionLiquidity(a),code('INVALID_LIQUIDITY_VOUCHER_ORDER'))
 const b=structuredClone(p);b.vouchers.pop()
 assert.throws(()=>analyzeProjectionLiquidity(b),code('LIQUIDITY_RECONCILIATION_FAILED'))
 const c=structuredClone(p);c.vouchers.push(c.vouchers[0])
 assert.throws(()=>analyzeProjectionLiquidity(c),code('INVALID_LIQUIDITY_VOUCHER'))
})
test('reserve contract rejects unsupported precision and signs',()=>{
 for(const v of ['-1','1.001','1e2',1,null])assert.throws(()=>analyzeProjectionLiquidity(run([],1),v),code('INVALID_LIQUIDITY_RESERVE'))
})

test('unknown and repeated accounting categories fail liquidity voucher validation',()=>{
 const p=run([expense(1,'2026-12-01','10')],1)
 const a=structuredClone(p);a.vouchers[0].lines[0].bucket='invented_bucket'
 assert.throws(()=>analyzeProjectionLiquidity(a),code('INVALID_LIQUIDITY_VOUCHER'))
 const b=structuredClone(p),line=b.vouchers[0].lines[0]
 b.vouchers[0].lines.splice(0,1,{...line,debit:'5.00'},{...line,debit:'5.00'})
 assert.throws(()=>analyzeProjectionLiquidity(b),code('INVALID_LIQUIDITY_VOUCHER'))
})
test('liquidity replay rejects the same UUID under alternate casing even with distinct sequences',()=>{
 const p=run([expense(1,'2026-12-01','5'),contribution(2,'2026-12-01','2')],1)
 p.vouchers[0].id='abcdef00-0000-4000-8000-000000000001'
 p.vouchers[1].id=p.vouchers[0].id.toUpperCase()
 assert.throws(()=>analyzeProjectionLiquidity(p),code('INVALID_LIQUIDITY_VOUCHER'))
})
