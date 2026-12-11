import {operationalDecimal as decimal,formatOperationalDecimal as fmt} from '../financial-intelligence/operational-targets.mjs'
import {roundedDivision as round} from './logistics-efficiency.mjs'
const S=100000000n
export function compareLogisticsEfficiency(a,b){
 if(!(a?.source==='completed_dispatch_matched_unit_economics'&&b?.source===a.source&&a.organization_id===b.organization_id&&a.currency_code===b.currency_code&&a.as_of===b.as_of&&a.scope.dimension===b.scope.dimension&&a.scope.to<b.scope.from&&Date.parse(a.scope.to)-Date.parse(a.scope.from)===Date.parse(b.scope.to)-Date.parse(b.scope.from)))throw Error('EFFICIENCY_COMPARISON_SCOPE_MISMATCH')
 function bridge(x,y){
  if(!x?.complete_cost_weight||!y?.complete_cost_weight||a.coverage.other_currency_rows!==0||b.coverage.other_currency_rows!==0)return null
  const w0=decimal(x.reviewed_weight_kg),w1=decimal(y.reviewed_weight_kg),c0=decimal(x.reviewed_cost),c1=decimal(y.reviewed_cost)
  if(w0===null||w1===null||c0===null||c1===null||w0<=0n||w1<=0n)return null
  const volume=round(c0*(w1-w0),w0),change=c1-c0
  return {reference_cost:fmt(c0),alternative_cost:fmt(c1),total_change:fmt(change),weight_effect:fmt(volume),unit_cost_residual:fmt(change-volume),rate_change:fmt(round(c1*S,w1)-round(c0*S,w0))}
 }
 const x=new Map(a.groups.map(r=>[r.key,r])),y=new Map(b.groups.map(r=>[r.key,r]))
 return {schema_version:1,source:'matched_logistics_period_comparison',organization_id:a.organization_id,currency_code:a.currency_code,as_of:a.as_of,reference_scope:a.scope,alternative_scope:b.scope,reference_coverage:a.coverage,alternative_coverage:b.coverage,summary:bridge(a.summary,b.summary),groups:[...new Set([...x.keys(),...y.keys()])].sort().map(key=>({key,reference:x.get(key)??null,alternative:y.get(key)??null,bridge:bridge(x.get(key),y.get(key))})),policies:{bridge:'reference_cost_per_kg_times_weight_change_rounded_to_eight_places; remaining_cost_change_is_residual; exact_total_identity',scope:'full_reviewed_cost_and_positive_weight_in_both_periods_no_other_currency_rows',interpretation:'arithmetic_variance_not_causal; residual_can_include_mix_route_distance_tariffs_and_other_factors',official_ledger_writes:0}}
}
