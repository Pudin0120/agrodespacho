import {moneyToMinor,minorToMoney} from './foundation.mjs'
import {createDriverDraft} from './operating-plan-editor.mjs'
const check=(ok,code)=>{if(!ok)throw Error(code)}
const day=v=>typeof v==='string'&&/^(?!0000)\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T00:00:00Z'))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const exact=v=>{check(typeof v==='string'&&/^-?\d{1,22}(\.\d{1,2})?$/.test(v),'INVALID_OPENING_SCHEDULE_AMOUNT');return moneyToMinor(v)}
const fmt=minorToMoney
const max=(a,b)=>a>b?a:b
const plus=(d,n)=>new Date(Date.parse(d+'T00:00:00Z')+n*86400000).toISOString().slice(0,10)
const cap=10n**24n-1n
export const openingScheduleMap=Object.freeze({customer:'trade_receivables',producer:'producer_payables',transport:'transport_payables'})
export function prepareOpeningSchedule(source,org,currency,opening,balances){
 check(source?.source==='current_financial_position_exposure'&&source.organization_id===org&&source.currency_code===currency&&source.scope.kind==='all'&&day(source.as_of)&&day(opening)&&opening.endsWith('-01')&&source.as_of>=plus(opening,-1)&&balances&&typeof balances==='object','INVALID_OPENING_SCHEDULE_SOURCE')
 const result={schema_version:1,source:'current_positions_as_opening_settlement_hypotheses',organization_id:org,currency_code:currency,as_of:source.as_of,opening_month:opening,blockers:[],excluded_unmapped_positions:0,groups:[],policies:{basis:'current_open_positions_not_closed_period_auxiliary; preopening_business_date_is_necessary_not_sufficient_for_opening_membership',mapping:'only_customer_producer_transport; explicit_user_confirmation_required; no_legacy_refund_fiscal_mapping',dates:'approved_scheduled_component_on_plan_date; remaining_on_due_date; clamp_to_later_of_opening_or_current_date; no_imputed_undated_amount',persistence:'drafts_only; source_date_in_description_not_immutable_position_lineage; compiler_v1_unchanged',official_ledger_writes:0}}
 if(source.status!=='calculated'||!source.summary||source.total_rows!==source.loaded_rows)result.blockers.push('incomplete_source')
 if(source.other_currencies.length)result.blockers.push('other_currency_positions')
 if(result.blockers.length)return result
 check(Array.isArray(source.positions)&&source.positions.length<=12000,'INVALID_OPENING_SCHEDULE_SOURCE')
 const groups=new Map(Object.entries(openingScheduleMap).map(([kind,bucket])=>[kind,{kind,bucket,opening_balance:exact(balances[bucket]),positions:0,balance:0n,postopening:0n,undated:0n,dated:0n,dates:new Map()}]))
 const seen=new Set()
 for(const p of source.positions){
  check(!seen.has(p.key)&&p.currency_code===currency&&day(p.business_date),'INVALID_OPENING_SCHEDULE_POSITION');seen.add(p.key)
  const g=groups.get(p.source_kind)
  if(!g){result.excluded_unmapped_positions++;continue}
  check(p.direction===(p.source_kind==='customer'?'in':'out'),'INVALID_OPENING_SCHEDULE_DIRECTION')
  const balance=exact(p.balance),scheduled=exact(p.scheduled),unscheduled=exact(p.unscheduled)
  check(balance>0n&&scheduled>=0n&&unscheduled>=0n&&scheduled+unscheduled===balance,'OPENING_SCHEDULE_POSITION_MISMATCH')
  g.positions++;g.balance+=balance
  if(p.business_date>=opening){g.postopening+=balance;continue}
  for(const [amount,d] of [[scheduled,p.planned_date],[unscheduled,p.due_date]]){
   if(!amount)continue
   if(d===null){g.undated+=amount;continue}
   check(day(d),'INVALID_OPENING_SCHEDULE_DATE')
   const date=max(max(d,opening),source.as_of)
   g.dates.set(date,(g.dates.get(date)??0n)+amount);g.dated+=amount
  }
 }
 result.groups=[...groups.values()].map(g=>{
  check(g.balance===g.postopening+g.undated+g.dated,'OPENING_SCHEDULE_RECONCILIATION_MISMATCH')
  return {kind:g.kind,bucket:g.bucket,opening_balance:fmt(g.opening_balance),positions:g.positions,current_balance:fmt(g.balance),postopening_excluded:fmt(g.postopening),undated_excluded:fmt(g.undated),dated_candidate:fmt(g.dated),dates:[...g.dates].sort(([a],[b])=>a.localeCompare(b)).map(([date,amount])=>({date,amount:fmt(amount)}))}
 })
 return result
}
export function previewOpeningSchedule(source,bucket,end,drafts,window=null){
 check(source?.source==='current_positions_as_opening_settlement_hypotheses'&&!source.blockers.length&&day(end)&&end>source.opening_month&&Array.isArray(drafts)&&drafts.length<=240,'INVALID_OPENING_SCHEDULE_SCOPE')
 const g=source.groups.find(g=>g.bucket===bucket);check(g,'INVALID_OPENING_SCHEDULE_BUCKET')
 const existing=drafts.filter(d=>d.kind==='opening_settlements'&&d.values?.bucket===bucket)
 const tailLimit=plus(end,730),eligible=[],excluded=[],notSelected=[]
 check(window===null||window&&day(window.from)&&day(window.to)&&window.from>=source.opening_month&&window.from<=window.to&&window.to<=tailLimit,'INVALID_OPENING_SCHEDULE_WINDOW')
 for(const d of g.dates){
  const amount=exact(d.amount);check(day(d.date)&&amount>0n&&amount<=cap,'INVALID_OPENING_SCHEDULE_DATE_AMOUNT')
  if(d.date>tailLimit)excluded.push(d)
  else if(window&&(d.date<window.from||d.date>window.to))notSelected.push(d)
  else eligible.push(d)
 }
 const total=eligible.reduce((n,d)=>n+exact(d.amount),0n),tail=eligible.filter(d=>d.date>=end).reduce((n,d)=>n+exact(d.amount),0n),outside=excluded.reduce((n,d)=>n+exact(d.amount),0n),unselected=notSelected.reduce((n,d)=>n+exact(d.amount),0n)
 check(total+outside+unselected===exact(g.dated_candidate),'OPENING_SCHEDULE_TOTAL_MISMATCH')
 const blockers=[]
 if(existing.length)blockers.push('existing_settlements')
 if(total>exact(g.opening_balance))blockers.push('exceeds_opening_balance')
 if(!eligible.length)blockers.push('no_eligible_dates')
 if(drafts.length+eligible.length>240)blockers.push('row_limit')
 return {bucket,as_of:source.as_of,opening_balance:g.opening_balance,amount:fmt(total),after_horizon:fmt(tail),outside_supported_dates:fmt(outside),unselected_dates:fmt(unselected),window,remaining_opening_balance:fmt(exact(g.opening_balance)-total),existing_rows:existing.length,rows:eligible,blockers}
}
export function buildOpeningScheduleDrafts(source,bucket,end,drafts,ids,window=null){
 const p=previewOpeningSchedule(source,bucket,end,drafts,window)
 check(!p.blockers.length&&Array.isArray(ids)&&ids.length===p.rows.length&&new Set(ids).size===ids.length&&ids.every(id=>uuid.test(id)&&!drafts.some(d=>d.id===id)),'INVALID_OPENING_SCHEDULE_IMPORT')
 return p.rows.map((row,i)=>{
  const d=createDriverDraft('opening_settlements',ids[i],row.date)
  d.label='Hipótesis saldo inicial '+bucket+' | cartera '+source.as_of
  d.values={bucket,amount:row.amount}
  return d
 })
}
