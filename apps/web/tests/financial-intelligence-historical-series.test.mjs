import test from 'node:test'
import assert from 'node:assert/strict'
import {monthWindow,buildHistoricalSeries,loadHistoricalSeries} from '../features/financial-intelligence/historical-series.mjs'
const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0'),org=id(1)
const code=c=>e=>e?.code===c
function fixture(n,month,amount='100',currency='COP',assetBucket='cash',prior='0'){
 const minor=s=>{const [w,f='']=s.split('.');return BigInt(w)*100n+BigInt(f.padEnd(2,'0'))},total=minor(amount)+minor(prior),cumulative=String(total/100n)+'.'+String(total%100n).padStart(2,'0')
 const p={organization_id:org,period_id:id(100+n),month_start:month,currency_code:currency}
 const envelope={schema_version:1,classification:{id:id(200+n),organization_id:org,period_id:p.period_id,revision:1,status:'approved',created_by:id(2),reviewed_by:id(3),reviewed_at:'2027-01-05T00:00:00Z'},
 snapshot:{...p,closed_by:id(2),closed_at:'2027-01-01T00:00:00Z',assets:cumulative,liabilities:'0',equity:'0',cumulative_result:cumulative,monthly_income:amount,monthly_cost:'0',monthly_expense:'0',debit_total:amount,credit_total:amount,purchase_clearing_balance:'0',consignment_clearing_balance:'0',voucher_count:'1'},
 accounts:[{organization_id:org,period_id:p.period_id,currency_code:currency,account_id:id(4),account_class:'asset',normal_side:'debit',cumulative_debit:cumulative,cumulative_credit:'0',month_debit:amount,month_credit:'0'},{organization_id:org,period_id:p.period_id,currency_code:currency,account_id:id(5),account_class:'income',normal_side:'credit',cumulative_debit:'0',cumulative_credit:cumulative,month_debit:'0',month_credit:amount}],
 mappings:[{organization_id:org,account_id:id(4),bucket:assetBucket},{organization_id:org,account_id:id(5),bucket:'agricultural_sales'}]}
 return {p,envelope}
}
function run(a,end='2026-12-01',count=3,opts){return buildHistoricalSeries(org,end,count,a.map(x=>x.p),a.map(x=>x.envelope),opts)}
test('month window includes exact calendar rollover',()=>{assert.deepEqual(monthWindow('2027-01-01',3),['2026-11-01','2026-12-01','2027-01-01']);assert.throws(()=>monthWindow('2026-13-01',3),code('INVALID_MONTH'));assert.throws(()=>monthWindow('2026-01-01',37),code('INVALID_HISTORY_WINDOW'))})
test('closed months without approval and missing months remain unknown',()=>{const a=fixture(1,'2026-10-01'),b=fixture(2,'2026-12-01');b.envelope=null;const r=run([a,b]);assert.deepEqual(r.months.map(x=>x.status),['approved','no_close_snapshot','no_approved_classification']);assert.equal(r.months[1].metrics,null);assert.equal(r.period_income_totals,null);assert.deepEqual(r.comparability.blockers,['incomplete_months'])})
test('complete comparable series sums flows but does not sum balance-sheet stocks',()=>{const a=fixture(1,'2026-10-01','100.25'),b=fixture(2,'2026-11-01','200.50','COP','cash','100.25'),c=fixture(3,'2026-12-01','300.75','COP','cash','300.75'),r=run([a,b,c]);assert.equal(r.period_income_totals.operating_revenue,'601.50');assert.equal(r.period_income_totals.total_assets,undefined);assert.equal(r.months[2].change_from_previous.net_profit,'100.25');assert.equal(r.months[2].metrics.total_assets,'601.50');assert.equal(r.approved_months,3)})
test('changed categories disable comparable aggregation and adjacent deltas',()=>{const a=fixture(1,'2026-11-01'),b=fixture(2,'2026-12-01','150','COP','inventory','100'),r=run([a,b],'2026-12-01',2);assert.equal(r.months[1].change_from_previous,null);assert.equal(r.period_income_totals,null);assert.equal(r.comparability.changes[0].previous_bucket,'cash');assert.equal(r.comparability.changes[0].bucket,'inventory')})
test('currency changes are never silently consolidated',()=>{const a=fixture(1,'2026-11-01'),b=fixture(2,'2026-12-01','150','USD'),r=run([a,b],'2026-12-01',2);assert.equal(r.currency_code,null);assert.equal(r.period_income_totals,null);assert.equal(r.months[1].change_from_previous,null)})
test('no delta across missing historical month',()=>{const a=fixture(1,'2026-10-01'),b=fixture(2,'2026-12-01'),r=run([a,b]);assert.equal(r.months[2].change_from_previous,null)})
test('wrong tenant, duplicate month, and pinned missing classification rejected',()=>{const a=fixture(1,'2026-12-01');assert.throws(()=>run([a,a]),code('HISTORY_SOURCE_SCOPE_MISMATCH'));assert.throws(()=>run([{...a,p:{...a.p,organization_id:id(999)}}]),code('HISTORY_SOURCE_SCOPE_MISMATCH'));assert.throws(()=>run([{...a,envelope:null}],'2026-12-01',1,{endVersion:id(201)}),code('PINNED_CLASSIFICATION_NOT_FOUND'))})
test('pinned endpoint does not substitute another version',()=>{const a=fixture(1,'2026-12-01');assert.throws(()=>run([a],'2026-12-01',1,{endVersion:id(999)}),code('APPROVED_VERSION_SCOPE_MISMATCH'));assert.equal(run([a],'2026-12-01',1,{endVersion:id(201)}).months[0].classification_version_id,id(201))})
test('fetch validates exact row count and preserves approved version pin',async()=>{const a=fixture(1,'2026-12-01'),calls=[];const q={select(){return this},eq(){return this},gte(){return this},lte(){return this},order(){return this},limit(){return Promise.resolve({data:[a.p],count:1,error:null})}};const c={from:()=>q,rpc:async(name,p)=>{calls.push(p);return{data:a.envelope,error:null}}};const r=await loadHistoricalSeries(c,org,'2026-12-01',1,id(201));assert.equal(r.approved_months,1);assert.equal(calls[0].version,id(201));await assert.rejects(()=>loadHistoricalSeries({...c,from:()=>({...q,limit:()=>Promise.resolve({data:[],count:1,error:null})})},org,'2026-12-01',1),code('HISTORY_SOURCE_UNAVAILABLE'))})

