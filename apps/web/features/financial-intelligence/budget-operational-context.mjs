import {nextMonth} from './closed-ledger.mjs'
import {ProjectionError} from './projection-ledger.mjs'
import {validateBudgetRecord} from './budget-governance.mjs'
const check=(ok,code)=>{if(!ok)throw new ProjectionError(code)}
const date=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T00:00:00Z'))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v
const month=v=>date(v)&&v.endsWith('-01')
const endOfMonth=m=>new Date(Date.parse(nextMonth(m)+'T00:00:00Z')-86400000).toISOString().slice(0,10)
const scale=100000000n
function number(v){
 if(v===null)return null
 check(typeof v==='string'||typeof v==='number'&&Number.isFinite(v)&&Math.abs(v)<1e12,'INVALID_OPERATING_DECIMAL')
 const s=String(v)
 check(/^-?\d{1,22}(?:\.\d{1,8})?$/.test(s),'INVALID_OPERATING_DECIMAL')
 const [w,f='']=s.replace(/^-/,'').split('.'),n=BigInt(w)*scale+BigInt(f.padEnd(8,'0'))
 return s.startsWith('-')?-n:n
}
const fmt=n=>n===null?null:(n<0n?'-':'')+String((n<0n?-n:n)/scale)+'.'+String((n<0n?-n:n)%scale).padStart(8,'0').replace(/0{1,6}$/,'')
function count(v){
 const n=typeof v==='string'&&/^\d{1,15}$/.test(v)?Number(v):v
 check(Number.isSafeInteger(n)&&n>=0,'INVALID_OPERATING_COUNT');return n
}
const monetary=['direct_sales','commissions','third_party_sales','approved_logistics_cost','known_contribution','complete_inputs_contribution']
const accounting=['operating_revenue','direct_costs','direct_contribution','operating_profit','net_profit']
export const operationalTargets=Object.freeze({dispatches:{label:'Despachos terminados',unit:'count',direction:'higher'},items:{label:'Partidas terminadas',unit:'count',direction:'higher'},shipped_kg:{label:'Peso despachado (kg)',unit:'kg',direction:'higher'},complete_inputs_percent:{label:'Partidas sin marca de incompletitud (%)',unit:'percent',direction:'higher'},known_contribution:{label:'Contribución operativa conocida',unit:'money',direction:'higher'},approved_logistics_cost:{label:'Costo logístico aprobado',unit:'money',direction:'neutral'}})
export function budgetOperationalWindow(budget,today,start,count){
 validateBudgetRecord(budget,budget.organization_id,budget.id)
 check(['approved','superseded'].includes(budget.status)&&date(today)&&month(start)&&start>=budget.start_month&&start<budget.end_month_exclusive&&[1,3,6,12].includes(count),'INVALID_BUDGET_OPERATIONAL_WINDOW')
 const result=[]
 for(let m=start;result.length<count&&m<budget.end_month_exclusive;m=nextMonth(m)){
  const end=endOfMonth(m)
  result.push({month_start:m,month_end:end,report_to:m>today?null:end<today?end:today,status:m>today?'future':end<today?'elapsed':'partial'})
 }
 return result
}
function normalizeReport(report,row,budget,today){
 check(report?.from===row.month_start&&report.to===row.report_to&&report.today===today&&report.currency===budget.currency_code&&report.dimension==='product'&&report.overview&&typeof report.overview==='object','OPERATIONAL_BUDGET_SCOPE_MISMATCH')
 const o=report.overview,items=count(o.items),dispatches=count(o.dispatches),incomplete=count(o.incomplete_items),unvalued=count(o.unvalued_items),other=count(report.other_currency_items)
 check(incomplete<=items&&unvalued<=items&&dispatches<=items,'OPERATIONAL_BUDGET_COVERAGE_MISMATCH')
 const kg=number(o.shipped_kg)
 check(kg===null||kg>=0n,'OPERATIONAL_BUDGET_WEIGHT_MISMATCH')
 const quality=items===0?null:fmt((BigInt(items-incomplete)*100n*scale+BigInt(items)/2n)/BigInt(items))
 return {items,dispatches,incomplete_items:incomplete,unvalued_items:unvalued,other_currency_items:other,shipped_kg:fmt(kg),complete_inputs_percent:quality,...Object.fromEntries(monetary.map(k=>[k,fmt(number(o[k]))]))}
}
export function buildBudgetOperationalContext(formal,today,start,count,observations){
 const b=formal?.budget,c=formal?.comparison
 check(formal?.source==='formal_budget_vs_approved_closed_ledger'&&c?.organization_id===b.organization_id&&c.scenario_revision_id===b.scenario_revision_id&&c.currency_code===b.currency_code&&c.start_month===b.start_month&&c.end_month_exclusive===b.end_month_exclusive,'BUDGET_OPERATIONAL_SOURCE_MISMATCH')
 const window=budgetOperationalWindow(b,today,start,count)
 check(Array.isArray(observations)&&observations.length===window.length,'BUDGET_OPERATIONAL_OBSERVATION_MISMATCH')
 const rows=window.map((w,i)=>{
  const m=c.months.find(v=>v.month_start===w.month_start)
  check(m,'BUDGET_OPERATIONAL_MONTH_MISSING')
  const raw=observations[i]
  let operation=null,status=w.status
  if(w.report_to===null)check(raw===null,'BUDGET_OPERATIONAL_FUTURE_REPORT')
  else if(raw===null)status='unavailable'
  else{try{operation=normalizeReport(raw,w,b,today)}catch{status='unavailable'}}
  return {...w,status,operation,accounting:{status:m.status,period_id:m.period_id,classification_version_id:m.classification_version_id,metrics:Object.fromEntries(accounting.map(k=>[k,{budget:m.metrics[k].budget,actual:m.status==='comparable'?m.metrics[k].actual:null,variance:m.status==='comparable'?m.metrics[k].variance:null}]))}}
 })
 return {schema_version:1,source:'formal_budget_with_operational_context',organization_id:b.organization_id,budget_id:b.id,budget_title:b.title,budget_status:b.status,scenario_revision_id:b.scenario_revision_id,input_sha256:b.scenario_input_sha256,currency_code:b.currency_code,as_of:today,start_month:start,rows,policies:{accounting:'approved_budget_and_approved_closed_ledger_only',operation:'completed_dispatches_in_calendar_month; current_revised_operational_aggregates; partial_current_month_not_full_month',separation:'no_subtraction_or_reconciliation_between_operational_contribution_and_accounting_profit; scope_and_recognition_differ',targets:'optional_local_management_targets_not_approved_budget; only_elapsed_months_with_complete_currency_scope_and_required_coverage_are_rated',precision:'arithmetic_on_returned_decimals_up_to_eight_places; JSON_numeric_precision_not_certified',official_ledger_writes:0}}
}
export function evaluateOperationalTargets(context,targets){
 check(context?.source==='formal_budget_with_operational_context'&&Array.isArray(targets)&&targets.length<=context.rows.length*Object.keys(operationalTargets).length,'INVALID_OPERATIONAL_TARGETS')
 const seen=new Set()
 return targets.map(t=>{
  check(t&&Object.keys(t).length===3&&typeof t.target==='string'&&Object.hasOwn(operationalTargets,t.metric),'INVALID_OPERATIONAL_TARGET')
  const row=context.rows.find(r=>r.month_start===t.month_start),def=operationalTargets[t.metric],key=t.month_start+':'+t.metric
  check(row&&!seen.has(key),'INVALID_OPERATIONAL_TARGET_SCOPE');seen.add(key)
  const value=number(t.target)
  check(value!==null&&(def.unit==='money'&&t.metric==='known_contribution'||value>=0n)&&(def.unit!=='count'||value%scale===0n)&&(def.unit!=='percent'||value<=100n*scale),'INVALID_OPERATIONAL_TARGET_VALUE')
  const op=row.operation,actual=op?number(op[t.metric]):null
  let reason=null
  if(row.status!=='elapsed')reason='month_not_complete_or_unavailable'
  else if(op.other_currency_items>0)reason='other_currency_items_excluded'
  else if(actual===null)reason='metric_unavailable'
  else if(['known_contribution','approved_logistics_cost'].includes(t.metric)&&(op.incomplete_items>0||op.unvalued_items>0))reason='incomplete_operational_inputs'
  const delta=reason?null:actual-value
  return {month_start:t.month_start,metric:t.metric,target:fmt(value),actual:fmt(actual),delta:fmt(delta),status:reason?'unrated':delta===0n?'on_target':def.direction==='neutral'?'observed':delta>0n?'above_target':'below_target',reason}
 })
}
export async function loadBudgetOperationalContext(client,formal,today,start,count){
 const b=formal.budget,window=budgetOperationalWindow(b,today,start,count),observations=[]
 for(let i=0;i<window.length;i+=3){
  const batch=await Promise.all(window.slice(i,i+3).map(async w=>{
   if(!w.report_to)return null
   try{const q=await client.rpc('bi_report',{org:b.organization_id,from_day:w.month_start,to_day:w.report_to,dimension:'product',horizon:30});return q.error?null:q.data}catch{return null}
  }))
  observations.push(...batch)
 }
 return buildBudgetOperationalContext(formal,today,start,count,observations)
}
