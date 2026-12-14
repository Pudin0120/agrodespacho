import {moneyToMinor,minorToMoney,taxonomy} from './foundation.mjs'
import {nextMonth} from './closed-ledger.mjs'
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const balanceKeys=["cash","trade_receivables","producer_advances","inventory","tax_receivables","other_current_assets","property_plant_equipment","intangible_assets","other_noncurrent_assets","trade_payables","producer_payables","transport_payables","tax_payables","short_term_debt","other_current_liabilities","long_term_debt","other_noncurrent_liabilities","contributed_capital","retained_earnings","other_equity"]
const resultKeys=["agricultural_sales","commission_revenue","other_operating_revenue","finance_income","other_income","agricultural_goods_cost","direct_logistics_cost","inventory_loss_cost","other_direct_cost","personnel_expense","administrative_expense","commercial_expense","depreciation_amortization","finance_expense","income_tax_expense","other_expense"]
const cashCategories=["operating","investing","financing"]
const assetCurrent=["cash","trade_receivables","producer_advances","inventory","tax_receivables","other_current_assets"]
const liabilityCurrent=["trade_payables","producer_payables","transport_payables","tax_payables","short_term_debt","other_current_liabilities"]
const monitored=["trade_receivables","producer_advances","inventory","trade_payables","producer_payables","transport_payables","tax_payables","short_term_debt","long_term_debt","other_current_liabilities","other_noncurrent_liabilities","property_plant_equipment","intangible_assets"]
const debtBuckets=["short_term_debt","long_term_debt"]
const operatingRevenue=["agricultural_sales","commission_revenue","other_operating_revenue"]
const expenseBuckets=["personnel_expense","administrative_expense","commercial_expense","finance_expense","income_tax_expense","other_expense"]
export class ProjectionError extends Error{constructor(code,detail=null){super(code);this.name="ProjectionError";this.code=code;this.detail=detail}}

function check(ok,code,detail=null){if(!ok)throw new ProjectionError(code,detail)}

function validId(v){return typeof v==="string"&&uuid.test(v)}

function exactObject(v,fields,code="INVALID_EVENT_PAYLOAD"){check(v&&typeof v==="object"&&!Array.isArray(v)&&Object.keys(v).length===fields.length&&fields.every(k=>Object.hasOwn(v,k)),code)}

function amount(v,allowZero=false){check(typeof v==="string"&&/^\d{1,22}(?:\.\d{1,2})?$/.test(v),"INVALID_PROJECTED_AMOUNT");const n=moneyToMinor(v);check(allowZero?n>=0n:n>0n,"INVALID_PROJECTED_AMOUNT");return n}

function choose(v,allowed){check(typeof v==="string"&&allowed.includes(v),"INVALID_PROJECTED_BUCKET");return v}

function day(v){if(typeof v!=="string"||!/^(?!0000)\d{4}-\d{2}-\d{2}$/.test(v))return false;const d=new Date(v+"T00:00:00Z");return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===v}

function zero(keys){return Object.fromEntries(keys.map(k=>[k,0n]))}

function serialize(obj){return Object.fromEntries(Object.entries(obj).map(([k,v])=>[k,minorToMoney(v)]))}

function signFor(k){return ["asset","cost","expense"].includes(taxonomy[k])?1n:-1n}

function total(obj,keys){return keys.reduce((n,k)=>n+obj[k],0n)}

function totalClass(obj,cls){return total(obj,Object.keys(obj).filter(k=>taxonomy[k]===cls))}

