import {operationalDecimal as decimal,formatOperationalDecimal as fmt} from '../financial-intelligence/operational-targets.mjs'
const S=100000000n,B=10000n,check=(v,c)=>{if(!v)throw Error(c)}
const own=(o,ks)=>!!o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===ks.length&&ks.every(k=>Object.hasOwn(o,k))
const abs=n=>n<0n?-n:n
const round=(n,d)=>(n<0n?-1n:1n)*((abs(n)+d/2n)/d)
const exact=v=>{check(typeof v==='string','COMMERCIAL_DECIMAL_REQUIRED');const n=decimal(v);check(n!==null,'COMMERCIAL_DECIMAL_REQUIRED');return n}
const pct=(n,d)=>d>0n?fmt(round(n*100n*S,d)):null
const ratio=(n,d)=>d>0n?fmt(round(n*S,d)):null
export const commercialStressFields=Object.freeze({volume_bps:'Peso despachado',sales_price_bps:'Precio de venta propia',commission_bps:'Comisión por kg',goods_cost_bps:'Costo de mercancía propia por kg',loss_cost_bps:'Costo de pérdidas por kg',variable_logistics_bps:'Costo logístico variable por kg',fixed_logistics_bps:'Costo logístico fijo'})
const fields=Object.keys(commercialStressFields)
const keys=['weight_kg','direct_sales','commissions','goods_cost','loss_cost','logistics_cost','contribution']
const bridgeKeys=['volume_effect','sales_price_effect','commission_effect','goods_cost_effect','loss_cost_effect','variable_logistics_effect','fixed_logistics_effect']
export function validateCommercialStress(input){
 check(own(input,['fixed_logistics_share_bps','minimum_contribution','maximum_logistics_cost','alternatives'])&&Number.isSafeInteger(input.fixed_logistics_share_bps)&&input.fixed_logistics_share_bps>=0&&input.fixed_logistics_share_bps<=10000&&Array.isArray(input.alternatives)&&input.alternatives.length>=1&&input.alternatives.length<=8,'INVALID_COMMERCIAL_STRESS')
 const minimum=exact(input.minimum_contribution),maximum=input.maximum_logistics_cost===null?null:exact(input.maximum_logistics_cost)
 check(maximum===null||maximum>=0n,'INVALID_COMMERCIAL_LIMIT')
 const names=new Set()
 const alternatives=input.alternatives.map(a=>{
  check(own(a,['label',...fields])&&typeof a.label==='string'&&a.label.trim().length>=2&&a.label.trim().length<=80&&fields.every(k=>Number.isSafeInteger(a[k])&&a[k]>=-10000&&a[k]<=30000),'INVALID_COMMERCIAL_ALTERNATIVE')
  const label=a.label.trim(),name=label.normalize('NFKC').toLocaleLowerCase('es-CO')
  check(!names.has(name),'DUPLICATE_COMMERCIAL_ALTERNATIVE');names.add(name)
  return {label,...Object.fromEntries(fields.map(k=>[k,a[k]]))}
 })
 return {fixed_logistics_share_bps:input.fixed_logistics_share_bps,minimum_contribution:fmt(minimum),maximum_logistics_cost:fmt(maximum),alternatives}
}
function sourceRow(g){
 const c=g.commercial
 check(c?.complete&&c.items===g.items&&c.direct_items+c.intermediated_items===c.items,'COMMERCIAL_COMPONENTS_INCOMPLETE')
 const b=Object.fromEntries(keys.map(k=>[k,exact(c[k])]))
 check(b.weight_kg>0n&&keys.filter(k=>k!=='contribution').every(k=>b[k]>=0n)&&b.direct_sales+b.commissions-b.goods_cost-b.loss_cost-b.logistics_cost===b.contribution&&b.weight_kg===exact(g.reviewed_weight_kg)&&b.logistics_cost===exact(g.reviewed_cost)&&b.contribution===exact(g.known_contribution),'COMMERCIAL_BASE_MISMATCH')
 return {key:g.key,items:g.items,...b}
}
function change(v,bps){return round(v*BigInt(10000+bps),B)}
function simulate(b,a,fixedShare){
 const fixed=round(b.logistics_cost*BigInt(fixedShare),B),variable=b.logistics_cost-fixed
 const volume=Object.fromEntries(['weight_kg','direct_sales','commissions','goods_cost','loss_cost'].map(k=>[k,change(b[k],a.volume_bps)]))
 const variableVolume=change(variable,a.volume_bps)
 const volumeContribution=volume.direct_sales+volume.commissions-volume.goods_cost-volume.loss_cost-variableVolume-fixed
 const next={weight_kg:volume.weight_kg,direct_sales:change(volume.direct_sales,a.sales_price_bps),commissions:change(volume.commissions,a.commission_bps),goods_cost:change(volume.goods_cost,a.goods_cost_bps),loss_cost:change(volume.loss_cost,a.loss_cost_bps)}
 const nextVariable=change(variableVolume,a.variable_logistics_bps),nextFixed=change(fixed,a.fixed_logistics_bps)
 next.logistics_cost=nextVariable+nextFixed
 next.contribution=next.direct_sales+next.commissions-next.goods_cost-next.loss_cost-next.logistics_cost
 const bridge={volume_effect:volumeContribution-b.contribution,sales_price_effect:next.direct_sales-volume.direct_sales,commission_effect:next.commissions-volume.commissions,goods_cost_effect:volume.goods_cost-next.goods_cost,loss_cost_effect:volume.loss_cost-next.loss_cost,variable_logistics_effect:variableVolume-nextVariable,fixed_logistics_effect:fixed-nextFixed}
 check(bridgeKeys.reduce((n,k)=>n+bridge[k],0n)===next.contribution-b.contribution,'COMMERCIAL_STRESS_BRIDGE_MISMATCH')
 return {next,bridge,fixed,nextFixed,variable,nextVariable}
}
const encode=(o,ks)=>Object.fromEntries(ks.map(k=>[k,fmt(o[k])]))
const sum=(rows,ks)=>Object.fromEntries(ks.map(k=>[k,rows.reduce((n,r)=>n+r[k],0n)]))
const describe=b=>({...encode(b,keys),contribution_per_kg:ratio(b.contribution,b.weight_kg),logistics_per_kg:ratio(b.logistics_cost,b.weight_kg),contribution_margin_percent:pct(b.contribution,b.direct_sales+b.commissions)})
function commercialCoverage(source){
 check(source?.source==='completed_dispatch_matched_unit_economics'&&Array.isArray(source.groups)&&source.groups.length<=12000,'INVALID_COMMERCIAL_SOURCE')
 const blockers=[],s=source.summary
 if(source.status!=='calculated'||!s)blockers.push('incomplete_read')
 else{
  if(source.coverage.other_currency_rows!==0)blockers.push('other_currency')
  if(!s.items)blockers.push('empty_period')
  if(!s.commercial?.complete||s.commercial.items!==s.items)blockers.push('incomplete_commercial_equation')
 }
 return blockers
}
function commercialBase(source){
 const s=source.summary,base=source.groups.map(sourceRow),total=sum(base,keys),expected=sourceRow({...s,key:'total'})
 check(base.reduce((n,g)=>n+g.items,0)===s.items&&keys.every(k=>total[k]===expected[k]),'COMMERCIAL_TOTAL_MISMATCH')
 return {base,total}
}
export function analyzeCommercialStress(source,input){
 const policy=validateCommercialStress(input)
 const blockers=commercialCoverage(source)
 const report={schema_version:1,source:'historical_commercial_volume_price_stress',organization_id:source.organization_id,currency_code:source.currency_code,as_of:source.as_of,scope:source.scope,coverage:source.coverage,policy,blockers,policies:{basis:'historical_completed_dispatches; each_row_equation_verified; own_sales_and_commissions_separate',volume:'same_proportional_weight_and_variable_component_change_within_each_group; constant_mix_and_loss_intensity; no_price_elasticity_or_capacity_prediction',fixed:'explicit_user_defined_share_of_historical_logistics_cost; remains_at_zero_volume; not_observed_fixed_cost_classification',rounding:'eight_decimal_fixed_point; group_component_rounding_at_each_explicit_step',bridge:'sequential_volume_then_price_cost_changes; signed_contribution_effects_reconcile_exactly; order_dependent_not_causal',margin:'contribution_over_own_sales_plus_commissions; not_accounting_margin_or_net_profit',scope:'no_inventory_cash_tax_contract_or_official_ledger_changes',official_ledger_writes:0}}
 if(blockers.length)return {...report,status:'blocked',baseline:null,cases:[],frontier:[]}
 const {base,total}=commercialBase(source)
 const min=exact(policy.minimum_contribution),max=policy.maximum_logistics_cost===null?null:exact(policy.maximum_logistics_cost)
 const cases=policy.alternatives.map((a,i)=>{
  const calc=base.map(b=>({b,...simulate(b,a,policy.fixed_logistics_share_bps)})),t=sum(calc.map(r=>r.next),keys),bridge=sum(calc.map(r=>r.bridge),bridgeKeys)
  const fixed=calc.reduce((n,r)=>n+r.nextFixed,0n),variable=calc.reduce((n,r)=>n+r.nextVariable,0n)
  check(t.logistics_cost===fixed+variable&&bridgeKeys.reduce((n,k)=>n+bridge[k],0n)===t.contribution-total.contribution,'COMMERCIAL_TOTAL_BRIDGE_MISMATCH')
  const blockers=[]
  if(t.contribution<min)blockers.push('minimum_contribution')
  if(max!==null&&t.logistics_cost>max)blockers.push('maximum_logistics_cost')
  return {key:'case_'+(i+1),label:a.label,assumptions:a,totals:describe(t),fixed_logistics_cost:fmt(fixed),variable_logistics_cost:fmt(variable),contribution_change:fmt(t.contribution-total.contribution),bridge:encode(bridge,bridgeKeys),feasible:!blockers.length,blockers,groups:calc.map(r=>({key:r.b.key,baseline:describe(r.b),alternative:describe(r.next),contribution_change:fmt(r.next.contribution-r.b.contribution),bridge:encode(r.bridge,bridgeKeys)}))}
 })
 const feasible=cases.filter(c=>c.feasible)
 const dominates=(a,b)=>exact(a.totals.contribution)>=exact(b.totals.contribution)&&exact(a.totals.logistics_cost)<=exact(b.totals.logistics_cost)&&(exact(a.totals.contribution)>exact(b.totals.contribution)||exact(a.totals.logistics_cost)<exact(b.totals.logistics_cost))
 return {...report,status:'calculated',baseline:describe(total),cases,frontier:feasible.filter(a=>!feasible.some(b=>b.key!==a.key&&dominates(b,a))).map(c=>c.key)}
}

