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
 const summary=bridge(a.summary,b.summary)
 const groups=[...new Set([...x.keys(),...y.keys()])].sort().map(key=>({key,reference:x.get(key)??null,alternative:y.get(key)??null,bridge:bridge(x.get(key),y.get(key))}))
 let group_movement=null
 if(summary){
  const money=v=>{const n=decimal(v);if(n===null)throw Error('LOGISTICS_GROUP_MOVEMENT_MISSING');return n}
  const sum=(arr,k)=>arr.reduce((n,r)=>n+money(r[k]),0n)
  if(sum(a.groups,'reviewed_cost')!==money(a.summary.reviewed_cost)||sum(b.groups,'reviewed_cost')!==money(b.summary.reviewed_cost)||sum(a.groups,'reviewed_weight_kg')!==money(a.summary.reviewed_weight_kg)||sum(b.groups,'reviewed_weight_kg')!==money(b.summary.reviewed_weight_kg))throw Error('LOGISTICS_GROUP_MOVEMENT_MISMATCH')
  let weight=0n,unit=0n,entered=0n,exited=0n
  const rows=groups.map(g=>{
   let w=0n,u=0n,e=0n,l=0n,kind
   if(g.reference&&g.alternative){
    if(!g.bridge)throw Error('LOGISTICS_GROUP_MOVEMENT_MISMATCH')
    kind='continuing';w=money(g.bridge.weight_effect);u=money(g.bridge.unit_cost_residual)
   }else if(g.alternative){
    kind='entered';e=money(g.alternative.reviewed_cost)
   }else{
    kind='exited';l=-money(g.reference.reviewed_cost)
   }
   weight+=w;unit+=u;entered+=e;exited+=l
   return {key:g.key,kind,weight_effect:fmt(w),unit_cost_residual:fmt(u),entered_cost:fmt(e),exited_cost_effect:fmt(l),total_change:fmt(w+u+e+l)}
  })
  const total=money(summary.total_change)
  if(weight+unit+entered+exited!==total)throw Error('LOGISTICS_GROUP_MOVEMENT_MISMATCH')
  group_movement={continuing_groups:rows.filter(r=>r.kind==='continuing').length,entered_groups:rows.filter(r=>r.kind==='entered').length,exited_groups:rows.filter(r=>r.kind==='exited').length,continuing_weight_effect:fmt(weight),continuing_unit_cost_residual:fmt(unit),entered_cost:fmt(entered),exited_cost_effect:fmt(exited),total_change:fmt(total),rows}
 }
 return {schema_version:1,source:'matched_logistics_period_comparison',organization_id:a.organization_id,currency_code:a.currency_code,as_of:a.as_of,reference_scope:a.scope,alternative_scope:b.scope,reference_coverage:a.coverage,alternative_coverage:b.coverage,summary,groups,group_movement,policies:{bridge:'reference_cost_per_kg_times_weight_change_rounded_to_eight_places; remaining_cost_change_is_residual; exact_total_identity',scope:'full_reviewed_cost_and_positive_weight_in_both_periods_no_other_currency_rows',group_movement:'complete_reconciled_group_sets_only; continuing_group_weight_and_unit_cost_effects; entered_actual_cost_and_exited_negative_reference_cost_separate; no_zero_imputation_to_partial_groups',interpretation:'arithmetic_variance_not_causal; residual_can_include_mix_route_distance_tariffs_and_other_factors',official_ledger_writes:0}}
}