export function compileProjectedEvent(event){
 exactObject(event,["id","business_date","sequence","kind","description","payload"],"INVALID_PROJECTED_EVENT");
 check(validId(event.id)&&day(event.business_date)&&Number.isSafeInteger(event.sequence)&&event.sequence>=1&&event.sequence<=1000000&&typeof event.description==="string"&&event.description.trim().length>=3&&event.description.length<=250&&typeof event.kind==="string","INVALID_PROJECTED_EVENT");
 const p=event.payload,lines=[],flow=zero(cashCategories);
 const add=(bucket,debit,credit)=>{if(debit!==0n||credit!==0n)lines.push({bucket,debit,credit})};
 const dr=(k,n)=>add(k,n,0n),cr=(k,n)=>add(k,0n,n);
 const pay=(bucket,n,category)=>{cr(bucket,n);if(bucket==="cash")flow[category]-=n};
 const receive=(bucket,n,category)=>{dr(bucket,n);if(bucket==="cash")flow[category]+=n};
 let n,t,k,b,i;
 switch(event.kind){
 case "sale":
  exactObject(p,["revenue_bucket","payment_bucket","net_amount","output_tax"]);k=choose(p.revenue_bucket,operatingRevenue);b=choose(p.payment_bucket,["cash","trade_receivables"]);n=amount(p.net_amount);t=amount(p.output_tax,true);
  receive(b,n+t,"operating");cr(k,n);cr("tax_payables",t);break;
 case "collection":
  exactObject(p,["amount"]);n=amount(p.amount);receive("cash",n,"operating");cr("trade_receivables",n);break;
 case "inventory_purchase":
  exactObject(p,["payment_bucket","net_amount","recoverable_tax"]);b=choose(p.payment_bucket,["cash","trade_payables","producer_payables"]);n=amount(p.net_amount);t=amount(p.recoverable_tax,true);
  dr("inventory",n);dr("tax_receivables",t);pay(b,n+t,"operating");break;
 case "cost_of_sale":
  exactObject(p,["amount"]);n=amount(p.amount);dr("agricultural_goods_cost",n);cr("inventory",n);break;
 case "expense":
  exactObject(p,["expense_bucket","payment_bucket","net_amount","recoverable_tax","cash_flow"]);k=choose(p.expense_bucket,expenseBuckets);b=choose(p.payment_bucket,["cash","trade_payables","transport_payables","tax_payables","other_current_liabilities"]);n=amount(p.net_amount);t=amount(p.recoverable_tax,true);
  i=choose(p.cash_flow,k==="finance_expense"?["operating","financing"]:["operating"]);
  dr(k,n);dr("tax_receivables",t);pay(b,n+t,i);break;
 case "liability_payment":
  exactObject(p,["liability_bucket","amount","cash_flow"]);k=choose(p.liability_bucket,["trade_payables","producer_payables","transport_payables","tax_payables","other_current_liabilities","other_noncurrent_liabilities"]);n=amount(p.amount);i=choose(p.cash_flow,cashCategories);
  dr(k,n);pay("cash",n,i);break;
 case "loan_draw":
  exactObject(p,["debt_bucket","amount"]);k=choose(p.debt_bucket,debtBuckets);n=amount(p.amount);receive("cash",n,"financing");cr(k,n);break;
 case "loan_repayment":
  exactObject(p,["debt_bucket","principal","interest","interest_cash_flow"]);k=choose(p.debt_bucket,debtBuckets);n=amount(p.principal,true);t=amount(p.interest,true);i=choose(p.interest_cash_flow,["operating","financing"]);
  check(n+t>0n,"INVALID_PROJECTED_AMOUNT");dr(k,n);dr("finance_expense",t);cr("cash",n+t);flow.financing-=n;flow[i]-=t;break;
 case "capex":
  exactObject(p,["asset_bucket","payment_bucket","net_amount","recoverable_tax"]);k=choose(p.asset_bucket,["property_plant_equipment","intangible_assets"]);b=choose(p.payment_bucket,["cash","trade_payables","other_noncurrent_liabilities"]);n=amount(p.net_amount);t=amount(p.recoverable_tax,true);
  dr(k,n);dr("tax_receivables",t);pay(b,n+t,"investing");break;
 case "depreciation":
  exactObject(p,["asset_bucket","amount"]);k=choose(p.asset_bucket,["property_plant_equipment","intangible_assets"]);n=amount(p.amount);dr("depreciation_amortization",n);cr(k,n);break;
 case "capital_contribution":
  exactObject(p,["amount"]);n=amount(p.amount);receive("cash",n,"financing");cr("contributed_capital",n);break;
 case "dividend":
  exactObject(p,["amount"]);n=amount(p.amount);dr("retained_earnings",n);pay("cash",n,"financing");break;
 case "debt_reclassification":
  exactObject(p,["amount"]);n=amount(p.amount);dr("long_term_debt",n);cr("short_term_debt",n);break;
 case "manual":
  exactObject(p,["lines","cash_flow"]);
  check(Array.isArray(p.lines)&&p.lines.length>=2&&p.lines.length<=36,"INVALID_PROJECTED_LINES");
  for(const l of p.lines){exactObject(l,["bucket","debit","credit"]);check(typeof l.bucket==='string'&&Object.hasOwn(taxonomy,l.bucket),"INVALID_PROJECTED_BUCKET");const d=amount(l.debit,true),c=amount(l.credit,true);check((d>0n&&c===0n)||(c>0n&&d===0n),"INVALID_PROJECTED_LINE");add(l.bucket,d,c)}
  i=choose(p.cash_flow,["none",...cashCategories]);const movement=lines.filter(l=>l.bucket==="cash").reduce((v,l)=>v+l.debit-l.credit,0n);check((movement===0n)===(i==="none"),"CASH_FLOW_CLASSIFICATION_MISMATCH");if(i!=="none")flow[i]=movement;break;
 default:throw new ProjectionError("UNSUPPORTED_PROJECTED_EVENT");
 }
 const seen=new Set();let debit=0n,credit=0n,cash=0n;
 for(const l of lines){check(!seen.has(l.bucket),"DUPLICATE_PROJECTED_BUCKET",l.bucket);seen.add(l.bucket);check(Object.hasOwn(taxonomy,l.bucket)&&((l.debit>0n&&l.credit===0n)||(l.credit>0n&&l.debit===0n)),"INVALID_PROJECTED_LINE");debit+=l.debit;credit+=l.credit;if(l.bucket==="cash")cash+=l.debit-l.credit}
 check(lines.length>=2&&debit>0n&&debit===credit,"PROJECTED_VOUCHER_UNBALANCED");
 check(total(flow,cashCategories)===cash,"CASH_FLOW_CLASSIFICATION_MISMATCH");
 return {id:event.id.toLowerCase(),business_date:event.business_date,sequence:event.sequence,kind:event.kind,description:event.description.trim(),lines,debit,credit,flow,cash};
}

