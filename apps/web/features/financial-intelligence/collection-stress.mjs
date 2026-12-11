import {moneyToMinor as money,minorToMoney as fmt} from './foundation.mjs'
import {exposureBuckets} from './position-exposure.mjs'
const check=(ok,c)=>{if(!ok)throw Error(c)}
const own=(o,k)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===k.length&&k.every(x=>Object.hasOwn(o,x))
const buckets=Object.keys(exposureBuckets)
const exact=v=>{check(typeof v==='string','STRESS_DECIMAL_REQUIRED');return money(v)}
const later=(a,b)=>a>b?a:b
const addDays=(d,n)=>new Date(Date.parse(d+'T00:00:00Z')+n*86400000).toISOString().slice(0,10)
const max=(a,b)=>a>b?a:b
export function validateCollectionStressPolicy(p){
 check(own(p,['opening_cash','reserve','alternatives'])&&Array.isArray(p.alternatives)&&p.alternatives.length>=1&&p.alternatives.length<=6,'INVALID_COLLECTION_STRESS')
 const opening=exact(p.opening_cash),reserve=exact(p.reserve)
 check(reserve>=0n,'INVALID_COLLECTION_RESERVE')
 const seen=new Set()
 const alternatives=p.alternatives.map(a=>{
  check(own(a,['label','buckets'])&&typeof a.label==='string'&&a.label.trim().length>=2&&a.label.trim().length<=80&&own(a.buckets,buckets),'INVALID_COLLECTION_CASE')
  const label=a.label.trim(),key=label.normalize('NFKC').toLocaleLowerCase('es-CO')
  check(!seen.has(key),'DUPLICATE_COLLECTION_CASE');seen.add(key)
  return {label,buckets:Object.fromEntries(buckets.map(k=>{
   const b=a.buckets[k]
   check(own(b,['realization_bps','delay_days'])&&Number.isSafeInteger(b.realization_bps)&&b.realization_bps>=0&&b.realization_bps<=10000&&Number.isSafeInteger(b.delay_days)&&b.delay_days>=0&&b.delay_days<=365,'INVALID_COLLECTION_BUCKET')
   return [k,{realization_bps:b.realization_bps,delay_days:b.delay_days}]
  }))}
 })
 return {opening_cash:fmt(opening),reserve:fmt(reserve),alternatives}
}
export function analyzeCollectionStress(source,input){
 const policy=validateCollectionStressPolicy(input),opening=exact(policy.opening_cash),reserve=exact(policy.reserve)
 check(source?.source==='current_financial_position_exposure'&&Array.isArray(source.positions)&&source.positions.length<=12000,'INVALID_COLLECTION_SOURCE')
 const blockers=[]
 if(source.status!=='calculated'||!source.summary)blockers.push('incomplete_source')
 if(source.scope.kind!=='all')blockers.push('all_positions_required')
 if(source.other_currencies.length)blockers.push('other_currency_positions')
 const report={schema_version:1,source:'current_position_collection_stress',organization_id:source.organization_id,currency_code:source.currency_code,as_of:source.as_of,scope:source.scope,policy,blockers,policies:{opening:'explicit_user_supplied_available_cash_at_start; not_automatically_derived_or_certified',collection:'realization_and_delay_applied_to_each_dated_incoming_component_using_contractual_aging_bucket; approved_plan_and_unscheduled_components_separate',undated:'undated_unscheduled_incoming_or_outgoing_positions_remain_outside_calendar; not_imputed',outgoing:'all_dated_outflows_retained_at_current_schedule; no_discretionary_deferral',rounding:'half_up_to_minor_units_per_dated_component; deferred_unrealized_balance_not_writeoff',coverage:'all_current_positions_in_company_currency; excludes_new_operations_and_unrecorded_positions; current_read_not_frozen',risk:'daily_end_balance_only_not_intraday; reserve_gap_includes_initial_cash; scenarios_not_probabilities',opening_threshold:'reserve_minus_minimum_cumulative_net_including_zero_at_start; common_threshold_maximum_across_reference_and_selected_scenarios; no_external_funding_assumption',official_ledger_writes:0}}
 if(blockers.length)return {...report,status:'blocked',cases:[],robust:null}
 const reference={label:'Referencia · sin estrés',buckets:Object.fromEntries(buckets.map(k=>[k,{realization_bps:10000,delay_days:0}]))}
 const cases=[reference,...policy.alternatives].map((a,i)=>{
  const flows=new Map(source.daily.map(d=>[d.date,{in:0n,out:0n}]))
  let withheld=0n,laterIn=0n,laterOut=0n,undatedIn=0n,undatedOut=0n,originalIn=0n,originalOut=0n
  const bucketSummary=new Map(buckets.map(k=>[k,{dated:0n,within:0n,later:0n,withheld:0n,undated:0n}]))
  for(const r of source.positions){
   const cfg=a.buckets[r.aging_bucket],b=bucketSummary.get(r.aging_bucket)
   if(r.direction==='in')originalIn+=exact(r.balance);else originalOut+=exact(r.balance)
   for(const [raw,day] of [[r.scheduled,r.planned_date],[r.unscheduled,r.due_date]]){
    const value=exact(raw)
    if(!value)continue
    if(day===null){if(r.direction==='in'){undatedIn+=value;b.undated+=value}else undatedOut+=value;continue}
    let effective=later(day,source.as_of),amount=value
    if(r.direction==='in'){
     b.dated+=value;amount=(value*BigInt(cfg.realization_bps)+5000n)/10000n
     withheld+=value-amount;b.withheld+=value-amount;effective=addDays(effective,cfg.delay_days)
    }
    if(effective>=source.end_exclusive){if(r.direction==='in'){laterIn+=amount;b.later+=amount}else laterOut+=amount}
    else{
     check(flows.has(effective),'COLLECTION_DATE_MISMATCH')
     flows.get(effective)[r.direction]+=amount
     if(r.direction==='in')b.within+=amount
    }
   }
  }
  let balance=opening,minimum=opening,gap=max(0n,reserve-opening),first=gap>0n?source.as_of:null,received=0n,paid=0n
  const daily=[...flows].map(([date,f])=>{
   received+=f.in;paid+=f.out;balance+=f.in-f.out
   if(balance<minimum)minimum=balance
   const shortfall=max(0n,reserve-balance);if(shortfall>gap)gap=shortfall
   if(shortfall>0n&&first===null)first=date
   return {date,inflow:fmt(f.in),outflow:fmt(f.out),balance:fmt(balance),reserve_gap:fmt(shortfall)}
  })
  check(originalIn===exact(source.summary.in.balance)&&originalOut===exact(source.summary.out.balance)&&originalIn===received+laterIn+undatedIn+withheld&&originalOut===paid+laterOut+undatedOut&&balance===opening+received-paid,'COLLECTION_STRESS_RECONCILIATION_FAILED')
  if(i===0)check(daily.every((d,j)=>d.inflow===source.daily[j].inflow&&d.outflow===source.daily[j].outflow),'COLLECTION_REFERENCE_MISMATCH')
  const required=reserve+opening-minimum,openingGap=max(0n,required-opening)
  check(required>=reserve&&openingGap===gap,'COLLECTION_OPENING_THRESHOLD_MISMATCH')
  return {required_opening_cash:fmt(required),opening_cash_gap:fmt(openingGap),key:i===0?'reference':'alternative_'+i,label:a.label,received:fmt(received),paid:fmt(paid),later_in:fmt(laterIn),later_out:fmt(laterOut),undated_in:fmt(undatedIn),undated_out:fmt(undatedOut),unrealized_receipts:fmt(withheld),closing_cash:fmt(balance),minimum_cash:fmt(minimum),maximum_reserve_gap:fmt(gap),first_reserve_breach:first,feasible:gap===0n,daily,buckets:[...bucketSummary].map(([aging_bucket,b])=>{check(b.dated===b.within+b.later+b.withheld,'COLLECTION_BUCKET_MISMATCH');return {aging_bucket,dated:fmt(b.dated),within:fmt(b.within),later:fmt(b.later),withheld:fmt(b.withheld),undated:fmt(b.undated)}})}
 })
 const required=cases.reduce((n,c)=>max(n,exact(c.required_opening_cash)),0n)
 const robust={minimum_common_opening_cash:fmt(required),opening_cash_gap:fmt(max(0n,required-opening)),binding_case_keys:cases.filter(c=>exact(c.required_opening_cash)===required).map(c=>c.key),all_feasible:cases.every(c=>c.feasible)}
 check(robust.all_feasible===(opening>=required),'COLLECTION_ROBUST_OPENING_MISMATCH')
 return {...report,status:'calculated',cases,robust}
}
