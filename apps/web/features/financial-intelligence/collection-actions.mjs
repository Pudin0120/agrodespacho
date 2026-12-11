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
 return evaluateActionsWithStress(source,policy,stress)
}
function evaluateActionsWithStress(source,policy,stress){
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

const strategyOrders=['largest_balance','longest_duration','earliest_original']
export function validateCollectionStrategyPolicy(source,p){
 check(own(p,['stress_policy','case_key','target_date','maximum_amount','maximum_remaining_gap','maximum_parties','party_ids','orders']),'INVALID_COLLECTION_STRATEGY')
 const base=validateCollectionActionPolicy(source,{stress_policy:p.stress_policy,case_key:p.case_key,actions:[]})
 check(date(p.target_date)&&p.target_date>=source.as_of&&p.target_date<source.end_exclusive&&Number.isSafeInteger(p.maximum_parties)&&p.maximum_parties>=1&&p.maximum_parties<=24,'INVALID_COLLECTION_STRATEGY_SCOPE')
 const cap=exact(p.maximum_amount),gap=exact(p.maximum_remaining_gap)
 check(cap>=0n&&gap>=0n,'INVALID_COLLECTION_STRATEGY_LIMIT')
 const known=new Set(source.parties.filter(x=>x.direction==='in').map(x=>x.party_id))
 check(Array.isArray(p.party_ids)&&p.party_ids.length<=24&&new Set(p.party_ids).size===p.party_ids.length&&p.party_ids.every(id=>typeof id==='string'&&known.has(id)),'INVALID_COLLECTION_STRATEGY_PARTIES')
 check(Array.isArray(p.orders)&&p.orders.length>=1&&p.orders.length<=strategyOrders.length&&new Set(p.orders).size===p.orders.length&&p.orders.every(x=>strategyOrders.includes(x)),'INVALID_COLLECTION_STRATEGY_ORDERS')
 return {stress_policy:base.stress_policy,case_key:base.case_key,target_date:p.target_date,maximum_amount:fmt(cap),maximum_remaining_gap:fmt(gap),maximum_parties:p.maximum_parties,party_ids:[...p.party_ids],orders:[...p.orders]}
}
export function analyzeCollectionStrategies(source,input){
 check(source?.source==='current_financial_position_exposure'&&Array.isArray(source.positions)&&source.positions.length<=12000,'INVALID_COLLECTION_STRATEGY_SOURCE')
 const policy=validateCollectionStrategyPolicy(source,input),stress=analyzeCollectionStress(source,policy.stress_policy)
 const report={schema_version:1,source:'bounded_collection_strategy_comparison',organization_id:source.organization_id,currency_code:source.currency_code,as_of:source.as_of,scope:source.scope,policy,blockers:stress.blockers,policies:{basis:'same_selected_current_position_collection_stress_case',universe:'explicit_party_subset_or_all_incoming_parties; each_order_limited_to_first_maximum_parties',action:'one_common_target_date; only_modeled_realized_dated_incoming_components_strictly_after_target_date; earliest_components_first_within_party',search:'minimum_minor_unit_amount_within_each_fixed_party_prefix_order_that_meets_maximum_remaining_gap; if_unreachable_use_smallest_amount_attaining_best_gap_within_cap',orders:'largest_eligible_balance; longest_amount_weighted_days_of_advance; earliest_original_receipt_date; deterministic_uuid_ties',limits:'amount_cap_and_party_count; no_global_optimum_or_probability_of_collection; initial_pre_flow_shortfall_cannot_be_changed',official_ledger_writes:0}}
 if(stress.status!=='calculated')return {...report,status:'blocked',baseline:null,candidates:[],frontier:[],eligible_parties:0}
 const base=stress.cases.find(c=>c.key===policy.case_key)
 check(base,'COLLECTION_STRATEGY_CASE_MISSING')
 const scenario=policy.case_key==='reference'?{buckets:Object.fromEntries(Object.keys(policy.stress_policy.alternatives[0].buckets).map(k=>[k,{realization_bps:10000,delay_days:0}]))}:policy.stress_policy.alternatives[Number(policy.case_key.split('_')[1])-1]
 const opening=exact(policy.stress_policy.opening_cash),reserve=exact(policy.stress_policy.reserve),maxAmount=exact(policy.maximum_amount),target=exact(policy.maximum_remaining_gap)
 const allowed=new Set(policy.party_ids),parties=new Map(),calendar=base.daily.map(d=>d.date),dateIndex=new Map(calendar.map((d,i)=>[d,i])),targetIndex=dateIndex.get(policy.target_date)
 check(Number.isSafeInteger(targetIndex),'COLLECTION_STRATEGY_TARGET_MISMATCH')
 for(const p of prepare(source,scenario)){
  if(p.effective<=policy.target_date||allowed.size&&!allowed.has(p.party_id))continue
  if(!parties.has(p.party_id))parties.set(p.party_id,{party_id:p.party_id,parts:[],amount:0n,duration:0n})
  const row=parties.get(p.party_id),until=dateIndex.get(p.effective)??calendar.length
  check(until>targetIndex,'COLLECTION_STRATEGY_DATE_MISMATCH')
  row.parts.push({...p,until});row.amount+=p.realized;row.duration+=p.realized*BigInt(until-targetIndex)
 }
 for(const row of parties.values())row.parts.sort((a,b)=>a.effective.localeCompare(b.effective)||a.key.localeCompare(b.key))
 const order=(a,b,method)=>{
  if(method==='largest_balance'&&a.amount!==b.amount)return a.amount>b.amount?-1:1
  if(method==='longest_duration'){const x=a.duration*b.amount,y=b.duration*a.amount;if(x!==y)return x>y?-1:1}
  if(method==='earliest_original'&&a.parts[0].effective!==b.parts[0].effective)return a.parts[0].effective.localeCompare(b.parts[0].effective)
  return a.party_id.localeCompare(b.party_id)
 }
 const baselineBalances=base.daily.map(d=>exact(d.balance)),initialGap=max(0n,reserve-opening)
 const candidates=policy.orders.map(method=>{
  const ranked=[...parties.values()].sort((a,b)=>order(a,b,method)).slice(0,policy.maximum_parties)
  const capacity=ranked.reduce((n,r)=>n+r.amount,0n),upper=min(capacity,maxAmount)
  // Every additional cent in a prefix adds a nonnegative balance increment
  // on a consecutive date interval. The maximum reserve gap is monotone.
  function evaluate(amount,returnActions=false){
   let remaining=amount
   const delta=Array(calendar.length+1).fill(0n),actions=[]
   for(const row of ranked){
    if(!remaining)break
    const take=min(remaining,row.amount);let left=take
    for(const p of row.parts){
     if(!left)break
     const v=min(left,p.realized);delta[targetIndex]+=v;delta[p.until]-=v;left-=v
    }
    check(left===0n,'COLLECTION_STRATEGY_ALLOCATION_MISMATCH')
    if(returnActions&&take>0n)actions.push({party_id:row.party_id,collection_date:policy.target_date,amount:fmt(take)})
    remaining-=take
   }
   check(remaining===0n,'COLLECTION_STRATEGY_CAP_MISMATCH')
   let change=0n,gap=initialGap
   for(let i=0;i<calendar.length;i++){change+=delta[i];check(change>=0n,'COLLECTION_STRATEGY_NEGATIVE_IMPROVEMENT');gap=max(gap,max(0n,reserve-baselineBalances[i]-change))}
   return {gap,actions}
  }
  const best=evaluate(upper).gap,goal=max(target,best)
  let lo=0n,hi=upper
  while(lo<hi){const mid=(lo+hi)/2n;if(evaluate(mid).gap<=goal)hi=mid;else lo=mid+1n}
  const answer=evaluate(lo,true)
  check(answer.gap<=goal&&(lo===0n||evaluate(lo-1n).gap>goal),'COLLECTION_STRATEGY_THRESHOLD_MISMATCH')
  const verification=evaluateActionsWithStress(source,validateCollectionActionPolicy(source,{stress_policy:policy.stress_policy,case_key:policy.case_key,actions:answer.actions}),stress)
  check(verification.status==='calculated'&&verification.summary&&exact(verification.summary.accelerated)===lo&&exact(verification.summary.maximum_reserve_gap)===answer.gap&&verification.actions.every(a=>exact(a.unfulfilled)===0n),'COLLECTION_STRATEGY_REPLAY_MISMATCH')
  return {method,eligible_parties:ranked.length,eligible_amount:fmt(capacity),effective_cap:fmt(upper),target_met:answer.gap<=target,amount:fmt(lo),remaining_gap:fmt(answer.gap),best_gap_within_cap:fmt(best),gap_reduction:verification.summary.gap_reduction,minimum_cash:verification.summary.minimum_cash,closing_cash:verification.summary.closing_cash,party_count:answer.actions.length,actions:answer.actions,allocation:verification.actions,daily:verification.daily}
 })
 const dominates=(a,b)=>exact(a.amount)<=exact(b.amount)&&exact(a.remaining_gap)<=exact(b.remaining_gap)&&a.party_count<=b.party_count&&(exact(a.amount)<exact(b.amount)||exact(a.remaining_gap)<exact(b.remaining_gap)||a.party_count<b.party_count)
 return {...report,status:'calculated',baseline:{key:base.key,label:base.label,maximum_reserve_gap:base.maximum_reserve_gap,initial_reserve_gap:fmt(initialGap),minimum_cash:base.minimum_cash,closing_cash:base.closing_cash},eligible_parties:parties.size,candidates,frontier:candidates.filter(a=>!candidates.some(b=>b!==a&&dominates(b,a))).map(c=>c.method)}
}

export function validateRobustCollectionActionPolicy(source,input){
 check(own(input,['stress_policy','case_keys','maximum_remaining_gap','minimum_fulfillment_bps','alternatives'])&&Array.isArray(input.case_keys)&&input.case_keys.length>=2&&input.case_keys.length<=7&&new Set(input.case_keys).size===input.case_keys.length,'INVALID_ROBUST_ACTION_POLICY')
 const stress=validateCollectionStressPolicy(input.stress_policy),known=new Set(['reference',...stress.alternatives.map((_,i)=>'alternative_'+(i+1))])
 check(input.case_keys.every(k=>known.has(k)),'INVALID_ROBUST_ACTION_CASES')
 const gap=exact(input.maximum_remaining_gap)
 check(gap>=0n&&Number.isSafeInteger(input.minimum_fulfillment_bps)&&input.minimum_fulfillment_bps>=0&&input.minimum_fulfillment_bps<=10000,'INVALID_ROBUST_ACTION_LIMITS')
 check(Array.isArray(input.alternatives)&&input.alternatives.length>=1&&input.alternatives.length<=3,'INVALID_ROBUST_ACTION_ALTERNATIVES')
 const seen=new Set()
 const alternatives=input.alternatives.map(a=>{
  check(own(a,['label','actions'])&&typeof a.label==='string'&&a.label.trim().length>=2&&a.label.trim().length<=80,'INVALID_ROBUST_ACTION_ALTERNATIVE')
  const label=a.label.trim(),key=label.normalize('NFKC').toLocaleLowerCase('es-CO');check(!seen.has(key),'DUPLICATE_ROBUST_ACTION_LABEL');seen.add(key)
  const p=validateCollectionActionPolicy(source,{stress_policy:stress,case_key:input.case_keys[0],actions:a.actions})
  return {label,actions:p.actions}
 })
 return {stress_policy:stress,case_keys:[...input.case_keys],maximum_remaining_gap:fmt(gap),minimum_fulfillment_bps:input.minimum_fulfillment_bps,alternatives}
}
export function analyzeRobustCollectionActions(source,input){
 check(source?.source==='current_financial_position_exposure'&&Array.isArray(source.positions)&&source.positions.length<=12000,'INVALID_ROBUST_ACTION_SOURCE')
 const policy=validateRobustCollectionActionPolicy(source,input),stress=analyzeCollectionStress(source,policy.stress_policy),limit=exact(policy.maximum_remaining_gap)
 const report={schema_version:1,source:'common_collection_actions_across_stress_cases',organization_id:source.organization_id,currency_code:source.currency_code,as_of:source.as_of,scope:source.scope,policy,blockers:stress.blockers,policies:{decision:'identical_requested_party_amounts_and_dates_in_every_selected_case; actual_eligible_allocation_varies_by_case',fulfillment:'minimum_fraction_per_requested_action_not_only_total; evaluated_exactly_before_display_rounding; empty_action_list_has_no_fulfillment_requirement',risk:'maximum_reserve_gap_across_selected_cases_including_preflow_opening; no_probabilities_or_guaranteed_collection',comparison:'frontier_among_feasible_explicit_alternatives_minimize_requested_amount_and_worst_reserve_gap_and_number_of_parties; no_global_search',scope:'only_already_modeled_realized_dated_receipts; no_new_cash_or_changes_to_registered_obligations',official_ledger_writes:0}}
 if(stress.status!=='calculated')return {...report,status:'blocked',alternatives:[],frontier:[]}
 const alternatives=policy.alternatives.map((a,i)=>{
  const requested=a.actions.reduce((n,r)=>n+exact(r.amount),0n)
  const cases=policy.case_keys.map(case_key=>{
   const outcome=evaluateActionsWithStress(source,{stress_policy:policy.stress_policy,case_key,actions:a.actions},stress)
   check(outcome.status==='calculated'&&outcome.summary&&outcome.baseline,'ROBUST_ACTION_REPLAY_MISMATCH')
   const rows=outcome.actions.map(r=>{
    const ask=exact(r.amount),got=exact(r.accelerated)
    check(ask>0n&&got>=0n&&got<=ask&&ask===got+exact(r.unfulfilled),'ROBUST_ACTION_FULFILLMENT_MISMATCH')
    return {...r,fulfillment_bps:Number(got*10000n/ask),fulfillment_met:got*10000n>=ask*BigInt(policy.minimum_fulfillment_bps)}
   })
   const gap=exact(outcome.summary.maximum_reserve_gap),got=exact(outcome.summary.accelerated)
   check(rows.reduce((n,r)=>n+exact(r.amount),0n)===requested&&rows.reduce((n,r)=>n+exact(r.accelerated),0n)===got,'ROBUST_ACTION_TOTAL_MISMATCH')
   const fulfillment_met=rows.every(r=>r.fulfillment_met),gap_met=gap<=limit
   return {case_key,label:outcome.baseline.label,accelerated:fmt(got),unfulfilled:fmt(requested-got),minimum_action_fulfillment_bps:rows.length?Math.min(...rows.map(r=>r.fulfillment_bps)):null,remaining_gap:fmt(gap),gap_reduction:outcome.summary.gap_reduction,minimum_cash:outcome.summary.minimum_cash,closing_cash:outcome.summary.closing_cash,fulfillment_met,gap_met,feasible:fulfillment_met&&gap_met,actions:rows,daily:outcome.daily}
  })
  const worst=cases.reduce((n,c)=>max(n,exact(c.remaining_gap)),0n),unfulfilled=cases.reduce((n,c)=>max(n,exact(c.unfulfilled)),0n)
  const rates=cases.map(c=>c.minimum_action_fulfillment_bps).filter(v=>v!==null)
  return {key:'alternative_'+(i+1),label:a.label,requested:fmt(requested),party_count:a.actions.length,worst_remaining_gap:fmt(worst),maximum_unfulfilled:fmt(unfulfilled),minimum_action_fulfillment_bps:rates.length?Math.min(...rates):null,feasible:cases.every(c=>c.feasible),binding_case_keys:cases.filter(c=>exact(c.remaining_gap)===worst).map(c=>c.case_key),cases}
 })
 const feasible=alternatives.filter(a=>a.feasible)
 const dominates=(a,b)=>exact(a.requested)<=exact(b.requested)&&exact(a.worst_remaining_gap)<=exact(b.worst_remaining_gap)&&a.party_count<=b.party_count&&(exact(a.requested)<exact(b.requested)||exact(a.worst_remaining_gap)<exact(b.worst_remaining_gap)||a.party_count<b.party_count)
 return {...report,status:'calculated',alternatives,frontier:feasible.filter(a=>!feasible.some(b=>b!==a&&dominates(b,a))).map(a=>a.key)}
}