export function validateCommercialPriceGrid(input){
 check(own(input,['fixed_logistics_share_bps','minimum_contribution','maximum_logistics_cost','assumptions','volume_points','minimum_price_bps','maximum_price_bps'])&&Array.isArray(input.volume_points)&&input.volume_points.length>=1&&input.volume_points.length<=12&&input.volume_points.every(v=>Number.isSafeInteger(v)&&v>=-10000&&v<=30000)&&new Set(input.volume_points).size===input.volume_points.length,'INVALID_COMMERCIAL_PRICE_GRID')
 const k=['commission_bps','goods_cost_bps','loss_cost_bps','variable_logistics_bps','fixed_logistics_bps']
 check(own(input.assumptions,k)&&Number.isSafeInteger(input.minimum_price_bps)&&Number.isSafeInteger(input.maximum_price_bps)&&input.minimum_price_bps>=-10000&&input.maximum_price_bps<=30000&&input.minimum_price_bps<=input.maximum_price_bps,'INVALID_COMMERCIAL_PRICE_GRID')
 const p=validateCommercialStress({fixed_logistics_share_bps:input.fixed_logistics_share_bps,minimum_contribution:input.minimum_contribution,maximum_logistics_cost:input.maximum_logistics_cost,alternatives:[{label:'Hipótesis común',volume_bps:0,sales_price_bps:0,...input.assumptions}]})
 return {fixed_logistics_share_bps:p.fixed_logistics_share_bps,minimum_contribution:p.minimum_contribution,maximum_logistics_cost:p.maximum_logistics_cost,assumptions:Object.fromEntries(k.map(field=>[field,p.alternatives[0][field]])),volume_points:[...input.volume_points].sort((a,b)=>a-b),minimum_price_bps:input.minimum_price_bps,maximum_price_bps:input.maximum_price_bps}
}
export function analyzeCommercialPriceGrid(source,input){
 const policy=validateCommercialPriceGrid(input),blockers=commercialCoverage(source)
 const report={schema_version:1,source:'bounded_commercial_price_threshold_grid',organization_id:source.organization_id,currency_code:source.currency_code,as_of:source.as_of,scope:source.scope,coverage:source.coverage,policy,blockers,policies:{scope:'same_reconciled_reviewed_completed_dispatch_base_as_commercial_stress',search:'integer_basis_point_price_adjustment_on_explicit_bounded_interval_at_each_volume; binary_search_on_monotone_rounded_own_sales; no_global_continuous_optimum',assumptions:'all_non_price_assumptions_fixed; own_sales_only_price_adjustment; commission_income_separate',feasibility:'minimum_total_contribution_and_optional_maximum_logistics_cost; no_capacity_or_customer_response_model',interpretation:'required_price_adjustment_under_hypotheses_not_a_recommended_or_observed_market_price',official_ledger_writes:0}}
 if(blockers.length)return {...report,status:'blocked',baseline:null,rows:[]}
 const {base,total}=commercialBase(source),minimum=exact(policy.minimum_contribution),maximum=policy.maximum_logistics_cost===null?null:exact(policy.maximum_logistics_cost)
 const rows=policy.volume_points.map(volume_bps=>{
  // Compute non-price terms once. Own-sales values here already include
  // the rounded volume effect, exactly as in simulate().
  const partial=base.map(b=>simulate(b,{label:'Grid',volume_bps,sales_price_bps:0,...policy.assumptions},policy.fixed_logistics_share_bps).next)
  const t=sum(partial,keys),constant=t.commissions-t.goods_cost-t.loss_cost-t.logistics_cost
  const revenueAt=bps=>partial.reduce((n,r)=>n+change(r.direct_sales,bps),0n)
  const evaluate=bps=>{const direct_sales=revenueAt(bps);return describe({...t,direct_sales,contribution:direct_sales+constant})}
  const lo=policy.minimum_price_bps,hi=policy.maximum_price_bps,lowRevenue=revenueAt(lo),highRevenue=revenueAt(hi)
  const common={volume_bps,price_sensitive:partial.some(r=>r.direct_sales>0n),logistics_cost:fmt(t.logistics_cost),weight_kg:fmt(t.weight_kg),contribution_at_lower_bound:fmt(lowRevenue+constant),contribution_at_upper_bound:fmt(highRevenue+constant)}
  if(maximum!==null&&t.logistics_cost>maximum)return {...common,status:'logistics_limit',minimum_feasible_price_bps:null,totals:null,previous_price_contribution:null}
  if(highRevenue+constant<minimum)return {...common,status:'target_unreachable',minimum_feasible_price_bps:null,totals:null,previous_price_contribution:null}
  let left=lo,right=hi
  while(left<right){const mid=Math.floor((left+right)/2);if(revenueAt(mid)+constant>=minimum)right=mid;else left=mid+1}
  const prior=left>lo?revenueAt(left-1)+constant:null,totals=evaluate(left)
  check(revenueAt(left)+constant>=minimum&&(prior===null||prior<minimum),'COMMERCIAL_PRICE_GRID_BOUNDARY_MISMATCH')
  return {...common,status:'feasible',minimum_feasible_price_bps:left,totals,previous_price_contribution:fmt(prior)}
 })
 return {...report,status:'calculated',baseline:describe(total),rows}
}

