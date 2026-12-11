import {moneyToMinor,minorToMoney} from './foundation.mjs'
import {ProjectionError} from './projection-ledger.mjs'
const money=moneyToMinor,fmt=minorToMoney
const check=(ok,code)=>{if(!ok)throw new ProjectionError(code)}
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/
const own=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k))
const overhead=['personnel_expense','administrative_expense','commercial_expense','depreciation_amortization','other_expense']
const unallocated='unallocated'
const abs=n=>n<0n?-n:n
const pct=(n,d)=>d<=0n?null:fmt((n<0n?-1n:1n)*((abs(n)*10000n+d/2n)/d))
export function defaultLinePolicy(economics){
 return {groups:[{id:'line_1',label:'Línea comercial 1'}],sales:economics.sales_rows.map(s=>({source_id:s.source_id,group_id:unallocated})),expenses:economics.expense_rows.filter(e=>overhead.includes(e.expense_bucket)).map(e=>({source_id:e.source_id,method:'unallocated',group_id:null}))}
}
export function validateLinePolicy(e,p){
 check(e?.source==='verified_operating_source_economics'&&Array.isArray(e.sales_rows)&&Array.isArray(e.expense_rows)&&e.sales_rows.length+e.expense_rows.length<=240,'INVALID_LINE_ECONOMICS')
 check(own(p,['groups','sales','expenses'])&&Array.isArray(p.groups)&&p.groups.length>=1&&p.groups.length<=12&&Array.isArray(p.sales)&&Array.isArray(p.expenses),'INVALID_LINE_POLICY')
 const ids=new Set(),names=new Set()
 const groups=p.groups.map(g=>{
  check(own(g,['id','label'])&&typeof g.id==='string'&&/^line_[a-z0-9_]{1,30}$/.test(g.id)&&!ids.has(g.id)&&typeof g.label==='string'&&g.label.trim().length>=2&&g.label.trim().length<=80,'INVALID_LINE_GROUP')
  const label=g.label.trim(),name=label.normalize('NFKC').toLocaleLowerCase('es-CO')
  check(!names.has(name),'DUPLICATE_LINE_LABEL')
  ids.add(g.id);names.add(name);return {id:g.id,label}
 })
 const saleIds=new Set(e.sales_rows.map(s=>s.source_id)),expenseIds=new Set(e.expense_rows.filter(x=>overhead.includes(x.expense_bucket)).map(x=>x.source_id))
 check(saleIds.size===e.sales_rows.length&&p.sales.length===saleIds.size&&p.expenses.length===expenseIds.size,'LINE_ASSIGNMENT_SCOPE_MISMATCH')
 const sales=p.sales.map(s=>{
  check(own(s,['source_id','group_id'])&&uuid.test(s.source_id)&&saleIds.delete(s.source_id)&&(s.group_id===unallocated||ids.has(s.group_id)),'INVALID_SALE_ASSIGNMENT')
  return {...s}
 }).sort((a,b)=>a.source_id.localeCompare(b.source_id))
 const expenses=p.expenses.map(s=>{
  check(own(s,['source_id','method','group_id'])&&uuid.test(s.source_id)&&expenseIds.delete(s.source_id)&&['direct','revenue_month','unallocated'].includes(s.method)&&(s.method==='direct'?ids.has(s.group_id):s.group_id===null),'INVALID_EXPENSE_ASSIGNMENT')
  return {...s}
 }).sort((a,b)=>a.source_id.localeCompare(b.source_id))
 check(!saleIds.size&&!expenseIds.size,'LINE_ASSIGNMENT_SCOPE_MISMATCH')
 return {groups,sales,expenses}
}
function allocation(amount,weights){
 check(amount>=0n&&weights.every(w=>w.value>=0n),'INVALID_LINE_ALLOCATION')
 const total=weights.reduce((n,w)=>n+w.value,0n)
 if(total===0n)return [{group_id:unallocated,amount}]
 const parts=weights.filter(w=>w.value>0n).map(w=>({group_id:w.group_id,amount:amount*w.value/total,remainder:amount*w.value%total}))
 let residual=amount-parts.reduce((n,w)=>n+w.amount,0n)
 const sorted=[...parts].sort((a,b)=>a.remainder===b.remainder?a.group_id.localeCompare(b.group_id):a.remainder>b.remainder?-1:1)
 for(const p of sorted){if(!residual)break;p.amount++;residual--}
 check(residual===0n&&parts.reduce((n,p)=>n+p.amount,0n)===amount,'LINE_ALLOCATION_RECONCILIATION_FAILED')
 return parts.map(({group_id,amount})=>({group_id,amount}))
}
const empty=()=>({revenue:0n,cost:0n,expense:0n,collected:0n,tail:0n,gross:0n,sales_count:0})
function output(x){
 const contribution=x.revenue-x.cost,result=contribution-x.expense
 return {sales_count:x.sales_count,net_sales:fmt(x.revenue),direct_cost:fmt(x.cost),direct_contribution:fmt(contribution),assigned_operating_expense:fmt(x.expense),operating_result:fmt(result),margin_percent:pct(result,x.revenue),gross_receivable:fmt(x.gross),collections_in_horizon:fmt(x.collected),collections_after_horizon:fmt(x.tail)}
}
export function analyzeLineProfitability(e,input){
 const policy=validateLinePolicy(e,input),groups=[...policy.groups,{id:unallocated,label:'Sin asignar'}],months=e.months.map(m=>m.month_start)
 const table=new Map(months.map(m=>[m,new Map(groups.map(g=>[g.id,empty()]))]))
 check(table.size===months.length&&months.length>=1&&months.length<=36,'INVALID_LINE_MONTHS')
 const salesMap=new Map(policy.sales.map(s=>[s.source_id,s.group_id])),expenseMap=new Map(policy.expenses.map(s=>[s.source_id,s]))
 for(const s of e.sales_rows){
  const group_id=salesMap.get(s.source_id),month=s.date.slice(0,7)+'-01',cell=table.get(month)?.get(group_id)
  check(cell,'LINE_SALE_SCOPE_MISMATCH')
  const revenue=money(s.net_sales),cost=money(s.direct_cost),gross=money(s.gross_receivable),collected=money(s.collections_in_horizon),tail=money(s.collections_after_horizon)
  check(revenue>=0n&&cost>=0n&&gross===revenue+money(s.output_tax)&&gross===collected+tail&&collected>=0n&&tail>=0n,'LINE_SALES_RECONCILIATION_FAILED')
  cell.revenue+=revenue;cell.cost+=cost;cell.collected+=collected;cell.tail+=tail;cell.gross+=gross;cell.sales_count++
 }
 const expenseAllocations=[]
 for(const eRow of e.expense_rows.filter(x=>overhead.includes(x.expense_bucket))){
  const month=eRow.date.slice(0,7)+'-01',cells=table.get(month),p=expenseMap.get(eRow.source_id),amount=money(eRow.net_expense)
  check(cells&&p&&amount>=0n,'LINE_EXPENSE_SCOPE_MISMATCH')
  const weights=groups.map(g=>({group_id:g.id,value:cells.get(g.id).revenue}))
  const totalWeight=weights.reduce((n,w)=>n+w.value,0n)
  const parts=p.method==='direct'?[{group_id:p.group_id,amount}]:p.method==='revenue_month'?allocation(amount,weights):[{group_id:unallocated,amount}]
  for(const part of parts)cells.get(part.group_id).expense+=part.amount
  expenseAllocations.push({source_id:eRow.source_id,label:eRow.label,month_start:month,expense_bucket:eRow.expense_bucket,net_expense:eRow.net_expense,method:p.method,fallback:p.method==='revenue_month'&&totalWeight===0n?'no_month_revenue':null,parts:parts.map(x=>({group_id:x.group_id,amount:fmt(x.amount)}))})
 }
 const total=new Map(groups.map(g=>[g.id,empty()]))
 const byMonth=months.map((month,i)=>{
  const cells=table.get(month),sum=empty()
  for(const g of groups){
   const x=cells.get(g.id),t=total.get(g.id)
   for(const k of Object.keys(x)){t[k]+=x[k];sum[k]+=x[k]}
  }
  const actual=e.months[i].source,v=output(sum)
  check(v.net_sales===actual.operating_revenue&&v.direct_cost===actual.direct_costs&&v.assigned_operating_expense===actual.operating_expenses&&v.operating_result===actual.operating_profit,'LINE_MONTH_RECONCILIATION_FAILED')
  return {month_start:month,groups:groups.map(g=>({group_id:g.id,...output(cells.get(g.id))})),total:v,manual_operating_result:e.months[i].manual.operating_profit,projected_operating_result:e.months[i].projected.operating_profit}
 })
 const sum=empty()
 for(const t of total.values())for(const k of Object.keys(t))sum[k]+=t[k]
 const result=output(sum)
 check(result.net_sales===e.summary.source.operating_revenue&&result.direct_cost===e.summary.source.direct_costs&&result.assigned_operating_expense===e.summary.source.operating_expenses&&result.operating_result===e.summary.source.operating_profit&&result.gross_receivable===e.sales_summary.gross_receivable&&result.collections_in_horizon===e.sales_summary.collections_in_horizon&&result.collections_after_horizon===e.sales_summary.collections_after_horizon,'LINE_HORIZON_RECONCILIATION_FAILED')
 check(money(result.operating_result)+money(e.summary.manual.operating_profit)===money(e.summary.projected.operating_profit),'LINE_MANUAL_BRIDGE_FAILED')
 return {schema_version:1,source:'management_line_profitability_hypotheses',organization_id:e.organization_id,scenario_id:e.scenario_id,revision_id:e.revision_id,input_sha256:e.input_sha256,currency_code:e.currency_code,start_month:e.start_month,end_month_exclusive:e.end_month_exclusive,policy,groups:groups.map(g=>({group_id:g.id,label:g.label,...output(total.get(g.id))})),months:byMonth,expense_allocations:expenseAllocations,summary:{...result,manual_operating_result:e.summary.manual.operating_profit,projected_operating_result:e.summary.projected.operating_profit},policies:{scope:'user_defined_management_groups_not_verified_product_customer_or_branch_dimensions',expense:'only_generated_operating_expenses; exclude_finance_income_tax_other_income_and_manual_adjustments',allocation:'explicit_direct_or_monthly_net_revenue_weighted_including_unassigned_sales; exact_largest_remainder_cents; zero_revenue_to_unallocated',collections:'gross_receipts_including_tax; grouped_by_sale_accrual_month_not_receipt_month',quantity:'not_aggregated_because_units_are_not_homogeneous',manual:'unallocated_independent_operating_result_bridge',official_ledger_writes:0}}
}
