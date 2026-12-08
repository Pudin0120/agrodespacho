import {moneyToMinor,minorToMoney} from './foundation.mjs'
import {ProjectionError} from './projection-ledger.mjs'
import {analyzeSourceEconomics} from './source-economics.mjs'
import {compareScenarioRevisions,parseRevisionRefs} from './scenario-comparison.mjs'
import {replayScenarioRevision} from './scenario-replay.mjs'
const check=(ok,code,detail=null)=>{if(!ok)throw new ProjectionError(code,detail)}
const money=moneyToMinor,fmt=minorToMoney
const cap=10n**24n-1n
export const varianceLabels=Object.freeze({quantity:'Cambio de cantidad a margen unitario original',price:'Cambio de precio a cantidad alternativa',unit_cost:'Cambio de costo unitario a cantidad alternativa',new_sales:'Nuevas hipótesis de venta',removed_sales:'Hipótesis de venta retiradas',structural:'Cambios de fecha o categoría de ingreso',unattributed:'Variación sin contrafactual monetario admisible',operating_expenses:'Variación de gastos operativos de la fuente',manual_operating:'Variación del resultado operativo manual',nonoperating:'Variación del resultado fuera de operación'})
const keys=Object.keys(varianceLabels),contributionKeys=keys.slice(0,7)
const zeros=()=>Object.fromEntries(keys.map(k=>[k,0n]))
const serialize=o=>Object.fromEntries(Object.entries(o).map(([k,v])=>[k,fmt(v)]))
const sum=(o,ks)=>ks.reduce((n,k)=>n+o[k],0n)
function qty(v){check(typeof v==='string'&&/^\d{1,15}(?:\.\d{1,3})?$/.test(v),'VARIANCE_INVALID_QUANTITY');const [w,f='']=v.split('.'),n=BigInt(w)*1000n+BigInt(f.padEnd(3,'0'));check(n>0n,'VARIANCE_INVALID_QUANTITY');return n}
const product=(q,p)=>(q*p+500n)/1000n
function rowAmounts(r){
 const q=qty(r.quantity),p=money(r.unit_price),c=money(r.unit_cost),sales=money(r.net_sales),cost=money(r.direct_cost)
 check(p>=0n&&c>=0n&&product(q,p)===sales&&product(q,c)===cost&&sales-cost===money(r.direct_contribution),'VARIANCE_ROW_RECONCILIATION_FAILED',r.source_id)
 return {q,p,c,sales,cost,margin:sales-cost}
}
const month=r=>r.date.slice(0,7)+'-01'
function rowDelta(a,b){
 const x=a?rowAmounts(a):null,y=b?rowAmounts(b):null
 const delta=(y?.margin??0n)-(x?.margin??0n),effects=zeros()
 let status,reason=null
 if(!a){status='added';effects.new_sales=delta}
 else if(!b){status='removed';effects.removed_sales=delta}
 else if(a.date!==b.date||a.revenue_bucket!==b.revenue_bucket){status='structural';reason='date_or_revenue_bucket_changed';effects.structural=delta}
 else{
  // Quantity first, then price, then unit cost. Recompute each stage
  // with the compiler's per-row cent rounding, so there is no residual.
  const midRevenue=product(y.q,x.p),midCost=product(y.q,x.c)
  if(midRevenue>cap||midCost>cap||midRevenue===0n){
   status='unattributed';reason='counterfactual_amount_outside_compiler_limits';effects.unattributed=delta
  }else{
   status='matched'
   effects.quantity=midRevenue-midCost-x.margin
   effects.price=y.sales-midRevenue
   effects.unit_cost=midCost-y.cost
  }
 }
 check(sum(effects,contributionKeys)===delta,'VARIANCE_ROW_EFFECT_RECONCILIATION_FAILED')
 return {status,reason,effects,delta}
}
function compareFlow(a,b,k){return money(b?.[k]??'0.00')-money(a?.[k]??'0.00')}
function buildPeriod(a,b,effects){
 const contribution=compareFlow(a.source,b.source,'direct_contribution')
 check(sum(effects,contributionKeys)===contribution,'VARIANCE_CONTRIBUTION_RECONCILIATION_FAILED')
 effects.operating_expenses=-compareFlow(a.source,b.source,'operating_expenses')
 effects.manual_operating=compareFlow(a.manual,b.manual,'operating_profit')
 const operatingDelta=compareFlow(a.projected,b.projected,'operating_profit'),netDelta=compareFlow(a.projected,b.projected,'net_profit')
 effects.nonoperating=netDelta-operatingDelta
 check(sum(effects,keys.slice(0,-1))===operatingDelta&&sum(effects,keys)===netDelta,'VARIANCE_PROFIT_RECONCILIATION_FAILED')
 return {reference_operating_profit:a.projected.operating_profit,alternative_operating_profit:b.projected.operating_profit,reference_net_profit:a.projected.net_profit,alternative_net_profit:b.projected.net_profit,direct_contribution_delta:fmt(contribution),operating_profit_delta:fmt(operatingDelta),net_profit_delta:fmt(netDelta),effects:serialize(effects),reconciled:true}
}
export function analyzeOperatingVariance(org,replays){
 check(Array.isArray(replays)&&replays.length===2,'VARIANCE_TWO_REVISIONS_REQUIRED')
 const comparison=compareScenarioRevisions(org,replays)
 check(replays.every(r=>r.operating_source&&r.revision.operating_source),'VARIANCE_VERIFIED_SOURCES_REQUIRED')
 const [a,b]=replays.map(analyzeSourceEconomics),reference=new Map(a.sales_rows.map(r=>[r.source_id,r])),alternative=new Map(b.sales_rows.map(r=>[r.source_id,r]))
 const ids=[...new Set([...reference.keys(),...alternative.keys()])].sort()
 check(reference.size===a.sales_rows.length&&alternative.size===b.sales_rows.length,'VARIANCE_DUPLICATE_SOURCE')
 const monthly=new Map(a.months.map(m=>[m.month_start,zeros()])),horizon=zeros(),rows=[]
 for(const id of ids){
  const x=reference.get(id)??null,y=alternative.get(id)??null
  const d=rowDelta(x,y)
  // Structural moves remove the old contribution in the old month and add
  // the new contribution in the new month. Never shift historical activity.
  if(d.status==='structural'){
   const first=monthly.get(month(x)),last=monthly.get(month(y))
   check(first&&last,'VARIANCE_MONTH_SCOPE_MISMATCH')
   first.structural-=money(x.direct_contribution);last.structural+=money(y.direct_contribution)
  }else{
   const m=monthly.get(month(y??x));check(m,'VARIANCE_MONTH_SCOPE_MISMATCH')
   for(const k of contributionKeys)m[k]+=d.effects[k]
  }
  for(const k of contributionKeys)horizon[k]+=d.effects[k]
  rows.push({source_id:id,status:d.status,reason:d.reason,reference:x,alternative:y,effects:serialize(Object.fromEntries(contributionKeys.map(k=>[k,d.effects[k]]))),direct_contribution_delta:fmt(d.delta),sales_delta:fmt(compareFlow(x,y,'net_sales')),direct_cost_delta:fmt(compareFlow(x,y,'direct_cost')),tax_delta:fmt(compareFlow(x,y,'output_tax')),collections_in_horizon_delta:fmt(compareFlow(x,y,'collections_in_horizon')),collections_after_horizon_delta:fmt(compareFlow(x,y,'collections_after_horizon'))})
 }
 const months=a.months.map((m,i)=>{
  check(m.month_start===b.months[i].month_start,'VARIANCE_MONTH_SCOPE_MISMATCH')
  return {month_start:m.month_start,...buildPeriod(m,b.months[i],monthly.get(m.month_start))}
 })
 const summary=buildPeriod(a.summary,b.summary,horizon)
 for(const k of keys)check(months.reduce((n,m)=>n+money(m.effects[k]),0n)===money(summary.effects[k]),'VARIANCE_HORIZON_RECONCILIATION_FAILED',k)
 check(summary.operating_profit_delta===comparison.variants[1].horizon.operating_profit.delta&&summary.net_profit_delta===comparison.variants[1].horizon.net_profit.delta,'VARIANCE_COMPARISON_RECONCILIATION_FAILED')
 const coverage=Object.fromEntries(['matched','added','removed','structural','unattributed'].map(s=>[s,rows.filter(r=>r.status===s).length]))
 const collectionDelta={net_sales:fmt(compareFlow(a.sales_summary,b.sales_summary,'net_sales')),direct_cost:fmt(compareFlow(a.sales_summary,b.sales_summary,'direct_cost')),output_tax:fmt(compareFlow(a.sales_summary,b.sales_summary,'output_tax')),gross_receivable:fmt(compareFlow(a.sales_summary,b.sales_summary,'gross_receivable')),collections_in_horizon:fmt(compareFlow(a.sales_summary,b.sales_summary,'collections_in_horizon')),collections_after_horizon:fmt(compareFlow(a.sales_summary,b.sales_summary,'collections_after_horizon'))}
 check(money(collectionDelta.net_sales)+money(collectionDelta.output_tax)===money(collectionDelta.gross_receivable)&&money(collectionDelta.collections_in_horizon)+money(collectionDelta.collections_after_horizon)===money(collectionDelta.gross_receivable),'VARIANCE_COLLECTION_RECONCILIATION_FAILED')
 const pin=v=>({scenario_id:v.scenario_id,revision_id:v.revision_id,revision:v.revision,title:v.title,input_sha256:v.input_sha256})
 return {schema_version:1,source:'reconciled_operating_variance_attribution',organization_id:org,classification_version_id:comparison.classification_version_id,currency_code:comparison.currency_code,start_month:comparison.start_month,end_month_exclusive:comparison.end_month_exclusive,reference:pin(comparison.variants[0]),alternative:pin(comparison.variants[1]),coverage,summary,months,rows,collection_delta:collectionDelta,policies:{matching:'exact_source_uuid_and_unchanged_date_and_revenue_bucket; no_name_based_matching',decomposition:'quantity_then_price_then_unit_cost; interaction_assigned_by_order',rounding:'compiler_per_row_half_up_cent',structural:'remove_old_contribution_at_old_date_add_new_contribution_at_new_date',unattributed:'counterfactual_outside_amount_limits_retained_as_explicit_residual',collections:'gross_scheduled_sales_collections_only; separate_from_profit',manual:'not_assigned_to_driver_rows',scope:'scenario_comparison_not_actual_product_profitability',official_ledger_writes:0}}
}
export async function loadOperatingVariance(client,org,refs){
 const parsed=parseRevisionRefs(refs.map(r=>r.scenario_id+':'+r.revision_id))
 check(parsed.length===2,'VARIANCE_TWO_REVISIONS_REQUIRED')
 const replays=await Promise.all(parsed.map(r=>replayScenarioRevision(client,org,r.scenario_id,r.revision_id)))
 check(replays.every(Boolean),'COMPARISON_REVISION_NOT_FOUND')
 return analyzeOperatingVariance(org,replays)
}
