import {moneyToMinor as money,minorToMoney as fmt} from './foundation.mjs'
import {validateCollectionStressPolicy,analyzeCollectionStress} from './collection-stress.mjs'
const check=(ok,c)=>{if(!ok)throw Error(c)}
const own=(o,k)=>!!o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===k.length&&k.every(x=>Object.hasOwn(o,x))
const min=(a,b)=>a<b?a:b,max=(a,b)=>a>b?a:b
const addDays=(d,n)=>new Date(Date.parse(d+'T00:00:00Z')+n*86400000).toISOString().slice(0,10)
const date=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T00:00:00Z'))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const exact=v=>{check(typeof v==='string','COLLECTION_ACTION_DECIMAL_REQUIRED');return money(v)}
// Dated incoming components retain the exact rounding convention of the stress engine.
// A proposed acceleration moves only previously modeled realized cash; it never creates revenue.
function prepare(source,scenario){
 const parts=[]
 for(const r of source.positions)if(r.direction==='in'){
  const cfg=scenario.buckets[r.aging_bucket]
  for(const [component,raw,day] of [['scheduled',r.scheduled,r.planned_date],['unscheduled',r.unscheduled,r.due_date]]){
   const balance=exact(raw)
   if(balance===0n||day===null)continue
   const effective=addDays(max(day,source.as_of),cfg.delay_days),realized=(balance*BigInt(cfg.realization_bps)+5000n)/10000n
   if(realized>0n)parts.push({key:r.key+':'+component,position_key:r.key,party_id:r.party_id,component,balance,realized,effective})
  }
 }
 return parts
}
export function validateCollectionActionPolicy(source,p){
 check(own(p,['stress_policy','case_key','actions'])&&Array.isArray(p.actions)&&p.actions.length<=24,'INVALID_COLLECTION_ACTION_POLICY')
 const stress=validateCollectionStressPolicy(p.stress_policy)
 check(typeof p.case_key==='string'&&(p.case_key==='reference'||stress.alternatives.some((_,i)=>p.case_key==='alternative_'+(i+1))),'INVALID_COLLECTION_ACTION_CASE')
 const ids=new Set(source.parties.filter(r=>r.direction==='in').map(r=>r.party_id)),seen=new Set()
 const actions=p.actions.map(a=>{
  check(own(a,['party_id','collection_date','amount'])&&uuid.test(a.party_id)&&ids.has(a.party_id)&&!seen.has(a.party_id)&&date(a.collection_date)&&a.collection_date>=source.as_of&&a.collection_date<source.end_exclusive,'INVALID_COLLECTION_ACTION')
  seen.add(a.party_id);const amount=exact(a.amount);check(amount>0n,'INVALID_COLLECTION_ACTION_AMOUNT')
  return {party_id:a.party_id,collection_date:a.collection_date,amount:fmt(amount)}
 })
 return {stress_policy:stress,case_key:p.case_key,actions}
}
export function analyzeCollectionActions(source,input){
 check(source?.source==='current_financial_position_exposure'&&Array.isArray(source.positions)&&source.positions.length<=12000,'INVALID_COLLECTION_ACTION_SOURCE')
 const policy=validateCollectionActionPolicy(source,input),stress=analyzeCollectionStress(source,policy.stress_policy)
 const report={schema_version:1,source:'current_position_collection_acceleration',organization_id:source.organization_id,currency_code:source.currency_code,as_of:source.as_of,scope:source.scope,policy,blockers:stress.blockers,policies:{basis:'same_current_exposure_and_selected_collection_stress_case',action:'hypothetical_acceleration_of_already_realized_dated_receipts_only; no_new_cash_from_unrealized_or_undated_balances',allocation:'per_party_one_action; earliest_modeled_dates_first_then_stable_component_key; partial_amount_allowed',timing:'strictly_earlier_than_original_modeled_date; within_horizon; outflows_unchanged',unfulfilled:'requested_amount_above_eligible_realized_receipts_is_reported_not_created',interpretation:'not_a_collection_commitment_or_payment_plan; no_counterparty_contact_or_legal_enforcement',official_ledger_writes:0}}
 if(stress.status!=='calculated')return {...report,status:'blocked',baseline:null,summary:null,actions:[],daily:[],priorities:[]}
 const base=stress.cases.find(c=>c.key===policy.case_key)
 check(base,'COLLECTION_ACTION_CASE_MISSING')
 const scenario=policy.case_key==='reference'?{buckets:Object.fromEntries(Object.keys(policy.stress_policy.alternatives[0].buckets).map(k=>[k,{realization_bps:10000,delay_days:0}]))}:policy.stress_policy.alternatives[Number(policy.case_key.split('_')[1])-1]
 const parts=prepare(source,scenario),opening=exact(policy.stress_policy.opening_cash),reserve=exact(policy.stress_policy.reserve)
 const flows=new Map(base.daily.map(d=>[d.date,{in:exact(d.inflow),out:exact(d.outflow),added:0n,removed:0n}]))
 const byParty=new Map()
 for(const p of parts){if(!byParty.has(p.party_id))byParty.set(p.party_id,[]);byParty.get(p.party_id).push(p)}
 for(const list of byParty.values())list.sort((a,b)=>a.effective.localeCompare(b.effective)||a.key.localeCompare(b.key))
 let shifted=0n,fromLater=0n
 const actions=policy.actions.map(a=>{
  const request=exact(a.amount),eligible=(byParty.get(a.party_id)??[]).filter(p=>p.effective>a.collection_date)
  const available=eligible.reduce((n,p)=>n+p.realized,0n)
  let remaining=request,accelerated=0n,later=0n
  const allocations=[]
  for(const p of eligible){
   if(remaining===0n)break
   const take=min(remaining,p.realized)
   const original=flows.get(p.effective)
   if(original){original.removed+=take;check(original.removed<=original.in,'COLLECTION_ACTION_DOUBLE_COUNT')}
   else{check(p.effective>=source.end_exclusive,'COLLECTION_ACTION_DATE_MISMATCH');later+=take}
   flows.get(a.collection_date).added+=take
   accelerated+=take;remaining-=take
   allocations.push({position_key:p.position_key,component:p.component,original_date:p.effective,new_date:a.collection_date,amount:fmt(take)})
  }
  shifted+=accelerated;fromLater+=later
  check(accelerated===min(request,available)&&request===accelerated+remaining,'COLLECTION_ACTION_ALLOCATION_MISMATCH')
  return {...a,eligible_amount:fmt(available),accelerated:fmt(accelerated),from_after_horizon:fmt(later),unfulfilled:fmt(remaining),allocations}
 })
 let balance=opening,minimum=opening,received=0n,paid=0n,first=opening<reserve?source.as_of:null
 const daily=[...flows].map(([date,f])=>{
  const incoming=f.in+f.added-f.removed
  check(incoming>=0n,'COLLECTION_ACTION_NEGATIVE_INFLOW')
  received+=incoming;paid+=f.out;balance+=incoming-f.out;minimum=min(minimum,balance)
  if(balance<reserve&&first===null)first=date
  const reference=base.daily.find(d=>d.date===date)
  return {date,inflow:fmt(incoming),outflow:fmt(f.out),accelerated_in:fmt(f.added),removed_original_in:fmt(f.removed),balance:fmt(balance),baseline_balance:reference.balance,improvement:fmt(balance-exact(reference.balance)),reserve_gap:fmt(max(0n,reserve-balance))}
 })
 check(received===exact(base.received)+fromLater&&paid===exact(base.paid)&&balance===opening+received-paid&&fromLater<=exact(base.later_in),'COLLECTION_ACTION_RECONCILIATION_FAILED')
 const critical=base.first_reserve_breach
 const initial_reserve_gap=fmt(max(0n,reserve-opening))
 // Opportunities are measured against the unmodified selected stress trajectory.
 // They are not ranked by creditworthiness or claimed likelihood of recovery.
 const priorities=critical===null?[]:[...byParty].map(([party_id,list])=>{
  const candidates=list.filter(p=>p.effective>critical)
  const eligible=candidates.reduce((n,p)=>n+p.realized,0n),after=candidates.filter(p=>p.effective>=source.end_exclusive).reduce((n,p)=>n+p.realized,0n)
  return {party_id,eligible,after,components:candidates.length}
 }).filter(p=>p.eligible>0n).sort((a,b)=>a.eligible===b.eligible?a.party_id.localeCompare(b.party_id):a.eligible>b.eligible?-1:1).map(p=>({party_id:p.party_id,eligible_amount:fmt(p.eligible),after_horizon:fmt(p.after),components:p.components,target_date:critical}))
 const summary={initial_reserve_gap,accelerated:fmt(shifted),from_after_horizon:fmt(fromLater),received:fmt(received),paid:fmt(paid),later_in:fmt(exact(base.later_in)-fromLater),unrealized_receipts:base.unrealized_receipts,undated_in:base.undated_in,undated_out:base.undated_out,closing_cash:fmt(balance),minimum_cash:fmt(minimum),maximum_reserve_gap:fmt(max(0n,reserve-minimum)),gap_reduction:fmt(exact(base.maximum_reserve_gap)-max(0n,reserve-minimum)),first_reserve_breach:first,feasible:minimum>=reserve}
 check(exact(summary.gap_reduction)>=0n,'COLLECTION_ACTION_RESERVE_REGRESSION')
 return {...report,status:'calculated',baseline:{key:base.key,label:base.label,received:base.received,minimum_cash:base.minimum_cash,closing_cash:base.closing_cash,maximum_reserve_gap:base.maximum_reserve_gap,first_reserve_breach:critical},summary,actions,daily,priorities}
}