const nonpriceFields=fields.filter(k=>k!=='sales_price_bps')
export function validateRobustCommercialPolicy(input){
 check(own(input,['fixed_logistics_share_bps','minimum_contribution','maximum_logistics_cost','minimum_price_bps','maximum_price_bps','scenarios','price_points'])&&Array.isArray(input.scenarios)&&input.scenarios.length>=2&&input.scenarios.length<=8,'INVALID_ROBUST_COMMERCIAL_POLICY')
 check(Number.isSafeInteger(input.minimum_price_bps)&&Number.isSafeInteger(input.maximum_price_bps)&&input.minimum_price_bps>=-10000&&input.maximum_price_bps<=30000&&input.minimum_price_bps<=input.maximum_price_bps,'INVALID_ROBUST_PRICE_BOUNDS')
 check(Array.isArray(input.price_points)&&input.price_points.length<=12&&input.price_points.every(v=>Number.isSafeInteger(v)&&v>=input.minimum_price_bps&&v<=input.maximum_price_bps)&&new Set(input.price_points).size===input.price_points.length,'INVALID_ROBUST_PRICE_POINTS')
 check(input.scenarios.every(s=>own(s,['label',...nonpriceFields])),'INVALID_ROBUST_COMMERCIAL_SCENARIOS')
 const p=validateCommercialStress({fixed_logistics_share_bps:input.fixed_logistics_share_bps,minimum_contribution:input.minimum_contribution,maximum_logistics_cost:input.maximum_logistics_cost,alternatives:input.scenarios.map(s=>({...s,sales_price_bps:0}))})
 return {fixed_logistics_share_bps:p.fixed_logistics_share_bps,minimum_contribution:p.minimum_contribution,maximum_logistics_cost:p.maximum_logistics_cost,minimum_price_bps:input.minimum_price_bps,maximum_price_bps:input.maximum_price_bps,price_points:[...input.price_points].sort((a,b)=>a-b),scenarios:p.alternatives.map(({sales_price_bps,...s})=>s)}
}
export function analyzeRobustCommercialPricing(source,input){
 const policy=validateRobustCommercialPolicy(input),blockers=commercialCoverage(source)
 const report={schema_version:1,source:'robust_commercial_pricing_across_explicit_scenarios',organization_id:source.organization_id,currency_code:source.currency_code,as_of:source.as_of,scope:source.scope,coverage:source.coverage,policy,blockers,policies:{scope:'same_reconciled_historical_dispatch_base; explicit_nonprice_scenarios_not_probabilities',decision:'single_common_own_sales_price_adjustment_for_all_scenarios; commissions_unchanged_by_price_decision',search:'smallest_feasible_integer_basis_point_on_declared_interval; monotone_rounded_revenue; all_scenarios_must_pass_contribution_and_logistics_limits',risk:'worst_case_only_over_declared_scenarios; no_demand_response_or_guaranteed_profit',constraints:'minimum_contribution_and_optional_maximum_logistics_cost; no_external_price_or_capacity_assumptions',official_ledger_writes:0}}
 if(blockers.length)return {...report,status:'blocked',baseline:null,minimum_common_price_bps:null,scenario_thresholds:[],candidates:[],binding_scenarios:[],reason:'incomplete_base'}
 const {base,total}=commercialBase(source),minimum=exact(policy.minimum_contribution),maximum=policy.maximum_logistics_cost===null?null:exact(policy.maximum_logistics_cost),lo=policy.minimum_price_bps,hi=policy.maximum_price_bps
 const prepared=policy.scenarios.map((s,i)=>{
  const rows=base.map(b=>simulate(b,{...s,sales_price_bps:0},policy.fixed_logistics_share_bps).next),t=sum(rows,keys),constant=t.commissions-t.goods_cost-t.loss_cost-t.logistics_cost
  const revenueAt=bps=>rows.reduce((n,r)=>n+change(r.direct_sales,bps),0n)
  const at=bps=>{const direct_sales=revenueAt(bps);return {...t,direct_sales,contribution:direct_sales+constant}}
  const logisticsOK=maximum===null||t.logistics_cost<=maximum
  let threshold=null,reason=null
  if(!logisticsOK)reason='logistics_limit'
  else if(at(hi).contribution<minimum)reason='target_unreachable'
  else{
   let l=lo,h=hi
   while(l<h){const m=Math.floor((l+h)/2);if(at(m).contribution>=minimum)h=m;else l=m+1}
   threshold=l
   check(at(l).contribution>=minimum&&(l===lo||at(l-1).contribution<minimum),'ROBUST_PRICE_THRESHOLD_MISMATCH')
  }
  return {key:'scenario_'+(i+1),label:s.label,at,threshold,reason,price_sensitive:rows.some(r=>r.direct_sales>0n),logistics_cost:fmt(t.logistics_cost)}
 })
 const allFeasible=prepared.every(s=>s.threshold!==null),common=allFeasible?Math.max(...prepared.map(s=>s.threshold)):null
 const candidates=[...new Set([lo,hi,...policy.price_points,...(common===null?[]:[common,...(common>lo?[common-1]:[])])])].sort((a,b)=>a-b).map(price_bps=>{
  const rows=prepared.map(s=>{
   const t=s.at(price_bps),gap=t.contribution<minimum?minimum-t.contribution:0n,excess=maximum!==null&&t.logistics_cost>maximum?t.logistics_cost-maximum:0n
   return {key:s.key,label:s.label,totals:describe(t),contribution_shortfall:fmt(gap),logistics_excess:fmt(excess),feasible:gap===0n&&excess===0n}
  })
  const worst=rows.reduce((n,r)=>{const v=exact(r.totals.contribution);return n===null||v<n?v:n},null)
  const cost=rows.reduce((n,r)=>{const v=exact(r.totals.logistics_cost);return v>n?v:n},0n)
  return {price_bps,feasible:rows.every(r=>r.feasible),worst_contribution:fmt(worst),maximum_logistics_cost:fmt(cost),worst_scenario_keys:rows.filter(r=>exact(r.totals.contribution)===worst).map(r=>r.key),rows}
 })
 if(common!==null){
  check(candidates.find(c=>c.price_bps===common)?.feasible,'ROBUST_COMMON_PRICE_MISMATCH')
  if(common>lo)check(!candidates.find(c=>c.price_bps===common-1)?.feasible,'ROBUST_COMMON_PRICE_MISMATCH')
 }
 return {...report,status:'calculated',baseline:describe(total),minimum_common_price_bps:common,scenario_thresholds:prepared.map(s=>({key:s.key,label:s.label,minimum_price_bps:s.threshold,reason:s.reason,price_sensitive:s.price_sensitive,logistics_cost:s.logistics_cost,contribution_at_lower_bound:fmt(s.at(lo).contribution),contribution_at_upper_bound:fmt(s.at(hi).contribution)})),candidates,binding_scenarios:common===null?[]:prepared.filter(s=>s.threshold===common).map(s=>s.key),reason:common===null?'no_common_feasible_price':null}
}

