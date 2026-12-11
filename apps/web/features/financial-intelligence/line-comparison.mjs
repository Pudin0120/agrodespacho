import {moneyToMinor,minorToMoney} from './foundation.mjs'
import {ProjectionError} from './projection-ledger.mjs'
import {defaultLinePolicy,validateLinePolicy,analyzeLineProfitability} from './line-profitability.mjs'
const check=(ok,code)=>{if(!ok)throw new ProjectionError(code)}
const money=moneyToMinor,fmt=minorToMoney
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
const keys=['net_sales','direct_cost','direct_contribution','assigned_operating_expense','operating_result','gross_receivable','collections_in_horizon','collections_after_horizon']
const difference=(a,b)=>Object.fromEntries(keys.map(k=>[k,fmt(money(a[k])-money(b[k]))]))
const own=(o,ks)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===ks.length&&ks.every(k=>Object.hasOwn(o,k))
export function defaultLineComparisonPolicy(sources){
 check(Array.isArray(sources)&&sources.length>=2&&sources.length<=5,'INVALID_LINE_COMPARISON')
 const groups=[{id:'line_1',label:'Línea comercial 1'}]
 return {groups,revisions:sources.map(e=>{const p=defaultLinePolicy(e);return {revision_id:e.revision_id,sales:p.sales,expenses:p.expenses}})}
}
export function validateLineComparisonPolicy(sources,input){
 check(own(input,['groups','revisions'])&&Array.isArray(sources)&&sources.length>=2&&sources.length<=5&&Array.isArray(input.revisions)&&input.revisions.length===sources.length,'INVALID_LINE_COMPARISON_POLICY')
 const ids=new Set(sources.map(s=>s.revision_id))
 check(ids.size===sources.length,'DUPLICATE_LINE_COMPARISON_REVISION')
 const revisions=input.revisions.map(r=>{
  check(own(r,['revision_id','sales','expenses'])&&ids.delete(r.revision_id),'INVALID_LINE_COMPARISON_REVISION')
  const e=sources.find(s=>s.revision_id===r.revision_id)
  const p=validateLinePolicy(e,{groups:input.groups,sales:r.sales,expenses:r.expenses})
  return {revision_id:r.revision_id,sales:p.sales,expenses:p.expenses}
 })
 const p=validateLinePolicy(sources[0],{groups:input.groups,sales:revisions.find(r=>r.revision_id===sources[0].revision_id).sales,expenses:revisions.find(r=>r.revision_id===sources[0].revision_id).expenses})
 return {groups:p.groups,revisions:sources.map(e=>revisions.find(r=>r.revision_id===e.revision_id))}
}
export function compareLineProfitability(comparison,sources,input){
 check(comparison?.source==='pinned_scenario_comparison'&&Array.isArray(sources)&&sources.length>=2&&sources.length<=5&&comparison.variants.length===sources.length,'INVALID_LINE_COMPARISON')
 const p=validateLineComparisonPolicy(sources,input)
 check(sources.every((e,i)=>e.organization_id===comparison.organization_id&&e.classification_version_id===comparison.classification_version_id&&e.currency_code===comparison.currency_code&&e.start_month===comparison.start_month&&e.end_month_exclusive===comparison.end_month_exclusive&&e.revision_id===comparison.variants[i].revision_id&&e.scenario_id===comparison.variants[i].scenario_id&&e.input_sha256===comparison.variants[i].input_sha256),'LINE_COMPARISON_SCOPE_MISMATCH')
 const results=sources.map((e,i)=>analyzeLineProfitability(e,{groups:p.groups,sales:p.revisions[i].sales,expenses:p.revisions[i].expenses}))
 const base=results[0],groups=base.groups.map(g=>({group_id:g.group_id,label:g.label}))
 const variants=results.map((r,i)=>{
  const v=comparison.variants[i],manual=fmt(money(r.summary.manual_operating_result)-money(base.summary.manual_operating_result)),projected=fmt(money(r.summary.projected_operating_result)-money(base.summary.projected_operating_result))
  check(r.summary.projected_operating_result===v.horizon.operating_profit.alternative&&projected===v.horizon.operating_profit.delta,'LINE_COMPARISON_RESULT_MISMATCH')
  const rows=r.groups.map((g,j)=>{
   const b=base.groups[j]
   check(g.group_id===b.group_id&&g.label===b.label,'LINE_COMPARISON_GROUP_MISMATCH')
   const d=difference(g,b)
   // Exact signed variance bridge: change in sales less changes in direct costs and overhead.
   check(money(d.operating_result)===money(d.net_sales)-money(d.direct_cost)-money(d.assigned_operating_expense),'LINE_COMPARISON_BRIDGE_MISMATCH')
   return {group_id:g.group_id,reference:b,alternative:g,delta:d,margin_change_pp:g.margin_percent===null||b.margin_percent===null?null:fmt(money(g.margin_percent)-money(b.margin_percent))}
  })
  check(rows.reduce((n,g)=>n+money(g.delta.operating_result),0n)+money(manual)===money(projected),'LINE_COMPARISON_BRIDGE_MISMATCH')
  const months=r.months.map((m,j)=>{
   const b=base.months[j]
   check(m.month_start===b.month_start&&m.projected_operating_result===v.months[j].metrics.operating_profit.alternative,'LINE_COMPARISON_MONTH_MISMATCH')
   const rows=m.groups.map((g,k)=>{check(g.group_id===b.groups[k].group_id,'LINE_COMPARISON_GROUP_MISMATCH');return {group_id:g.group_id,delta:difference(g,b.groups[k]),reference:g.group_id===b.groups[k].group_id?b.groups[k]:null,alternative:g}})
   const manual=fmt(money(m.manual_operating_result)-money(b.manual_operating_result)),projected=fmt(money(m.projected_operating_result)-money(b.projected_operating_result))
   check(rows.reduce((n,g)=>n+money(g.delta.operating_result),0n)+money(manual)===money(projected),'LINE_COMPARISON_MONTH_MISMATCH')
   return {month_start:m.month_start,groups:rows,manual_delta:manual,projected_delta:projected}
  })
  return {revision_id:r.revision_id,scenario_id:r.scenario_id,input_sha256:r.input_sha256,title:v.title,revision:v.revision,groups:rows,months,summary:{reference:base.summary,alternative:r.summary,delta:difference(r.summary,base.summary),manual_delta:manual,projected_delta:projected},expense_allocations:r.expense_allocations}
 })
 return {schema_version:1,source:'pinned_management_line_comparison',organization_id:comparison.organization_id,classification_version_id:comparison.classification_version_id,period_id:comparison.period_id,currency_code:comparison.currency_code,start_month:comparison.start_month,end_month_exclusive:comparison.end_month_exclusive,reference_revision_id:comparison.reference_revision_id,policy:p,groups,variants,policies:{scope:'same_approved_opening_and_horizon; explicit_common_management_groups_not_verified_product_dimensions',delta:'alternative_minus_reference; exact_minor_unit_reconciliation',margin:'difference_of_displayed_rounded_margin_percentages_in_percentage_points',allocation:'independent_explicit_assignments_each_revision; unassigned_retained; monthly_revenue_allocation_may_change_between_revisions',manual:'independent_operating_result_bridge; never_allocated',causality:'changes_in_assignments_and_business_assumptions_both_affect_variance; not_causal_price_volume_decomposition',official_ledger_writes:0}}
}
export function copyMatchingLineAssignments(sources,input,from,to){
 const p=validateLineComparisonPolicy(sources,input),a=p.revisions.find(r=>r.revision_id===from),b=p.revisions.find(r=>r.revision_id===to)
 check(a&&b&&from!==to,'INVALID_LINE_COPY_SCOPE')
 const ea=sources.find(e=>e.revision_id===from),eb=sources.find(e=>e.revision_id===to)
 const sa=new Map(ea.sales_rows.map(s=>[s.source_id,s])),sb=new Map(eb.sales_rows.map(s=>[s.source_id,s])),xa=new Map(ea.expense_rows.map(s=>[s.source_id,s])),xb=new Map(eb.expense_rows.map(s=>[s.source_id,s]))
 // Stable identifiers alone do not prove economic equivalence. Only copy
 // assignments with matching category and label, and require explicit user action.
 let sales=0,expenses=0
 const next={...b,sales:b.sales.map(s=>{
  const old=a.sales.find(x=>x.source_id===s.source_id),x=sa.get(s.source_id),y=sb.get(s.source_id)
  if(!old||!x||!y||x.revenue_bucket!==y.revenue_bucket||x.label!==y.label)return s
  sales++;return {...old}
 }),expenses:b.expenses.map(s=>{
  const old=a.expenses.find(x=>x.source_id===s.source_id),x=xa.get(s.source_id),y=xb.get(s.source_id)
  if(!old||!x||!y||x.expense_bucket!==y.expense_bucket||x.label!==y.label)return s
  expenses++;return {...old}
 })}
 return {policy:validateLineComparisonPolicy(sources,{...p,revisions:p.revisions.map(r=>r.revision_id===to?next:r)}),sales,expenses}
}
