import {operationalDecimal as decimal,formatOperationalDecimal as fmt} from '../financial-intelligence/operational-targets.mjs'
const S=100000000n,check=(ok,code)=>{if(!ok)throw Error(code)}
const exact=(v)=>{check(typeof v==='string','INVALID_TARIFF_DECIMAL');const n=decimal(v);check(n!==null,'INVALID_TARIFF_DECIMAL');return n}
const own=(o,keys)=>!!o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k))
const abs=n=>n<0n?-n:n
const round=(n,d)=>(n<0n?-1n:1n)*((abs(n)+d/2n)/d)
const ratio=(n,d)=>d>0n?fmt(round(n*S,d)):null
function rule(r){
 if(r?.method==='rate'){
  check(own(r,['method','rate'])&&typeof r.rate==='string','INVALID_TARIFF_RULE')
  const n=exact(r.rate);check(n>=0n&&n<=1000000000n*S,'INVALID_TARIFF_RATE')
  return {method:'rate',rate:fmt(n)}
 }
 if(r?.method==='relative'){
  check(own(r,['method','bps'])&&Number.isSafeInteger(r.bps)&&r.bps>=-10000&&r.bps<=20000,'INVALID_TARIFF_RULE')
  return {method:'relative',bps:r.bps}
 }
 check(own(r,['method'])&&r.method==='retain','INVALID_TARIFF_RULE')
 return {method:'retain'}
}
export function validateTariffPolicy(source,input){
 check(source?.source==='completed_dispatch_matched_unit_economics'&&Array.isArray(source.groups)&&source.groups.length<=12000,'INVALID_TARIFF_SOURCE')
 check(own(input,['minimum_contribution','maximum_total_cost','maximum_group_deterioration','alternatives'])&&Array.isArray(input.alternatives)&&input.alternatives.length>=1&&input.alternatives.length<=6,'INVALID_TARIFF_POLICY')
 const minimum=exact(input.minimum_contribution),maximum=input.maximum_total_cost===null?null:exact(input.maximum_total_cost),deterioration=input.maximum_group_deterioration===null?null:exact(input.maximum_group_deterioration)
 check((maximum===null||maximum>=0n)&&(deterioration===null||deterioration>=0n),'INVALID_TARIFF_LIMIT')
 const validKeys=new Set(source.groups.map(g=>g.key)),labels=new Set()
 const alternatives=input.alternatives.map(a=>{
  check(own(a,['label','default_rule','overrides'])&&typeof a.label==='string'&&a.label.trim().length>=2&&a.label.trim().length<=80&&Array.isArray(a.overrides)&&a.overrides.length<=30,'INVALID_TARIFF_ALTERNATIVE')
  const label=a.label.trim(),key=label.normalize('NFKC').toLocaleLowerCase('es-CO')
  check(!labels.has(key),'DUPLICATE_TARIFF_LABEL');labels.add(key)
  const seen=new Set(),overrides=a.overrides.map(o=>{
   check(own(o,['group_key','rule'])&&validKeys.has(o.group_key)&&!seen.has(o.group_key),'INVALID_TARIFF_OVERRIDE')
   seen.add(o.group_key);return {group_key:o.group_key,rule:rule(o.rule)}
  }).sort((a,b)=>a.group_key.localeCompare(b.group_key))
  return {label,default_rule:rule(a.default_rule),overrides}
 })
 return {minimum_contribution:fmt(minimum),maximum_total_cost:fmt(maximum),maximum_group_deterioration:fmt(deterioration),alternatives}
}
function coverage(source){
 const blockers=[],s=source.summary
 if(source.status!=='calculated'||!s)blockers.push('incomplete_read')
 else{
  if(source.coverage.other_currency_rows!==0)blockers.push('other_currency')
  if(s.items===0)blockers.push('empty_period')
  if(!s.complete_cost_weight||s.reviewed_paired_items!==s.items)blockers.push('incomplete_reviewed_weight_cost')
  if(s.contribution_items!==s.items||s.known_contribution===null)blockers.push('incomplete_contribution')
  if(s.negative_cost_items>0)blockers.push('signed_cost_adjustments')
 }
 return blockers
}
function baseline(g){
 check(g.complete_cost_weight&&g.reviewed_paired_items===g.items&&g.contribution_items===g.items&&g.negative_cost_items===0,'TARIFF_GROUP_COVERAGE_MISMATCH')
 const weight=exact(g.reviewed_weight_kg),cost=exact(g.reviewed_cost),contribution=exact(g.known_contribution)
 check(weight>0n&&cost>=0n&&exact(g.contribution_weight_kg)===weight,'TARIFF_GROUP_WEIGHT_MISMATCH')
 return {key:g.key,items:g.items,weight,cost,contribution}
}
function newCost(b,r){
 if(r.method==='retain')return b.cost
 if(r.method==='relative')return round(b.cost*BigInt(10000+r.bps),10000n)
 return round(b.weight*exact(r.rate),S)
}
function aggregate(rows){
 return rows.reduce((a,b)=>({weight:a.weight+b.weight,cost:a.cost+b.cost,contribution:a.contribution+b.contribution,items:a.items+b.items}),{weight:0n,cost:0n,contribution:0n,items:0})
}
export function analyzeTariffAlternatives(source,input){
 const policy=validateTariffPolicy(source,input),blockers=coverage(source)
 const report={schema_version:1,source:'historical_logistics_tariff_counterfactual',organization_id:source.organization_id,currency_code:source.currency_code,as_of:source.as_of,scope:source.scope,coverage:source.coverage,policy,blockers,policies:{basis:'fixed_historical_weight_and_nonlogistics_economics; no_volume_response_or_route_change',scope:'all_active_currency_rows_reviewed_positive_weight_known_cost_and_contribution; signed_cost_adjustments_block_repricing',tariff:'uniform_or_group_specific_rate_per_shipped_kg_or_relative_change_to_approved_cost; retain_explicitly_supported',arithmetic:'eight_decimal_fixed_point; proposed_group_cost_rounded_to_eight_places_then_summed; exact_contribution_bridge',threshold:'minimum_total_contribution_and_optional_maximum_cost_and_group_contribution_deterioration; exact_comparisons',uniform_ceiling:'largest_admissible_nonnegative_uniform_rate_on_eight_decimal_lattice_up_to_1000000000; monotone_rounded_group_costs; all_declared_constraints',interpretation:'counterfactual_known_operating_contribution_not_net_profit_quote_or_contract; no_cost_savings_guarantee',official_ledger_writes:0}}
 if(blockers.length)return {...report,status:'blocked',baseline:null,maximum_uniform_rate:null,uniform_at_rate_cap:false,cases:[],frontier:[]}
 const base=source.groups.map(baseline),total=aggregate(base),s=source.summary
 check(total.items===s.items&&total.weight===exact(s.reviewed_weight_kg)&&total.weight===exact(s.contribution_weight_kg)&&total.cost===exact(s.reviewed_cost)&&total.contribution===exact(s.known_contribution),'TARIFF_BASE_RECONCILIATION_FAILED')
 const min=exact(policy.minimum_contribution),max=policy.maximum_total_cost===null?null:exact(policy.maximum_total_cost),groupMax=policy.maximum_group_deterioration===null?null:exact(policy.maximum_group_deterioration)
 const available=total.contribution+total.cost-min
 const budget=max===null?available:available<max?available:max
 // For a uniform rate, every group cost and the total are monotone.
 // Search the exact eight-decimal rate lattice including group rounding.
 const ceiling=1000000000n*S
 const admissible=rate=>{
  let amount=0n
  for(const b of base){
   const cost=round(b.weight*rate,S)
   if(groupMax!==null&&cost-b.cost>groupMax)return false
   amount+=cost
   if(amount>budget)return false
  }
  return amount<=budget
 }
 let uniform=null,uniform_at_rate_cap=false
 if(budget>=0n&&admissible(0n)){
  let lo=0n,hi=ceiling
  while(lo<hi){const mid=(lo+hi+1n)/2n;if(admissible(mid))lo=mid;else hi=mid-1n}
  uniform=fmt(lo);uniform_at_rate_cap=lo===ceiling
 }
 const evaluate=(a,i)=>{
  const map=new Map(a.overrides.map(o=>[o.group_key,o.rule]))
  let proposed=0n,contribution=0n,worst=0n
  const rows=base.map(b=>{
   const rule=map.get(b.key)??a.default_rule,cost=newCost(b,rule),delta=b.cost-cost,p=b.contribution+delta
   proposed+=cost;contribution+=p
   if(-delta>worst)worst=-delta
   return {key:b.key,items:b.items,weight_kg:fmt(b.weight),rule,baseline_cost:fmt(b.cost),proposed_cost:fmt(cost),cost_change:fmt(cost-b.cost),baseline_contribution:fmt(b.contribution),proposed_contribution:fmt(p),contribution_change:fmt(delta),proposed_cost_per_kg:ratio(cost,b.weight),proposed_contribution_per_kg:ratio(p,b.weight),deterioration_exceeded:groupMax!==null&&-delta>groupMax}
  })
  check(contribution===total.contribution+total.cost-proposed,'TARIFF_CONTRIBUTION_RECONCILIATION_FAILED')
  const blockers=[]
  if(contribution<min)blockers.push('minimum_contribution')
  if(max!==null&&proposed>max)blockers.push('maximum_cost')
  if(groupMax!==null&&worst>groupMax)blockers.push('group_deterioration')
  return {key:'alternative_'+(i+1),label:a.label,proposed_cost:fmt(proposed),cost_change:fmt(proposed-total.cost),proposed_contribution:fmt(contribution),contribution_change:fmt(contribution-total.contribution),proposed_cost_per_kg:ratio(proposed,total.weight),proposed_contribution_per_kg:ratio(contribution,total.weight),maximum_group_deterioration:fmt(worst),feasible:!blockers.length,blockers,rows}
 }
 const cases=policy.alternatives.map(evaluate),feasible=cases.filter(c=>c.feasible)
 const dominates=(a,b)=>exact(a.proposed_cost)<=exact(b.proposed_cost)&&exact(a.maximum_group_deterioration)<=exact(b.maximum_group_deterioration)&&(exact(a.proposed_cost)<exact(b.proposed_cost)||exact(a.maximum_group_deterioration)<exact(b.maximum_group_deterioration))
 return {...report,status:'calculated',baseline:{items:total.items,weight_kg:fmt(total.weight),cost:fmt(total.cost),contribution:fmt(total.contribution),cost_per_kg:ratio(total.cost,total.weight),contribution_per_kg:ratio(total.contribution,total.weight)},maximum_uniform_rate:uniform,uniform_at_rate_cap,cases,frontier:feasible.filter(a=>!feasible.some(b=>b.key!==a.key&&dominates(b,a))).map(c=>c.key)}
}