test('cumulative account movement discontinuity invalidates historical totals',()=>{const a=fixture(1,'2026-11-01','100'),b=fixture(2,'2026-12-01','150'),r=run([a,b],'2026-12-01',2);assert.equal(r.months[1].movement_discontinuities,2);assert.equal(r.months[1].change_from_previous,null);assert.equal(r.period_income_totals,null);assert.equal(r.comparability.changes[0].code,'cumulative_movement_mismatch')})

import {buildFinancialReport} from '../features/financial-intelligence/financial-report.mjs'
import {serializeFinancialReportCsv} from '../features/financial-intelligence/financial-report-export.mjs'
import {buildApprovedStatements} from '../features/financial-intelligence/historical-statements.mjs'
import {buildCapitalHistory} from '../features/financial-intelligence/working-capital-history.mjs'
function receivables(){
 const data=monthWindow('2026-12-01',4).map((month,i)=>fixture(i+1,month,'100','COP','trade_receivables',String(100*i)))
 const history=run(data,'2026-12-01',4,{includeCapitalCycle:true})
 const last=data.at(-1)
 return {history,statement:buildApprovedStatements(last.envelope,org,last.p.period_id)}
}
test('verified opening feeds the same ratios to the report and CSV',()=>{
 const {history,statement}=receivables()
 const report=buildFinancialReport(statement,{history})
 const values=report.sections.find(s=>s.id==='indicators').rows.find(r=>r.id==='receivable_days_proxy').values
 assert.equal(values.value,'108.50')
 assert.equal(values.reason,null)
 const exported=serializeFinancialReportCsv(report).split('\n').filter(l=>l.includes('"receivable_days_proxy"')&&l.includes('"108.50"'))
 assert.equal(exported.length,2)
 assert.equal(buildFinancialReport(statement).sections.find(s=>s.id==='indicators').rows.find(r=>r.id==='receivable_days_proxy').values.value,null)
})
test('offsetting opening errors cannot cancel across monthly boundaries',()=>{
 const {history,statement}=receivables()
 assert.equal(buildCapitalHistory(history,3).bridge.movement,'300.00')
 for(const i of [2,3]){
  const cycle=history.months[i].capital_cycle
  const shift=i===2?10:-10
  cycle.opening.trade_receivables=String(i*100-shift)
  cycle.operating_capital_change=cycle.delta.trade_receivables=String(100+shift)
 }
 assert.throws(()=>buildCapitalHistory(history,3),code('CAPITAL_HISTORY_CONTINUITY_MISMATCH'))
 assert.throws(()=>buildFinancialReport(statement,{history}),code('CAPITAL_HISTORY_CONTINUITY_MISMATCH'))
})

test('a missing previous month keeps opening indicators unavailable',()=>{
 const last=fixture(1,'2026-12-01','100','COP','trade_receivables')
 const history=run([last],'2026-12-01',3,{includeCapitalCycle:true})
 const st=buildApprovedStatements(last.envelope,org,last.p.period_id)
 const report=buildFinancialReport(st,{history})
 const row=report.sections.find(s=>s.id==='indicators').rows.find(r=>r.id==='receivable_days_proxy')
 assert.equal(row.values.value,null)
 assert.equal(row.values.reason,'opening_balance_unavailable')
})
test('an altered cycle cannot override the calculated closing ratios',()=>{
 const {history,statement}=receivables()
 history.months.at(-1).capital_cycle.metrics.receivable_days_proxy.value='9.01'
 assert.throws(()=>buildFinancialReport(statement,{history}),code('HISTORY_CAPITAL_RECONCILIATION_FAILED'))
})
