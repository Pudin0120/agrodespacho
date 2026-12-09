import {createHash} from 'node:crypto'
import {moneyToMinor,minorToMoney} from './foundation.mjs'
import {ProjectionError} from './projection-ledger.mjs'
import {validateFacility,parseFacilityParams,sizeLiquidityFacility,simulateLiquidityFacility} from './liquidity-facility.mjs'
import {prepareMonteCarloPaths,parseMonteCarloParams,validateMonteCarlo,empiricalMoneyDistribution} from './monte-carlo.mjs'
import {simultaneousSamplingMargin} from './sampling-diagnostics.mjs'
import {replayScenarioRevision} from './scenario-replay.mjs'
import {loadApprovedStatements} from './historical-statements.mjs'
const check=(ok,code,detail=null)=>{if(!ok)throw new ProjectionError(code,detail)}
const money=moneyToMinor,fmt=minorToMoney
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
export function validateSampleCoverageTarget(v){
 check(Number.isSafeInteger(v)&&v>=1&&v<=10000,'INVALID_CREDIT_COVERAGE_TARGET')
 return v
}
export function parseMonteCarloFacilityParams(q){
 const values=q.getAll('target_coverage_bps')
 check(values.length===1&&/^\d{1,5}$/.test(values[0]),'INVALID_CREDIT_COVERAGE_TARGET')
 return {simulation:parseMonteCarloParams(q),facility:parseFacilityParams(q),target_coverage_bps:validateSampleCoverageTarget(Number(values[0]))}
}
// An individually verified minimum is a threshold for the entire fixed path.
// All larger limits produce the same unconstrained path, while a smaller
// limit must fail. Unknown trajectories cannot count as verified coverage.
export function selectSampleCreditLimit(rows,samples,ceiling,targetInput){
 const target=validateSampleCoverageTarget(targetInput)
 check(Number.isSafeInteger(samples)&&samples>=16&&samples<=128&&Array.isArray(rows)&&rows.length>=1&&rows.length<=samples,'INVALID_CREDIT_SAMPLE')
 const cap=money(validateFacility({reserve:'0',credit_limit:ceiling,annual_rate_bps:0,repay_surplus:true}).credit_limit)
 let known=0,insufficient=0,unknown=0
 const feasible=[]
 for(const row of rows){
  check(row&&Number.isSafeInteger(row.count)&&row.count>0&&row.count<=samples,'INVALID_CREDIT_SAMPLE')
  if(row.status==='minimum_verified'){
   const limit=money(row.minimum_limit)
   check(limit>=0n&&limit<=cap,'INVALID_CREDIT_SAMPLE_LIMIT')
   feasible.push({limit,count:row.count});known+=row.count
  }else{
   check(row.minimum_limit===null,'INVALID_CREDIT_SAMPLE_LIMIT')
   if(row.status==='ceiling_insufficient')insufficient+=row.count
   else if(row.status==='invalid_assumption')unknown+=row.count
   else throw new ProjectionError('INVALID_CREDIT_SAMPLE_STATUS')
  }
 }
 check(known+insufficient+unknown===samples,'CREDIT_SAMPLE_MASS_FAILED')
 const required=Math.ceil(samples*target/10000)
 const atCeiling={verified_covered:known,verified_uncovered:insufficient,unknown,lower_count:known,upper_count:known+unknown}
 if(known<required)return {status:known+unknown>=required?'target_unknown':'ceiling_insufficient',target_coverage_bps:target,required_samples:required,samples,ceiling:fmt(cap),minimum_limit:null,at_ceiling:atCeiling,at_minimum:null,predecessor:null}
 feasible.sort((a,b)=>a.limit<b.limit?-1:a.limit>b.limit?1:0)
 let cumulative=0,minimum=null
 for(const r of feasible){cumulative+=r.count;if(cumulative>=required){minimum=r.limit;break}}
 check(minimum!==null,'CREDIT_SAMPLE_THRESHOLD_FAILED')
 const coveredAt=limit=>feasible.reduce((n,r)=>n+(r.limit<=limit?r.count:0),0)
 const covered=coveredAt(minimum)
 const before=minimum===0n?null:coveredAt(minimum-1n)
 check(covered>=required&&(before===null||before<required),'CREDIT_SAMPLE_BOUNDARY_FAILED')
 return {status:'target_verified',target_coverage_bps:target,required_samples:required,samples,ceiling:fmt(cap),minimum_limit:fmt(minimum),at_ceiling:atCeiling,at_minimum:{verified_covered:covered,verified_uncovered:samples-covered-unknown,unknown,lower_count:covered,upper_count:covered+unknown},predecessor:before===null?null:{credit_limit:fmt(minimum-1n),verified_covered:before,upper_count:before+unknown,required_samples:required}}
}
// DKW-Massart: one-sided uniform CDF bound for each of the lower and
// upper threshold variables. A union bound gives simultaneous 95% coverage
// over every candidate cap, including a cap selected after observing samples.
// Unknown paths use +infinity for the lower CDF and zero for the upper CDF;
// ceiling-insufficient paths are above the ceiling in both constructions.
export function analyzeCreditCoverageBand(rows,samples,ceiling,targetInput){
 const target=validateSampleCoverageTarget(targetInput),selection=selectSampleCreditLimit(rows,samples,ceiling,target)
 const cap=money(selection.ceiling),margin=simultaneousSamplingMargin(samples,1,9500)
 const limits=[...new Set(['0.00',selection.ceiling,...rows.filter(r=>r.status==='minimum_verified').map(r=>fmt(money(r.minimum_limit)))])].map(money).sort((a,b)=>a<b?-1:a>b?1:0)
 const unknown=selection.at_ceiling.unknown
 const point=limit=>{
  check(limit>=0n&&limit<=cap,'CREDIT_BAND_SCOPE_FAILED')
  const covered=rows.reduce((n,r)=>n+(r.status==='minimum_verified'&&money(r.minimum_limit)<=limit?r.count:0),0)
  const lower=Math.floor(covered*10000/samples),upper=Math.ceil((covered+unknown)*10000/samples)
  return {credit_limit:fmt(limit),verified_covered:covered,unknown_count:unknown,empirical_lower_bps:lower,empirical_upper_bps:upper,conditional_lower_bps:Math.max(0,lower-margin),conditional_upper_bps:Math.min(10000,upper+margin)}
 }
 const curve=limits.map(point),at_ceiling=curve.at(-1)
 check(at_ceiling.credit_limit===selection.ceiling&&at_ceiling.verified_covered===selection.at_ceiling.verified_covered,'CREDIT_BAND_SCOPE_FAILED')
 const chosen=curve.find(p=>p.conditional_lower_bps>=target)??null
 const predecessor=chosen&&money(chosen.credit_limit)>0n?point(money(chosen.credit_limit)-1n):null
 check(!predecessor||predecessor.conditional_lower_bps<target,'CREDIT_BAND_BOUNDARY_FAILED')
 return {schema_version:1,source:'conditional_uniform_credit_coverage_band',confidence_bps:9500,target_coverage_bps:target,samples,margin_bps:margin,status:chosen?'conditional_target_met':at_ceiling.conditional_upper_bps<target?'conditional_ceiling_below_target':'conditional_target_not_demonstrated',minimum_limit:chosen?.credit_limit??null,at_minimum:chosen,predecessor,at_ceiling,curve,policies:{method:'two_one_sided_dkw_massart_bounds_with_union_bound',scope:'simultaneous_all_credit_caps_between_zero_and_evaluated_ceiling',assumptions:'ideal_iid_draws_from_user_specified_model; conditional_not_calibrated_market_risk',unknown:'lower_threshold_infinity_upper_threshold_zero; insufficient_threshold_above_ceiling',decision:'minimum_cap_whose_conservative_lower_band_meets_target; not_a_bank_guarantee',official_ledger_writes:0}}
}
const monthDistributionKeys=['draws','repayments','interest_paid','closing_cash','closing_principal','peak_principal','reserve_gap']
function reconcileFacilityMonths(summary,months,calendar){
 check(summary&&Array.isArray(months)&&months.length===calendar.length&&months.length>0,'CREDIT_MONTH_SCOPE_FAILED')
 let lastCash=summary.opening_cash,lastPrincipal='0.00',draws=0n,repayments=0n,interest=0n,peak=0n,min=null,breachDays=0,negativeDays=0
 for(let i=0;i<months.length;i++){
  const m=months[i]
  check(m.month_start===calendar[i]&&m.opening_cash===lastCash&&m.opening_principal===lastPrincipal,'CREDIT_MONTH_CONTINUITY_FAILED',m.month_start)
  const d=money(m.draws),r=money(m.repayments),j=money(m.interest_paid),p=money(m.peak_principal),low=money(m.minimum_cash)
  check(d>=0n&&r>=0n&&j>=0n&&p>=money(m.closing_principal)&&p>=money(m.opening_principal)&&money(m.closing_principal)>=0n&&Number.isSafeInteger(m.breach_days)&&m.breach_days>=0&&Number.isSafeInteger(m.negative_days)&&m.negative_days>=0&&m.negative_days<=m.breach_days&&money(m.reserve_gap)>=0n&&(m.breach_days===0)===(money(m.reserve_gap)===0n),'CREDIT_MONTH_VALUE_FAILED',m.month_start)
  check(money(m.closing_cash)-money(m.opening_cash)===money(m.baseline_net_movement)+d-r-j&&money(m.closing_principal)-money(m.opening_principal)===d-r,'CREDIT_MONTH_RECONCILIATION_FAILED',m.month_start)
  lastCash=m.closing_cash;lastPrincipal=m.closing_principal;draws+=d;repayments+=r;interest+=j;peak=p>peak?p:peak;min=min===null||low<min?low:min;breachDays+=m.breach_days;negativeDays+=m.negative_days
 }
 check(lastCash===summary.closing_cash&&lastPrincipal===summary.closing_principal&&fmt(draws)===summary.total_draws&&fmt(repayments)===summary.total_repayments&&fmt(interest)===summary.total_interest&&fmt(peak)===summary.peak_principal&&fmt(min)===summary.minimum_cash&&breachDays===summary.breach_days&&negativeDays===summary.negative_days,'CREDIT_MONTH_HORIZON_FAILED')
}
function summarizeFacilityMonths(outcomes,calendar,samples,hasSelected){
 const invalid=outcomes.filter(r=>r.status==='invalid_assumption').reduce((n,r)=>n+r.count,0)
 for(const r of outcomes){
  if(r.ceiling_summary)reconcileFacilityMonths(r.ceiling_summary,r.ceiling_months,calendar)
  else check(r.ceiling_months===null&&r.status==='invalid_assumption','CREDIT_MONTH_SCOPE_FAILED')
  if(hasSelected&&r.ceiling_summary)reconcileFacilityMonths(r.selected_summary,r.selected_months,calendar)
  else check(r.selected_months===null,'CREDIT_MONTH_SCOPE_FAILED')
 }
 function mode(i,field){
  const horizonField=field==='ceiling_months'?'ceiling_summary':'selected_summary'
  const valid=outcomes.filter(r=>r[field]!==null)
  const covered=valid.filter(r=>r[field][i].breach_days===0).reduce((n,r)=>n+r.count,0)
  const uncovered=valid.filter(r=>r[field][i].breach_days>0).reduce((n,r)=>n+r.count,0)
  const negatives=valid.filter(r=>r[field][i].negative_days>0).reduce((n,r)=>n+r.count,0)
  const horizonUncovered=valid.filter(r=>r[horizonField].breach_days>0).reduce((n,r)=>n+r.count,0)
  check(covered+uncovered+invalid===samples&&negatives<=uncovered&&uncovered<=horizonUncovered,'CREDIT_MONTH_SAMPLE_COVERAGE_FAILED')
  return {verified_covered:covered,verified_uncovered:uncovered,unknown:invalid,lower_count:covered,upper_count:covered+invalid,negative_cash_samples:negatives,distributions:invalid?null:Object.fromEntries(monthDistributionKeys.map(k=>[k,empiricalMoneyDistribution(valid.map(r=>({amount:r[field][i][k],count:r.count})))]))}
 }
 return calendar.map((month_start,i)=>({month_start,ceiling:mode(i,'ceiling_months'),selected:hasSelected?mode(i,'selected_months'):null}))
}
const distributionKeys=['peak_principal','closing_principal','total_interest','closing_cash','maximum_reserve_gap','maximum_funding_gap']
export function evaluateMonteCarloFacility(statement,replay,input){
 check(input&&typeof input==='object'&&Object.keys(input).length===3,'INVALID_MONTE_CARLO_FACILITY')
 const simulation=validateMonteCarlo(input.simulation),facility=validateFacility(input.facility),target=validateSampleCoverageTarget(input.target_coverage_bps)
 const prepared=prepareMonteCarloPaths(statement,replay,simulation,6),r=replay.revision
 let evaluations=0
 const outcomes=Array.from(prepared.paths(),({compiled,...row})=>{
  if(!compiled)return {...row,minimum_limit:null,ceiling_summary:null,minimum_summary:null,selected_summary:null,ceiling_months:null,selected_months:null,predecessor:null}
  // No catch here: errors in credit sizing are internal errors, not stochastic
  // invalid operating assumptions.
  const sizing=sizeLiquidityFacility(compiled.projection,facility)
  evaluations+=sizing.evaluations
  check(sizing.ceiling_policy.credit_limit===facility.credit_limit&&sizing.ceiling_summary.reconciled===true,'CREDIT_SAMPLE_REPLAY_FAILED')
  return {...row,status:sizing.status,minimum_limit:sizing.minimum_limit,ceiling_summary:sizing.ceiling_summary,minimum_summary:sizing.minimum_result?.summary??null,selected_summary:null,ceiling_months:sizing.minimum_result?.months??sizing.ceiling_result?.months??null,selected_months:null,predecessor:sizing.predecessor}
 })
 const selection=selectSampleCreditLimit(outcomes,simulation.samples,facility.credit_limit,target)
 const coverage_band=analyzeCreditCoverageBand(outcomes,simulation.samples,facility.credit_limit,target)
 const invalid=selection.at_ceiling.unknown
 let selectedReplays=0,reusedVerifiedPaths=0
 if(selection.minimum_limit!==null){
  const limit=money(selection.minimum_limit),cap=money(facility.credit_limit)
  const pending=new Map()
  for(const row of outcomes){
   if(!row.ceiling_summary)continue
   if(limit===cap){row.selected_summary=row.ceiling_summary;row.selected_months=row.ceiling_months;reusedVerifiedPaths++;continue}
   if(row.minimum_summary&&money(row.minimum_limit)<=limit){
    // The sizing proof verified equality of the full minimum and ceiling
    // paths. Intermediate limits produce the same unconstrained path, so
    // only cap-dependent unused availability changes.
    row.selected_summary={...row.minimum_summary,unused_limit_at_peak:fmt(limit-money(row.minimum_summary.peak_principal))}
    row.selected_months=row.ceiling_months;reusedVerifiedPaths++;continue
   }
   pending.set(row.stress,row)
  }
  for(const path of prepared.paths(row=>pending.has(row.stress))){
   const row=pending.get(path.stress)
   check(row&&path.compiled&&path.count===row.count,'CREDIT_SELECTED_PATH_REPLAY_FAILED')
   const replayed=simulateLiquidityFacility(path.compiled.projection,{...facility,credit_limit:selection.minimum_limit})
   row.selected_summary=replayed.summary;row.selected_months=replayed.months
   pending.delete(path.stress);selectedReplays++;evaluations++
  }
  check(pending.size===0,'CREDIT_SELECTED_PATH_COVERAGE_FAILED')
  let covered=0,uncovered=0,unknown=0
  for(const row of outcomes){
   if(!row.selected_summary){check(row.status==='invalid_assumption','CREDIT_SELECTED_PATH_REPLAY_FAILED');unknown+=row.count;continue}
   const s=row.selected_summary
   check(s.reconciled===true&&money(s.peak_principal)<=limit&&money(s.unused_limit_at_peak)===limit-money(s.peak_principal),'CREDIT_SELECTED_PATH_RECONCILIATION_FAILED')
   const expected=row.minimum_limit!==null&&money(row.minimum_limit)<=limit
   check(expected===(s.status==='reserve_maintained'),'CREDIT_SELECTED_PATH_RECONCILIATION_FAILED')
   if(expected)covered+=row.count;else uncovered+=row.count
  }
  check(covered===selection.at_minimum.verified_covered&&uncovered===selection.at_minimum.verified_uncovered&&unknown===invalid,'CREDIT_SELECTED_PATH_COVERAGE_FAILED')
 }
 const selectedDistributions=invalid||selection.minimum_limit===null?null:Object.fromEntries(distributionKeys.map(k=>[k,empiricalMoneyDistribution(outcomes.map(row=>({amount:row.selected_summary[k],count:row.count})))]))
 const selectedDeltas=invalid||selection.minimum_limit===null?null:Object.fromEntries(distributionKeys.map(k=>[k,empiricalMoneyDistribution(outcomes.map(row=>({amount:fmt(money(row.selected_summary[k])-money(row.ceiling_summary[k])),count:row.count})))]))
 const distributions=invalid?null:Object.fromEntries(distributionKeys.map(k=>[k,empiricalMoneyDistribution(outcomes.map(row=>({amount:row.ceiling_summary[k],count:row.count})))]))
 // A distribution of required credit is censored when even one trajectory
 // cannot be covered by the ceiling. Never substitute the ceiling for need.
 const minimum_distribution=selection.at_ceiling.verified_covered===simulation.samples?empiricalMoneyDistribution(outcomes.map(row=>({amount:row.minimum_limit,count:row.count}))):null
 const months=summarizeFacilityMonths(outcomes,prepared.original.projection.months.map(m=>m.month_start),simulation.samples,selection.minimum_limit!==null)
 const analysis_sha256=createHash('sha256').update(JSON.stringify({version:4,sample_sha256:prepared.sample_sha256,facility,target_coverage_bps:target}),'utf8').digest('hex')
 return {schema_version:1,source:'sample_coverage_revolving_credit_sizing',organization_id:r.organization_id,scenario_id:r.scenario_id,revision_id:r.revision_id,input_sha256:r.input_sha256,sample_sha256:prepared.sample_sha256,analysis_sha256,classification_version_id:r.classification_version_id,currency_code:statement.currency_code,start_month:prepared.original.projection.start_month,end_month_exclusive:prepared.original.projection.end_month_exclusive,policy:{simulation,facility,target_coverage_bps:target},selection,coverage_band,coverage:{unique_vectors:prepared.unique_vectors,work_units:prepared.work_units,facility_evaluations:evaluations,selected_limit_replays:selectedReplays,reused_verified_paths:reusedVerifiedPaths},outcomes,months,ceiling_distributions:distributions,selected_limit_distributions:selectedDistributions,selected_minus_ceiling_distributions:selectedDeltas,minimum_limit_distribution:minimum_distribution,policies:{target:'minimum_integer_count_ceil_samples_times_target_bps; verified_sample_coverage_only_not_population_guarantee',minimum:'weighted_order_statistic_of_individually_verified_cent_thresholds',boundary:'one_cent_less_covers_fewer_verified_samples; unknown_may_change_actual_minimum',unknown:'invalid_samples_never_count_as_covered',censoring:'no_distribution_of_minimum_limit_if_any_path_is_invalid_or_ceiling_insufficient',cost_distributions:'separate_ceiling_and_selected_limit_with_paired_deltas; no_monetary_distribution_if_any_invalid_sample',selected_replay:'reuse_verified_unconstrained_path_when_covered; recompile_and_simulate_uncovered_valid_paths',monthly:'per_path_cash_principal_interest_and_days_reconciled_to_horizon; monthly_coverage_not_summed_as_horizon_probability',interest:'nominal_act_365_daily_peak_monthly_half_up',fees:'excluded',accounting:'cash_overlay_not_approved_credit_or_financial_statement',official_ledger_writes:0}}
}
export async function loadMonteCarloFacility(client,org,scenario,revision,input){
 check([org,scenario,revision].every(v=>typeof v==='string'&&uuid.test(v)),'INVALID_MONTE_CARLO_SCOPE')
 const replay=await replayScenarioRevision(client,org,scenario,revision)
 if(!replay)return null
 const r=replay.revision,statement=await loadApprovedStatements(client,org,r.period_id,r.classification_version_id)
 check(statement,'MONTE_CARLO_SOURCE_REQUIRED')
 return evaluateMonteCarloFacility(statement,replay,input)
}