function openingFrom(statement,scenario){
 check(statement?.schema_version===1&&statement.source==="approved_closed_ledger"&&statement.classification?.status==="approved"&&statement.control?.reconciliation==="reconciled"&&statement.projection?.ready===true,"APPROVED_PROJECTION_BASE_REQUIRED");
 check(validId(statement.organization_id)&&validId(statement.period_id)&&validId(statement.classification.id)&&statement.classification.organization_id===statement.organization_id&&statement.classification.period_id===statement.period_id&&statement.projection.classification_version_id===statement.classification.id&&/^[A-Z]{3}$/.test(statement.currency_code),"PROJECTION_BASE_SCOPE_MISMATCH");
 check(day(statement.month_start)&&statement.month_start.endsWith("-01")&&statement.projection.opening_month===nextMonth(statement.month_start),"INVALID_PROJECTION_OPENING_MONTH");
 exactObject(scenario,["id","organization_id","classification_version_id","months","events"],"INVALID_SCENARIO");
 check(validId(scenario.id)&&scenario.organization_id===statement.organization_id&&scenario.classification_version_id===statement.classification.id&&Number.isSafeInteger(scenario.months)&&scenario.months>=1&&scenario.months<=36&&Array.isArray(scenario.events)&&scenario.events.length<=2000,"INVALID_SCENARIO");
 const supplied=statement.projection.opening_balances;exactObject(supplied,balanceKeys,"INVALID_OPENING_BALANCES");const state=Object.fromEntries(balanceKeys.map(k=>[k,moneyToMinor(supplied[k])]));
 check(state.cash>=0n&&totalClass(state,"asset")===totalClass(state,"liability")+totalClass(state,"equity"),"UNBALANCED_OPENING");
 return state;
}

function sheet(state){
 const a=totalClass(state,"asset"),l=totalClass(state,"liability"),e=totalClass(state,"equity"),ca=total(state,assetCurrent),cl=total(state,liabilityCurrent);
 return {...serialize({total_assets:a,current_assets:ca,noncurrent_assets:a-ca,total_liabilities:l,current_liabilities:cl,noncurrent_liabilities:l-cl,total_equity:e,working_capital:ca-cl,equation_difference:a-l-e}),buckets:serialize(state)};
}

function projectedIncome(p){
 const income=totalClass(p,"income"),cost=totalClass(p,"cost"),expenses=totalClass(p,"expense"),revenue=total(p,operatingRevenue),opExpense=total(p,["personnel_expense","administrative_expense","commercial_expense","depreciation_amortization","other_expense"]),opProfit=revenue-cost-opExpense,net=income-cost-expenses;
 return {...serialize({total_income:income,total_costs:cost,total_expenses:expenses,operating_revenue:revenue,direct_contribution:revenue-cost,operating_expenses:opExpense,operating_profit:opProfit,operating_profit_before_depreciation_amortization:opProfit+p.depreciation_amortization,finance_net:p.finance_income-p.finance_expense,other_income:p.other_income,income_tax:p.income_tax_expense,net_profit:net}),buckets:serialize(p)};
}

