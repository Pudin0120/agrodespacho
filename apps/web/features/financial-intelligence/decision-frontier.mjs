import {moneyToMinor,minorToMoney} from './foundation.mjs'
import {ProjectionError} from './projection-ledger.mjs'
import {loadScenarioComparison} from './scenario-comparison.mjs'
const check=(ok,code,detail=null)=>{if(!ok)throw new ProjectionError(code,detail)}
const money=moneyToMinor,fmt=minorToMoney
export const frontierMetrics=Object.freeze({
 net_profit:{label:'Resultado neto',direction:'max'},
 operating_cash_flow:{label:'Flujo operativo acumulado',direction:'max'},
 closing_cash:{label:'Efectivo al cierre',direction:'max'},
 minimum_cash:{label:'Efectivo mínimo observado',direction:'max'},
 funding_gap:{label:'Déficit máximo de efectivo',direction:'min'},
 total_liabilities:{label:'Pasivos totales al cierre',direction:'min'}
})
const keys=Object.keys(frontierMetrics)
export function validateFrontierMetrics(selected){
 check(Array.isArray(selected)&&selected.length>=2&&selected.length<=keys.length&&new Set(selected).size===selected.length&&selected.every(k=>Object.hasOwn(frontierMetrics,k)),'INVALID_FRONTIER_METRICS')
 return keys.filter(k=>selected.includes(k))
}
export function analyzeDecisionFrontier(comparison,selected){
 const metrics=validateFrontierMetrics(selected)
 check(comparison?.source==='pinned_scenario_comparison'&&comparison.policies?.official_ledger_writes===0&&Array.isArray(comparison.variants)&&comparison.variants.length>=2&&comparison.variants.length<=5,'INVALID_FRONTIER_COMPARISON')
 const pins=comparison.variants,ids=pins.map(v=>v.revision_id)
 check(new Set(ids).size===ids.length&&ids[0]===comparison.reference_revision_id,'INVALID_FRONTIER_COMPARISON')
 const values=pins.map(v=>Object.fromEntries(metrics.map(k=>{
  const pair=v.horizon[k],reference=pins[0].horizon[k].alternative
  check(pair&&money(pair.reference)===money(reference)&&money(pair.delta)===money(pair.alternative)-money(reference),'FRONTIER_VALUE_RECONCILIATION_FAILED',k)
  return [k,money(pair.alternative)]
 })))
 const pairs=[],dominators=ids.map(()=>[]),dominated=ids.map(()=>[]),ties=ids.map(()=>[])
 for(let i=0;i<ids.length;i++)for(let j=i+1;j<ids.length;j++){
  const aBetter=[],bBetter=[],equal=[]
  for(const k of metrics){
   const d=(values[i][k]-values[j][k])*(frontierMetrics[k].direction==='max'?1n:-1n)
   ;(d>0n?aBetter:d<0n?bBetter:equal).push(k)
  }
  const relation=aBetter.length&&bBetter.length?'tradeoff':aBetter.length?'left_dominates':bBetter.length?'right_dominates':'equal'
  if(relation==='left_dominates'){dominated[i].push(ids[j]);dominators[j].push(ids[i])}
  if(relation==='right_dominates'){dominated[j].push(ids[i]);dominators[i].push(ids[j])}
  if(relation==='equal'){ties[i].push(ids[j]);ties[j].push(ids[i])}
  pairs.push({left_revision_id:ids[i],right_revision_id:ids[j],relation,left_better:aBetter,right_better:bBetter,equal})
 }
 const bounds=Object.fromEntries(metrics.map(k=>{
  const v=values.map(x=>x[k]),min=v.reduce((a,b)=>a<b?a:b),max=v.reduce((a,b)=>a>b?a:b)
  const best=frontierMetrics[k].direction==='max'?max:min
  return [k,{minimum:fmt(min),maximum:fmt(max),range:fmt(max-min),best:fmt(best),best_revision_ids:ids.filter((_,i)=>v[i]===best)}]
 }))
 const variants=pins.map((v,i)=>({scenario_id:v.scenario_id,revision_id:v.revision_id,revision:v.revision,title:v.title,input_sha256:v.input_sha256,projection_status:v.status,operational_issues:v.operational_issues,status:dominators[i].length?'dominated':'non_dominated',dominated_by:dominators[i],dominates:dominated[i],equal_to:ties[i],metrics:Object.fromEntries(metrics.map(k=>{
  const actual=values[i][k],best=money(bounds[k].best),shortfall=frontierMetrics[k].direction==='max'?best-actual:actual-best
  check(shortfall>=0n,'FRONTIER_BOUND_RECONCILIATION_FAILED')
  return [k,{value:fmt(actual),shortfall_from_best:fmt(shortfall)}]
 }))}))
 const frontier=variants.filter(v=>v.status==='non_dominated').map(v=>v.revision_id)
 check(frontier.length>0&&pairs.length===ids.length*(ids.length-1)/2,'FRONTIER_COVERAGE_FAILED')
 return {schema_version:1,source:'deterministic_selected_metric_frontier',organization_id:comparison.organization_id,classification_version_id:comparison.classification_version_id,currency_code:comparison.currency_code,start_month:comparison.start_month,end_month_exclusive:comparison.end_month_exclusive,reference_revision_id:comparison.reference_revision_id,selected_metrics:metrics,bounds,variants,pairs,frontier_revision_ids:frontier,policies:{dominance:'no_worse_on_all_selected_metrics_and_strictly_better_on_at_least_one',ties:'equal_metrics_do_not_dominate_each_other',scope:'selected_revisions_only_not_optimized_feasible_set',operational_issues:'reported_separately_not_filtered_or_treated_as_approved',weights:'none; monetary_shortfalls_not_summed',probabilities:'none',official_ledger_writes:0}}
}
export async function loadDecisionFrontier(client,org,refs,metrics){
 return analyzeDecisionFrontier(await loadScenarioComparison(client,org,refs),metrics)
}