export function validateJointCommercialPolicy(input){
 check(own(input,['robust_policy','commission_points'])&&Array.isArray(input.commission_points)&&input.commission_points.length>=1&&input.commission_points.length<=8&&input.commission_points.every(v=>Number.isSafeInteger(v)&&v>=-10000&&v<=30000)&&new Set(input.commission_points).size===input.commission_points.length,'INVALID_JOINT_COMMERCIAL_POLICY')
 const robust=validateRobustCommercialPolicy(input.robust_policy)
 // Candidate price points are not part of this threshold-only grid.
 check(robust.price_points.length===0,'INVALID_JOINT_COMMERCIAL_PRICE_POINTS')
 return {robust_policy:robust,commission_points:[...input.commission_points].sort((a,b)=>a-b)}
}
export function analyzeJointCommercialPricing(source,input){
 const policy=validateJointCommercialPolicy(input),p=policy.robust_policy,blockers=commercialCoverage(source)
 const report={schema_version:1,source:'joint_robust_own_sales_and_commission_thresholds',organization_id:source.organization_id,currency_code:source.currency_code,as_of:source.as_of,scope:source.scope,coverage:source.coverage,policy,blockers,policies:{scope:'same_verified_dispatch_base_and_explicit_nonprice_scenarios',decision:'one_own_sales_price_multiplier_and_one_additional_commission_multiplier_common_to_all_scenarios',commission:'additional_multiplier_applied_after_each_scenario_commission_shock_and_volume; group_rounding_preserved; not_additive_basis_points',search:'minimum_common_integer_price_adjustment_at_each_explicit_commission_point; bounded_interval; no_continuous_optimum',frontier:'feasible_only; minimize_both_signed_adjustments_relative_to_their_respective_bases; no_automatic_contract_selection',risk:'all_selected_scenarios_must_pass; no_probabilities_or_demand_response',official_ledger_writes:0}}
 if(blockers.length)return {...report,status:'blocked',baseline:null,rows:[],frontier:[]}
 const {base,total}=commercialBase(source),minimum=exact(p.minimum_contribution),maximum=p.maximum_logistics_cost===null?null:exact(p.maximum_logistics_cost),lo=p.minimum_price_bps,hi=p.maximum_price_bps
 // Prepare each nonprice scenario once; cache exact own-sales evaluations
 // across commission points. Only the commission term changes by point.
 const prepared=p.scenarios.map((s,i)=>{
  const rows=base.map(b=>simulate(b,{...s,sales_price_bps:0},p.fixed_logistics_share_bps).next)
  const t=sum(rows,keys),cost=t.goods_cost+t.loss_cost+t.logistics_cost,cache=new Map()
  const revenueAt=bps=>{
   if(!cache.has(bps))cache.set(bps,rows.reduce((n,r)=>n+change(r.direct_sales,bps),0n))
   return cache.get(bps)
  }
  const commissionsAt=bps=>rows.reduce((n,r)=>n+change(r.commissions,bps),0n)
  return {key:'scenario_'+(i+1),label:s.label,t,cost,revenueAt,commissionsAt,logisticsOK:maximum===null||t.logistics_cost<=maximum}
 })
 const rows=policy.commission_points.map(commission_bps=>{
  const scenarios=prepared.map(s=>{
   const commissions=s.commissionsAt(commission_bps),constant=commissions-s.cost
   const at=price=>s.revenueAt(price)+constant
   let threshold=null,reason=null
   if(!s.logisticsOK)reason='logistics_limit'
   else if(at(hi)<minimum)reason='target_unreachable'
   else{
    let l=lo,h=hi
    while(l<h){const m=Math.floor((l+h)/2);if(at(m)>=minimum)h=m;else l=m+1}
    threshold=l;check(at(l)>=minimum&&(l===lo||at(l-1)<minimum),'JOINT_PRICE_THRESHOLD_MISMATCH')
   }
   return {s,commissions,at,threshold,reason}
  })
  const feasible=scenarios.every(s=>s.threshold!==null),price=feasible?Math.max(...scenarios.map(s=>s.threshold)):null
  const detail=scenarios.map(v=>{
   const {s,commissions,at,threshold,reason}=v
   const contribution=price===null?null:at(price),direct_sales=price===null?null:s.revenueAt(price)
   return {key:s.key,label:s.label,minimum_price_bps:threshold,reason,contribution_at_upper_bound:fmt(at(hi)),logistics_cost:fmt(s.t.logistics_cost),commission_income:fmt(commissions),contribution_at_common_price:fmt(contribution),own_sales_at_common_price:fmt(direct_sales)}
  })
  const worst=price===null?null:scenarios.reduce((n,s)=>{const value=s.at(price);return n===null||value<n?value:n},null)
  if(price!==null)check(worst>=minimum&&(price===lo||scenarios.some(s=>s.at(price-1)<minimum)),'JOINT_COMMON_THRESHOLD_MISMATCH')
  return {commission_bps,minimum_common_price_bps:price,feasible,worst_contribution:fmt(worst),binding_scenarios:price===null?[]:scenarios.filter(s=>s.threshold===price).map(s=>s.s.key),scenarios:detail}
 })
 const feasible=rows.filter(r=>r.feasible),dominates=(a,b)=>a.commission_bps<=b.commission_bps&&a.minimum_common_price_bps<=b.minimum_common_price_bps&&(a.commission_bps<b.commission_bps||a.minimum_common_price_bps<b.minimum_common_price_bps)
 return {...report,status:'calculated',baseline:describe(total),rows,frontier:feasible.filter(r=>!feasible.some(s=>s!==r&&dominates(s,r))).map(r=>r.commission_bps)}
}