export function runProjectionLedger(statement,scenario){
 const state=openingFrom(statement,scenario),opening={...state},months=[],monthIds=[];
 let cursor=statement.projection.opening_month;
 for(let i=0;i<scenario.months;i++){check(day(cursor)&&cursor.endsWith("-01"),"INVALID_PROJECTION_HORIZON");monthIds.push(cursor);cursor=nextMonth(cursor)}
 const until=cursor,byMonth=new Map(monthIds.map(k=>[k,[]])),ids=new Set(),orderKeys=new Set();
 for(const event of scenario.events){
  const v=compileProjectedEvent(event),month=v.business_date.slice(0,7)+"-01",order=v.business_date+":"+v.sequence;
  check(byMonth.has(month),"EVENT_OUTSIDE_PROJECTION_HORIZON",event.id);check(!ids.has(v.id),"DUPLICATE_PROJECTED_EVENT",v.id);check(!orderKeys.has(order),"DUPLICATE_PROJECTED_SEQUENCE",order);
  ids.add(v.id);orderKeys.add(order);byMonth.get(month).push(v);
 }
 let overallMin=state.cash,overallProfit=0n,totalFlow=zero(cashCategories),totalDebits=0n,totalCredits=0n,operationalIssues=0;
 const vouchers=[];
 for(const month of monthIds){
  const items=byMonth.get(month).sort((a,b)=>a.business_date.localeCompare(b.business_date)||a.sequence-b.sequence),profit=zero(resultKeys),flow=zero(cashCategories),openingCash=state.cash,begin={...state},violations=new Map();
  let minCash=state.cash,debit=0n,credit=0n;
  const checkBalances=(eventId,date)=>{for(const bucket of monitored)if(state[bucket]<0n&&!violations.has(bucket))violations.set(bucket,{bucket,first_event_id:eventId,business_date:date,balance:minorToMoney(state[bucket])})};
  checkBalances(null,month);
  for(const v of items){
   for(const l of v.lines){const target=Object.hasOwn(state,l.bucket)?state:profit;target[l.bucket]+=signFor(l.bucket)*(l.debit-l.credit)}
   debit+=v.debit;credit+=v.credit;for(const cat of cashCategories)flow[cat]+=v.flow[cat];if(state.cash<minCash)minCash=state.cash;checkBalances(v.id,v.business_date);
   const pendingProfit=totalClass(profit,"income")-totalClass(profit,"cost")-totalClass(profit,"expense");
   check(totalClass(state,"asset")===totalClass(state,"liability")+totalClass(state,"equity")+pendingProfit,"PROJECTED_EQUATION_MISMATCH",v.id);
   vouchers.push({id:v.id,business_date:v.business_date,sequence:v.sequence,kind:v.kind,description:v.description,lines:v.lines.map(l=>({bucket:l.bucket,debit:minorToMoney(l.debit),credit:minorToMoney(l.credit)})),total_debit:minorToMoney(v.debit),total_credit:minorToMoney(v.credit),cash_flow:serialize(v.flow),cash_effect:minorToMoney(v.cash)});
  }
  const net=totalClass(profit,"income")-totalClass(profit,"cost")-totalClass(profit,"expense");state.retained_earnings+=net;
  check(totalClass(state,"asset")===totalClass(state,"liability")+totalClass(state,"equity")&&debit===credit&&state.cash-openingCash===total(flow,cashCategories),"PROJECTED_MONTH_RECONCILIATION_FAILED",month);
  if(minCash<overallMin)overallMin=minCash;overallProfit+=net;totalDebits+=debit;totalCredits+=credit;for(const cat of cashCategories)totalFlow[cat]+=flow[cat];operationalIssues+=violations.size;
  months.push({month_start:month,opening_balance_sheet:sheet(begin),balance_sheet:sheet(state),income_statement:projectedIncome(profit),cash_flow:{...serialize(flow),opening_cash:minorToMoney(openingCash),closing_cash:minorToMoney(state.cash),minimum_cash:minorToMoney(minCash),funding_gap:minorToMoney(minCash<0n?-minCash:0n),net_cash_movement:minorToMoney(state.cash-openingCash)},control:{event_count:items.length,total_debit:minorToMoney(debit),total_credit:minorToMoney(credit),simulated_retained_earnings_transfer:minorToMoney(net),violations:[...violations.values()],reconciled:true}});
 }
 check(state.cash-opening.cash===total(totalFlow,cashCategories)&&totalDebits===totalCredits,"PROJECTED_HORIZON_RECONCILIATION_FAILED");
 return {schema_version:1,source:"prospective_simulation_only",organization_id:statement.organization_id,scenario_id:scenario.id.toLowerCase(),classification_version_id:statement.classification.id,source_period_id:statement.period_id,currency_code:statement.currency_code,start_month:monthIds[0],end_month_exclusive:until,status:operationalIssues?"requires_review":overallMin<0n?"cash_shortfall":"balanced",months,vouchers,summary:{event_count:vouchers.length,opening_balance_sheet:sheet(opening),closing_balance_sheet:sheet(state),total_net_profit:minorToMoney(overallProfit),total_debit:minorToMoney(totalDebits),total_credit:minorToMoney(totalCredits),cash_flow:{...serialize(totalFlow),opening_cash:minorToMoney(opening.cash),closing_cash:minorToMoney(state.cash),minimum_cash:minorToMoney(overallMin),maximum_funding_gap:minorToMoney(overallMin<0n?-overallMin:0n)},operational_issues:operationalIssues,official_ledger_writes:0}};
}
