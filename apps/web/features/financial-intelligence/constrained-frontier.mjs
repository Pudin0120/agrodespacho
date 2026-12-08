import {ProjectionError} from './projection-ledger.mjs'
import {compareScenarioRevisions,parseRevisionRefs} from './scenario-comparison.mjs'
import {analyzeDecisionFrontier,validateFrontierMetrics} from './decision-frontier.mjs'
import {evaluateRiskPolicy,validateRiskRules} from './risk-policy.mjs'
import {replayScenarioRevision} from './scenario-replay.mjs'
const check=(ok,code,detail=null)=>{if(!ok)throw new ProjectionError(code,detail)}
export function analyzeConstrainedFrontier(org,replays,selected,rulesInput){
 const metrics=validateFrontierMetrics(selected),rules=validateRiskRules(rulesInput)
 const comparison=compareScenarioRevisions(org,replays)
 const all=analyzeDecisionFrontier(comparison,metrics)
 const variants=all.variants.map((v,i)=>{
  const risk=evaluateRiskPolicy(replays[i].projection,rules)
  check(risk.organization_id===org&&risk.scenario_id===v.scenario_id&&risk.classification_version_id===all.classification_version_id&&risk.currency_code===all.currency_code&&risk.start_month===all.start_month&&risk.end_month_exclusive===all.end_month_exclusive,'CONSTRAINED_FRONTIER_SCOPE_FAILED')
  const breached=Object.keys(risk.summary).filter(k=>risk.summary[k].breach_months>0)
  const unknown=Object.keys(risk.summary).filter(k=>risk.summary[k].unknown_months>0)
  const exclusion_reasons=[]
  if(breached.length)exclusion_reasons.push('risk_limit_breach')
  if(unknown.length)exclusion_reasons.push('risk_data_unknown')
  if(v.operational_issues>0||v.projection_status==='requires_review')exclusion_reasons.push('operational_review_required')
  if(v.projection_status==='cash_shortfall'||v.metrics.funding_gap&&v.metrics.funding_gap.value!=='0.00'||comparison.variants[i].horizon.funding_gap.alternative!=='0.00')exclusion_reasons.push('cash_shortfall')
  const admissible=exclusion_reasons.length===0
  check(!admissible||risk.coverage.status==='pass','CONSTRAINED_FRONTIER_RISK_FAILED')
  return {...v,risk_coverage:risk.coverage,risk_summary:risk.summary,breached_rules:breached,unknown_rules:unknown,exclusion_reasons,admissible}
 })
 const eligible=new Set(variants.filter(v=>v.admissible).map(v=>v.revision_id))
 const output=variants.map(v=>{
  const eligibleDominators=v.dominated_by.filter(id=>eligible.has(id))
  return {...v,eligible_dominated_by:v.admissible?eligibleDominators:[],constrained_status:!v.admissible?'excluded':eligibleDominators.length?'dominated':'non_dominated'}
 })
 const frontier=output.filter(v=>v.constrained_status==='non_dominated').map(v=>v.revision_id)
 check(eligible.size===0?frontier.length===0:frontier.length>0,'CONSTRAINED_FRONTIER_COVERAGE_FAILED')
 const pairs=all.pairs.filter(p=>eligible.has(p.left_revision_id)&&eligible.has(p.right_revision_id))
 check(pairs.length===eligible.size*(eligible.size-1)/2,'CONSTRAINED_FRONTIER_PAIR_FAILED')
 const bounds=Object.fromEntries(metrics.map(k=>{
  if(!eligible.size)return [k,null]
  const rows=output.filter(v=>v.admissible)
  const toMinor=s=>BigInt(s.replace('.',''))
  const min=rows.reduce((a,b)=>toMinor(a.metrics[k].value)<=toMinor(b.metrics[k].value)?a:b)
  const max=rows.reduce((a,b)=>toMinor(a.metrics[k].value)>=toMinor(b.metrics[k].value)?a:b)
  return [k,{minimum:min.metrics[k].value,maximum:max.metrics[k].value}]
 }))
 return {schema_version:1,source:'risk_constrained_selected_metric_frontier',organization_id:org,classification_version_id:all.classification_version_id,currency_code:all.currency_code,start_month:all.start_month,end_month_exclusive:all.end_month_exclusive,reference_revision_id:all.reference_revision_id,selected_metrics:metrics,rules,variants:output,unconstrained_frontier_revision_ids:all.frontier_revision_ids,frontier_revision_ids:frontier,eligible_pairs:pairs,eligible_bounds:bounds,coverage:{selected:output.length,admissible:eligible.size,excluded:output.length-eligible.size,non_dominated:frontier.length},policies:{admissibility:'all_selected_limits_pass_every_month; no_unknowns; no_cash_shortfall_or_operational_review',constraints:'explicit_user_defined_limits_not_credit_covenants',dominance:'only_among_admissible_selected_revisions',unconstrained_metrics:'shortfall_from_best_uses_all_selected_revisions_not_eligible_subset',probabilities:'none',approval:'not_a_budget_approval_or_investment_recommendation',official_ledger_writes:0}}
}
export async function loadConstrainedFrontier(client,org,refs,metrics,rules){
 const parsed=parseRevisionRefs(refs.map(r=>r.scenario_id+':'+r.revision_id))
 const rows=await Promise.all(parsed.map(r=>replayScenarioRevision(client,org,r.scenario_id,r.revision_id)))
 check(rows.every(Boolean),'COMPARISON_REVISION_NOT_FOUND')
 return analyzeConstrainedFrontier(org,rows,metrics,rules)
}
