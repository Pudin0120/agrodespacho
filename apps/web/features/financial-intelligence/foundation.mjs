// Financial Intelligence 360: read-only, deterministic domain kernel.
export const taxonomy=Object.freeze({
  "cash": "asset",
  "trade_receivables": "asset",
  "producer_advances": "asset",
  "inventory": "asset",
  "tax_receivables": "asset",
  "other_current_assets": "asset",
  "property_plant_equipment": "asset",
  "intangible_assets": "asset",
  "other_noncurrent_assets": "asset",
  "trade_payables": "liability",
  "producer_payables": "liability",
  "transport_payables": "liability",
  "tax_payables": "liability",
  "short_term_debt": "liability",
  "other_current_liabilities": "liability",
  "long_term_debt": "liability",
  "other_noncurrent_liabilities": "liability",
  "contributed_capital": "equity",
  "retained_earnings": "equity",
  "other_equity": "equity",
  "agricultural_sales": "income",
  "commission_revenue": "income",
  "other_operating_revenue": "income",
  "finance_income": "income",
  "other_income": "income",
  "agricultural_goods_cost": "cost",
  "direct_logistics_cost": "cost",
  "inventory_loss_cost": "cost",
  "other_direct_cost": "cost",
  "personnel_expense": "expense",
  "administrative_expense": "expense",
  "commercial_expense": "expense",
  "depreciation_amortization": "expense",
  "finance_expense": "expense",
  "income_tax_expense": "expense",
  "other_expense": "expense"
});
function fail(code,detail=""){throw Error(detail?`${code}: ${detail}`:code)}

export function moneyToMinor(value){
 if(typeof value!=="string"||!/^[-]?\d{1,38}(?:\.\d{1,2})?$/.test(value))fail("INVALID_DECIMAL");
 const [whole,fraction=""]=value.replace(/^-/,"").split(".");
 const n=BigInt(whole)*100n+BigInt(fraction.padEnd(2,"0"));
 return value.startsWith("-")?-n:n;
}

export function minorToMoney(value){
 if(typeof value!=="bigint")fail("INVALID_MINOR");
 const abs=value<0n?-value:value;
 return `${value<0n?"-":""}${abs/100n}.${String(abs%100n).padStart(2,"0")}`;
}

function identity(v){return typeof v==="string"&&v.length>0&&v.trim()===v}

function validMonth(v){return typeof v==="string"&&/^(?!0000)\d{4}-(0[1-9]|1[0-2])-01$/.test(v)}

export function reconcileClosedBaseline(snapshot,rows,mappings){
 if(!snapshot||!identity(snapshot.organization_id)||!identity(snapshot.period_id)||!validMonth(snapshot.month_start)||!identity(snapshot.closed_by)||!identity(snapshot.closed_at)||!Number.isFinite(Date.parse(snapshot.closed_at))||! /^[A-Z]{3}$/.test(snapshot.currency_code??""))fail("INVALID_SNAPSHOT");
 if(!Array.isArray(rows)||!Array.isArray(mappings))fail("INVALID_INPUT");
 const fields=["assets","liabilities","equity","cumulative_result","monthly_income","monthly_cost","monthly_expense","debit_total","credit_total","purchase_clearing_balance","consignment_clearing_balance"];
 const s=Object.fromEntries(fields.map(k=>[k,moneyToMinor(snapshot[k])]));
 if(s.debit_total<0n||s.credit_total<0n||s.debit_total!==s.credit_total)fail("SNAPSHOT_JOURNAL_UNBALANCED");
 if(s.assets!==s.liabilities+s.equity+s.cumulative_result)fail("SNAPSHOT_EQUATION_UNBALANCED");
 const byAccount=new Map();
 for(const m of mappings){
  if(!m||!identity(m.account_id)||m.organization_id!==snapshot.organization_id||!Object.hasOwn(taxonomy,m.bucket))fail("INVALID_MAPPING");
  if(byAccount.has(m.account_id))fail("DUPLICATE_MAPPING",m.account_id);
  byAccount.set(m.account_id,m.bucket);
 }
 const totals={asset:0n,liability:0n,equity:0n,income:0n,cost:0n,expense:0n};
 const monthly={income:0n,cost:0n,expense:0n};
 const buckets=Object.fromEntries(Object.keys(taxonomy).map(k=>[k,0n]));
 const seen=new Set(),unmapped=[];let net=0n,mdTotal=0n,mcTotal=0n;
 for(const r of rows){
  if(!r||!identity(r.account_id)||r.organization_id!==snapshot.organization_id||r.period_id!==snapshot.period_id||r.currency_code!==snapshot.currency_code)fail("SCOPE_MISMATCH");
  if(seen.has(r.account_id))fail("DUPLICATE_ACCOUNT",r.account_id);seen.add(r.account_id);
  if(!Object.hasOwn(totals,r.account_class)||!["debit","credit"].includes(r.normal_side))fail("INVALID_ACCOUNT");
  const d=moneyToMinor(r.cumulative_debit),c=moneyToMinor(r.cumulative_credit),md=moneyToMinor(r.month_debit),mc=moneyToMinor(r.month_credit);
  if(d<0n||c<0n||md<0n||mc<0n||md>d||mc>c)fail("INVALID_MOVEMENT",r.account_id);
  const sign=["asset","cost","expense"].includes(r.account_class)?1n:-1n;
  net+=d-c;mdTotal+=md;mcTotal+=mc;totals[r.account_class]+=sign*(d-c);
  if(Object.hasOwn(monthly,r.account_class))monthly[r.account_class]+=sign*(md-mc);
  const bucket=byAccount.get(r.account_id);
  if(bucket===undefined){if(d!==0n||c!==0n)unmapped.push(r.account_id);}
  else{if(taxonomy[bucket]!==r.account_class)fail("ACCOUNT_CLASS_MISMATCH",r.account_id);buckets[bucket]+=sign*(d-c);}
 }
 const differences={assets:totals.asset-s.assets,liabilities:totals.liability-s.liabilities,equity:totals.equity-s.equity,cumulative_result:totals.income-totals.cost-totals.expense-s.cumulative_result,monthly_income:monthly.income-s.monthly_income,monthly_cost:monthly.cost-s.monthly_cost,monthly_expense:monthly.expense-s.monthly_expense,debit_total:mdTotal-s.debit_total,credit_total:mcTotal-s.credit_total,net_debit:net};
 const matched=Object.values(differences).every(v=>v===0n);
 const stringify=obj=>Object.fromEntries(Object.entries(obj).map(([k,v])=>[k,minorToMoney(v)]));
 return {organization_id:snapshot.organization_id,period_id:snapshot.period_id,month_start:snapshot.month_start,currency_code:snapshot.currency_code,source:"ledger_close_snapshot",status:!matched?"unreconciled":unmapped.length?"mapping_incomplete":"reconciled",account_count:seen.size,unmapped_accounts:unmapped.sort(),differences:stringify(differences),balances:stringify(buckets),clearing:{purchase:minorToMoney(s.purchase_clearing_balance),consignment:minorToMoney(s.consignment_clearing_balance)}};
}
