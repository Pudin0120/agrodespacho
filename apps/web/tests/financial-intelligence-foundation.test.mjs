import test from 'node:test';
import assert from 'node:assert/strict';
import {moneyToMinor,minorToMoney,reconcileClosedBaseline} from '../features/financial-intelligence/foundation.mjs';
const eq=(a,b)=>assert.equal(a,b);
const throws=(fn,code)=>assert.throws(fn,e=>String(e.message).startsWith(code));
function fixture(){
 const snapshot={organization_id:"a",period_id:"p",month_start:"2026-11-01",currency_code:"COP",closed_by:"u",closed_at:"2026-12-01T00:00:00Z",assets:"150",liabilities:"40",equity:"60",cumulative_result:"50",monthly_income:"80",monthly_cost:"20",monthly_expense:"10",debit_total:"180",credit_total:"180",purchase_clearing_balance:"0",consignment_clearing_balance:"0"};
 const values=[["cash","asset","debit","150","0","cash"],["payable","liability","credit","0","40","trade_payables"],["capital","equity","credit","0","60","contributed_capital"],["sales","income","credit","0","80","agricultural_sales"],["goods","cost","debit","20","0","agricultural_goods_cost"],["admin","expense","debit","10","0","administrative_expense"]];
 return {snapshot,rows:values.map(([account_id,account_class,normal_side,d,c])=>({organization_id:"a",period_id:"p",currency_code:"COP",account_id,account_class,normal_side,cumulative_debit:d,cumulative_credit:c,month_debit:d,month_credit:c})),mappings:values.map(v=>({organization_id:"a",account_id:v[0],bucket:v[5]}))};
}
test("exact decimal",()=>{eq(minorToMoney(moneyToMinor("9999999999999999999999.99")),"9999999999999999999999.99");eq(minorToMoney(moneyToMinor("-0.01")),"-0.01")});
test("reject rounding and numbers",()=>{throws(()=>moneyToMinor(0.1),"INVALID_DECIMAL");throws(()=>moneyToMinor("1.005"),"INVALID_DECIMAL");throws(()=>moneyToMinor("1e5"),"INVALID_DECIMAL")});
test("balanced close",()=>{const f=fixture(),r=reconcileClosedBaseline(f.snapshot,f.rows,f.mappings);eq(r.status,"reconciled");eq(r.balances.cash,"150.00");eq(r.balances.agricultural_sales,"80.00")});
test("missing mapping",()=>{const f=fixture();eq(reconcileClosedBaseline(f.snapshot,f.rows,f.mappings.slice(1)).status,"mapping_incomplete")});
test("tenant isolation",()=>{const f=fixture();f.rows[0].organization_id="b";throws(()=>reconcileClosedBaseline(f.snapshot,f.rows,f.mappings),"SCOPE_MISMATCH")});
test("period and currency isolation",()=>{const f=fixture();f.rows[0].period_id="q";throws(()=>reconcileClosedBaseline(f.snapshot,f.rows,f.mappings),"SCOPE_MISMATCH");f.rows[0].period_id="p";f.rows[0].currency_code="USD";throws(()=>reconcileClosedBaseline(f.snapshot,f.rows,f.mappings),"SCOPE_MISMATCH")});
test("tenant mapping",()=>{const f=fixture();f.mappings[0].organization_id="b";throws(()=>reconcileClosedBaseline(f.snapshot,f.rows,f.mappings),"INVALID_MAPPING")});
test("duplicate data",()=>{const f=fixture();throws(()=>reconcileClosedBaseline(f.snapshot,[...f.rows,f.rows[0]],f.mappings),"DUPLICATE_ACCOUNT");throws(()=>reconcileClosedBaseline(f.snapshot,f.rows,[...f.mappings,f.mappings[0]]),"DUPLICATE_MAPPING")});
test("wrong classification",()=>{const f=fixture();f.mappings[0].bucket="trade_payables";throws(()=>reconcileClosedBaseline(f.snapshot,f.rows,f.mappings),"ACCOUNT_CLASS_MISMATCH")});
test("unbalanced close",()=>{const f=fixture();throws(()=>reconcileClosedBaseline({...f.snapshot,assets:"149"},f.rows,f.mappings),"SNAPSHOT_EQUATION_UNBALANCED");throws(()=>reconcileClosedBaseline({...f.snapshot,credit_total:"179"},f.rows,f.mappings),"SNAPSHOT_JOURNAL_UNBALANCED")});
test("missing movement",()=>{const f=fixture();eq(reconcileClosedBaseline(f.snapshot,f.rows.slice(1),f.mappings).status,"unreconciled")});
test("monthly reconciliation",()=>{const f=fixture();f.rows[0].month_debit="149";eq(reconcileClosedBaseline(f.snapshot,f.rows,f.mappings).status,"unreconciled")});
test("contra asset",()=>{const f=fixture();f.rows[0].cumulative_debit=f.rows[0].month_debit="160";f.rows.push({...f.rows[0],account_id:"contra",normal_side:"credit",cumulative_debit:"0",month_debit:"0",cumulative_credit:"10",month_credit:"10"});f.mappings.push({organization_id:"a",account_id:"contra",bucket:"cash"});f.snapshot.debit_total=f.snapshot.credit_total="190";eq(reconcileClosedBaseline(f.snapshot,f.rows,f.mappings).status,"reconciled")});
test("impossible movement",()=>{const f=fixture();f.rows[0].month_debit="151";throws(()=>reconcileClosedBaseline(f.snapshot,f.rows,f.mappings),"INVALID_MOVEMENT")});
test("invalid date",()=>{const f=fixture();f.snapshot.month_start="2026-13-01";throws(()=>reconcileClosedBaseline(f.snapshot,f.rows,f.mappings),"INVALID_SNAPSHOT")});
