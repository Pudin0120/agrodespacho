import {createHash} from 'node:crypto'
import {ProjectionError} from './projection-ledger.mjs'
import {moneyToMinor,minorToMoney} from './foundation.mjs'
import {compareScenarioRevisions,parseRevisionRefs} from './scenario-comparison.mjs'
import {replayScenarioRevision} from './scenario-replay.mjs'
import {validateSeasonalPolicy,evaluateSeasonalFinancing} from './seasonal-financing.mjs'
const money=moneyToMinor,fmt=minorToMoney
const check=(ok,code)=>{if(!ok)throw new ProjectionError(code)}
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const min=xs=>xs.reduce((a,b)=>a<b?a:b)
const max=xs=>xs.reduce((a,b)=>a>b?a:b)
export function evaluateRobustSeasonalFinancing(org,replays,input){
 const policy=validateSeasonalPolicy(input)
 check(Array.isArray(replays)&&replays.length>=2&&replays.length<=5,'INVALID_ROBUST_FINANCING_SCENARIOS')
 const comparison=compareScenarioRevisions(org,replays)
 const results=replays.map(r=>evaluateSeasonalFinancing(r,policy))
 const count=policy.alternatives.length+1
 check(results.every(r=>r.cases.length===count),'ROBUST_FINANCING_CASE_MISMATCH')
 const scenarios=results.map((r,i)=>({scenario_id:r.scenario_id,revision_id:r.revision_id,input_sha256:r.input_sha256,title:comparison.variants[i].title,revision:comparison.variants[i].revision,operational_issues:comparison.variants[i].operational_issues}))
 const cases=Array.from({length:count},(_,i)=>{
  const reference=results[0].cases[i],rows=results.map((r,j)=>{
   const c=r.cases[i],s=c.summary
   check(c.key===reference.key&&JSON.stringify(c.alternative)===JSON.stringify(reference.alternative),'ROBUST_FINANCING_CASE_MISMATCH')
   for(const k of ['new_principal','new_fee','total_new_financing_cost','new_principal_remaining','new_service_after_horizon','new_service_in_horizon'])check(s[k]===reference.summary[k],'ROBUST_FINANCING_CONTRACT_MISMATCH')
   return {revision_id:r.revision_id,scenario_id:r.scenario_id,title:scenarios[j].title,minimum_cash:s.minimum_cash,closing_cash:s.closing_cash,maximum_reserve_gap:s.maximum_reserve_gap,maximum_funding_gap:s.maximum_funding_gap,coverage_breach_months:s.coverage_breach_months,coverage_unknown_months:s.coverage_unknown_months,aggregate_coverage:s.aggregate_coverage,blockers:s.blockers,feasible:s.feasible,months:c.months.map(m=>({month_start:m.month_start,cash_minimum:m.cash_minimum,cash_closing:m.cash_closing,reserve_gap:m.reserve_gap,coverage:m.coverage}))}
  })
  const worst=min(rows.map(r=>money(r.minimum_cash))),gap=max(rows.map(r=>money(r.maximum_reserve_gap))),closing=min(rows.map(r=>money(r.closing_cash)))
  return {key:reference.key,alternative:reference.alternative,new_principal:reference.summary.new_principal,total_new_financing_cost:reference.summary.total_new_financing_cost,new_service_after_horizon:reference.summary.new_service_after_horizon,new_principal_remaining:reference.summary.new_principal_remaining,worst_minimum_cash:fmt(worst),worst_closing_cash:fmt(closing),maximum_reserve_gap:fmt(gap),binding_revision_ids:rows.filter(r=>money(r.minimum_cash)===worst).map(r=>r.revision_id),feasible_all:rows.every(r=>r.feasible),feasible_count:rows.filter(r=>r.feasible).length,unknown_coverage_scenarios:rows.filter(r=>r.coverage_unknown_months>0).length,rows}
 })
 const feasible=cases.filter(c=>c.feasible_all),costKeys=['new_principal','total_new_financing_cost','new_service_after_horizon']
 const dominates=(a,b)=>costKeys.every(k=>money(a[k])<=money(b[k]))&&money(a.worst_minimum_cash)>=money(b.worst_minimum_cash)&&(costKeys.some(k=>money(a[k])<money(b[k]))||money(a.worst_minimum_cash)>money(b.worst_minimum_cash))
 const frontier=feasible.filter(a=>!feasible.some(b=>b.key!==a.key&&dominates(b,a))).map(a=>a.key)
 const report={schema_version:1,source:'common_seasonal_financing_across_pinned_scenarios',organization_id:org,currency_code:comparison.currency_code,classification_version_id:comparison.classification_version_id,period_id:comparison.period_id,start_month:comparison.start_month,end_month_exclusive:comparison.end_month_exclusive,policy,scenarios,cases,frontier,status:feasible.length?'robust_feasible':'no_common_feasible_case',policies:{scope:'same_opening_balance_currency_horizon_and_approved_classification; fixed_credit_contract_applied_independently_to_each_revision',risk:'no_probabilities_or_averaging; all_selected_scenarios_must_satisfy_limits',coverage:'explicit_operating_cash_before_explicit_interest_over_explicit_service; missing_classification_blocks_required_threshold',frontier:'feasible_in_every_scenario; minimize_principal_cost_tail_service_maximize_worst_minimum_cash',timing:'same_draw_month_and_repayment_schedule_in_every_scenario',limits:'only_selected_scenarios; does_not_guarantee_liquidity_in_unmodeled_conditions',official_ledger_writes:0}}
 return {...report,fingerprint:createHash('sha256').update(JSON.stringify(report),'utf8').digest('hex')}
}
export async function loadRobustSeasonalFinancing(client,org,refs,policy){
 check(typeof org==='string'&&uuid.test(org),'INVALID_SEASONAL_SCOPE')
 const parsed=parseRevisionRefs(refs.map(r=>r.scenario_id+':'+r.revision_id))
 const replays=await Promise.all(parsed.map(r=>replayScenarioRevision(client,org,r.scenario_id,r.revision_id)))
 check(replays.every(Boolean),'COMPARISON_REVISION_NOT_FOUND')
 return evaluateRobustSeasonalFinancing(org,replays,policy)
}
