import test from 'node:test'
import assert from 'node:assert/strict'
import {buildApprovedStatements,loadApprovedStatements} from '../features/financial-intelligence/historical-statements.mjs'
const id=(n)=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0')
const org=id(1),period=id(2),version=id(3)
function fixture(){
 const defs=[
 ['cash','asset','debit','1200','0','300','0'],
 ['trade_receivables','asset','debit','500','0','200','0'],
 ['inventory','asset','debit','100','0','0','0'],
 ['property_plant_equipment','asset','debit','200','0','0','0'],
 ['trade_payables','liability','credit','0','300','0','100'],
 ['long_term_debt','liability','credit','0','200','0','0'],
 ['contributed_capital','equity','credit','0','1000','0','0'],
 ['retained_earnings','equity','credit','0','100','0','0'],
 ['agricultural_sales','income','credit','0','900','0','500'],
 ['commission_revenue','income','credit','0','100','0','50'],
 ['finance_income','income','credit','0','10','0','10'],
 ['other_income','income','credit','0','20','0','20'],
 ['agricultural_goods_cost','cost','debit','400','0','200','0'],
 ['direct_logistics_cost','cost','debit','80','0','50','0'],
 ['personnel_expense','expense','debit','70','0','50','0'],
 ['administrative_expense','expense','debit','50','0','30','0'],
 ['depreciation_amortization','expense','debit','20','0','10','0'],
 ['finance_expense','expense','debit','10','0','10','0'],
 ['income_tax_expense','expense','debit','0','0','0','0']
 ].filter(r=>r[3]!=='0'||r[4]!=='0')
 // Balancing entry: income minus cost/expenses = 400. Book equity 1100; liabilities 500; assets 2000.
 // Monthly assets increase 500, liability increases 100, net profit 240; add a debit/credit equity movement of 160.
 defs[6][6]='160'
 // Monthly debit 850; monthly credit 840? derive exact totals and adjust the cash monthly debit to match.
 const n=x=>BigInt(x)
 let md=defs.reduce((a,r)=>a+n(r[5]),0n),mc=defs.reduce((a,r)=>a+n(r[6]),0n)
 // keep monthly cumulative subset; use a balancing change in month cash.
 defs[0][5]=String(n(defs[0][5])+mc-md)
 md=defs.reduce((a,r)=>a+n(r[5]),0n)
 return {schema_version:1,classification:{id:version,organization_id:org,period_id:period,revision:1,status:'approved',created_by:id(4),reviewed_by:id(5),reviewed_at:'2026-12-02T00:00:00Z'},snapshot:{organization_id:org,period_id:period,month_start:'2026-11-01',currency_code:'COP',closed_by:id(4),closed_at:'2026-12-01T00:00:00Z',assets:'2000',liabilities:'500',equity:'1100',cumulative_result:'400',monthly_income:'580',monthly_cost:'250',monthly_expense:'100',debit_total:String(md),credit_total:String(mc),purchase_clearing_balance:'0',consignment_clearing_balance:'0',voucher_count:'6'},accounts:defs.map((r,i)=>({organization_id:org,period_id:period,currency_code:'COP',account_id:id(10+i),account_class:r[1],normal_side:r[2],cumulative_debit:r[3],cumulative_credit:r[4],month_debit:r[5],month_credit:r[6]})),mappings:defs.map((r,i)=>({organization_id:org,account_id:id(10+i),bucket:r[0]}))}
}
const code=c=>e=>e?.code===c
test('approved financial position and monthly income are separate, exact and balanced',()=>{const r=buildApprovedStatements(fixture(),org,period,version);assert.equal(r.balance_sheet.total_assets,'2000.00');assert.equal(r.balance_sheet.total_equity,'1500.00');assert.equal(r.balance_sheet.working_capital,'1500.00');assert.equal(r.income_statement.operating_revenue,'550.00');assert.equal(r.income_statement.direct_contribution,'300.00');assert.equal(r.income_statement.operating_profit,'210.00');assert.equal(r.income_statement.net_profit,'230.00');assert.equal(r.income_statement.operating_profit_before_depreciation_amortization,'220.00');assert.equal(r.projection.opening_balances.retained_earnings,'500.00');assert.equal(r.projection.opening_month,'2026-12-01');assert.equal(r.projection.ready,true)})
test('missing review and cross-version or tenant data fail closed',()=>{const f=fixture();assert.throws(()=>buildApprovedStatements({...f,classification:{...f.classification,status:'draft'}},org,period),code('APPROVED_CLASSIFICATION_REQUIRED'));assert.throws(()=>buildApprovedStatements(f,org,period,id(99)),code('APPROVED_VERSION_SCOPE_MISMATCH'));assert.throws(()=>buildApprovedStatements(f,id(99),period),code('APPROVED_VERSION_SCOPE_MISMATCH'));f.classification.reviewed_by=f.classification.created_by;assert.throws(()=>buildApprovedStatements(f,org,period),code('INVALID_REVIEW'))})
test('nonzero clearing blocks simulation without hiding historic statements',()=>{const f=fixture();f.snapshot.purchase_clearing_balance='0.01';const r=buildApprovedStatements(f,org,period);assert.equal(r.income_statement.net_profit,'230.00');assert.equal(r.projection.ready,false);assert.equal(r.projection.opening_balances,null);assert.deepEqual(r.projection.blockers,['purchase_clearing_unresolved'])})
test('missing or wrong mappings are rejected',()=>{const f=fixture();f.mappings.pop();assert.throws(()=>buildApprovedStatements(f,org,period),code('INCOMPLETE_FROZEN_ACCOUNTS'));const g=fixture();g.mappings[0].account_id=id(999);assert.throws(()=>buildApprovedStatements(g,org,period),code('FROZEN_ACCOUNT_MISMATCH'))})
test('changed frozen movement cannot be used as reconciled financial statement',()=>{const f=fixture();f.accounts[0].cumulative_debit='1199';assert.throws(()=>buildApprovedStatements(f,org,period),code('APPROVED_BASELINE_NOT_RECONCILED'))})
test('review cannot predate closure',()=>{const f=fixture();f.classification.reviewed_at='2026-11-30T00:00:00Z';assert.throws(()=>buildApprovedStatements(f,org,period),code('REVIEW_PRECEDES_CLOSE'))})
test('approved empty month is valid historical zero but not a forecast basis',()=>{const f=fixture();f.accounts=[];f.mappings=[];for(const k of ['assets','liabilities','equity','cumulative_result','monthly_income','monthly_cost','monthly_expense','debit_total','credit_total','voucher_count'])f.snapshot[k]='0';const r=buildApprovedStatements(f,org,period);assert.equal(r.balance_sheet.total_assets,'0.00');assert.deepEqual(r.projection.blockers,['no_closed_account_activity']);assert.equal(r.projection.opening_balances,null)})
test('RPC requests immutable version; missing and failed reads are distinct',async()=>{let args;const result=await loadApprovedStatements({rpc:async(name,p)=>{assert.equal(name,'fi_read_approved_baseline');args=p;return{data:fixture(),error:null}}},org,period,version);assert.equal(args.version,version);assert.equal(result.classification.id,version);assert.equal(await loadApprovedStatements({rpc:async()=>({data:null,error:null})},org,period),null);await assert.rejects(()=>loadApprovedStatements({rpc:async()=>({data:null,error:{code:'42501'}})},org,period),code('FORBIDDEN'));await assert.rejects(()=>loadApprovedStatements({rpc:async()=>({data:null,error:{code:'PGRST202'}})},org,period),code('APPROVED_BASELINE_UNAVAILABLE'))})

test('a close cannot predate its month or contain movements without vouchers',()=>{
 const f=fixture()
 f.snapshot.closed_at='2026-10-30T18:00:00-05:00'
 assert.throws(()=>buildApprovedStatements(f,org,period),code('INVALID_CLOSE_DATE'))
 const g=fixture()
 g.snapshot.voucher_count='0'
 assert.throws(()=>buildApprovedStatements(g,org,period),code('MISSING_CLOSED_VOUCHERS'))
})
