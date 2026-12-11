import {operationalDecimal,formatOperationalDecimal} from '../financial-intelligence/operational-targets.mjs'
const check=(ok,code)=>{if(!ok)throw Error(code)}
const scale=100000000n
const date=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T00:00:00Z'))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v
const count=v=>{const n=typeof v==='string'&&/^\d{1,15}$/.test(v)?Number(v):v;check(Number.isSafeInteger(n)&&n>=0,'INVALID_CONCENTRATION_COUNT');return n}
export const concentrationDimensions=Object.freeze({customer:'Cliente',supplier:'Productor / proveedor',product:'Producto',destination:'Destino',vehicle:'Vehículo',branch:'Sucursal'})
export const concentrationMetrics=Object.freeze({items:'Partidas terminadas',shipped_kg:'Peso despachado (kg)',direct_sales:'Venta propia',commissions:'Comisiones conocidas',third_party_sales:'Mercancía de terceros comercializada',approved_logistics_cost:'Costo logístico aprobado'})
const pct=(n,d)=>d>0n?formatOperationalDecimal((n*100n*scale+d/2n)/d):null
const hhi=(n,d)=>d>0n?formatOperationalDecimal((n*10000n*scale+d/2n)/d):null
export function parseConcentrationScope(q,today){
 const one=k=>{const a=q.getAll(k);check(a.length===1,'INVALID_CONCENTRATION_SCOPE');return a[0]}
 const from=one('from'),to=one('to'),dimension=one('dimension'),metric=one('metric')
 check(date(today)&&date(from)&&date(to)&&from<=to&&to<=today&&Date.parse(to)-Date.parse(from)<=365*86400000&&Object.hasOwn(concentrationDimensions,dimension)&&Object.hasOwn(concentrationMetrics,metric),'INVALID_CONCENTRATION_SCOPE')
 return {from,to,dimension,metric}
}
function value(o,key,group=false){
 return key==='items'?BigInt(count(o[group?'item_count':'items']))*scale:operationalDecimal(o[key])
}
export function analyzeConcentration(report,scope,currency,today){
 const p=parseConcentrationScope(new URLSearchParams(scope),today)
 check(/^[A-Z]{3}$/.test(currency)&&report?.currency===currency&&report.today===today&&report.from===p.from&&report.to===p.to&&report.dimension===p.dimension&&report.overview&&Array.isArray(report.groups)&&report.groups.length<=1000,'CONCENTRATION_SOURCE_MISMATCH')
 const totalItems=count(report.overview.items),incomplete=count(report.overview.incomplete_items),unvalued=count(report.overview.unvalued_items),otherCurrency=count(report.other_currency_items),groupCount=count(report.group_count)
 check(incomplete<=totalItems&&unvalued<=totalItems&&groupCount>=report.groups.length,'CONCENTRATION_COVERAGE_MISMATCH')
 const seen=new Set()
 const groups=report.groups.map(g=>{
  check(g&&typeof g.dimension_key==='string'&&g.dimension_key.length>0&&g.dimension_key.length<=300&&!seen.has(g.dimension_key)&&(g.label===null||typeof g.label==='string'&&g.label.length<=500),'INVALID_CONCENTRATION_GROUP')
  seen.add(g.dimension_key)
  const items=count(g.item_count),missing=count(g.incomplete_items),unvalued=count(g.unvalued_items)
  check(items>0&&missing<=items&&unvalued<=items,'INVALID_CONCENTRATION_GROUP_COVERAGE')
  return {key:g.dimension_key,label:g.label,items,incomplete_items:missing,unvalued_items:unvalued,amount:value(g,p.metric,true)}
 })
 const loadedItems=groups.reduce((n,g)=>n+g.items,0)
 check(Number.isSafeInteger(loadedItems)&&loadedItems<=totalItems,'CONCENTRATION_COVERAGE_MISMATCH')
 const completeGroups=groupCount===groups.length&&loadedItems===totalItems
 const total=value(report.overview,p.metric),known=groups.every(g=>g.amount!==null),nonnegative=groups.every(g=>g.amount===null||g.amount>=0n),subtotal=groups.reduce((n,g)=>n+(g.amount??0n),0n)
 const residual=total!==null&&known&&nonnegative&&total>=subtotal?total-subtotal:null
 const blockers=[]
 if(total===null||total<=0n)blockers.push('nonpositive_or_unknown_total')
 if(!known)blockers.push('unknown_group_amounts')
 if(!nonnegative)blockers.push('negative_group_amounts')
 if(!completeGroups)blockers.push('incomplete_group_coverage')
 if(total!==null&&known&&nonnegative&&(subtotal>total||completeGroups&&subtotal!==total))blockers.push('group_total_mismatch')
 if(otherCurrency>0)blockers.push('other_currency_excluded')
 // Activity counts can be classified independently of cost completeness.
 if(p.metric!=='items'&&(incomplete>0||unvalued>0))blockers.push('incomplete_operational_inputs')
 const ranked=[...groups].sort((a,b)=>a.amount===null?b.amount===null?a.key.localeCompare(b.key):1:b.amount===null?-1:a.amount===b.amount?a.key.localeCompare(b.key):a.amount>b.amount?-1:1)
 const usable=total!==null&&total>0n&&known&&nonnegative&&residual!==null
 const exact=blockers.length===0
 const top=n=>exact?pct(ranked.slice(0,n).reduce((sum,g)=>sum+g.amount,0n),total):null
 const squares=usable?ranked.reduce((n,g)=>n+g.amount*g.amount,0n):null
 let bounds=null
 // Only bound the distribution of the reported groups, not exposure to
 // individual legal entities. Unloaded mass can be split among omitted groups.
 const omitted=groupCount-groups.length
 if(usable&&!completeGroups&&omitted>0&&loadedItems<totalItems&&otherCurrency===0&&(p.metric==='items'||incomplete===0&&unvalued===0)){
  const lowerNum=squares*BigInt(omitted)+residual*residual,lowerDen=total*total*BigInt(omitted),upperNum=squares+residual*residual,upperDen=total*total
  bounds={hhi_lower:formatOperationalDecimal(lowerNum*10000n*scale/lowerDen),hhi_upper:formatOperationalDecimal((upperNum*10000n*scale+upperDen-1n)/upperDen),omitted_groups:omitted}
 }
 let cumulative=0n
 return {schema_version:1,source:'operational_group_concentration',currency_code:currency,as_of:today,scope:p,coverage:{items:totalItems,loaded_items:loadedItems,groups:groupCount,loaded_groups:groups.length,complete_groups:completeGroups,incomplete_items:incomplete,unvalued_items:unvalued,other_currency_items:otherCurrency},total:formatOperationalDecimal(total),loaded_amount:known?formatOperationalDecimal(subtotal):null,unloaded_amount:residual===null?null:formatOperationalDecimal(residual),status:exact?'calculated':'limited',blockers,summary:{top_1_percent:top(1),top_3_percent:top(3),top_5_percent:top(5),hhi:exact?hhi(squares,total*total):null,bounds},groups:ranked.map((g,i)=>{if(g.amount!==null)cumulative+=g.amount;return {key:g.key,label:g.label,items:g.items,incomplete_items:g.incomplete_items,unvalued_items:g.unvalued_items,amount:formatOperationalDecimal(g.amount),share_percent:usable&&g.amount!==null?pct(g.amount,total):null,cumulative_percent:exact?pct(cumulative,total):null,rank:exact?i+1:null}}),policies:{scope:'reported_dimension_groups_not_verified_legal_entities_or_market_share',basis:'nonnegative_values_only_no_netting_negative_values; own_sales_commissions_and_third_party_value_separate',coverage:'exact_index_requires_reconciled_complete_groups_currency_and_relevant_inputs; no_missing_zero_fill',hhi:'10000_times_sum_squared_shares; no_regulatory_or_credit_risk_classification',partial:'conditional_mathematical_bounds_only_when_omitted_group_count_and_residual_known; outward_rounding',precision:'returned_decimal_arithmetic_up_to_eight_places; numeric_json_source_precision_not_independently_certified',official_ledger_writes:0}}
}
export function evaluateDependencyPolicy(result,policy){
 check(result?.source==='operational_group_concentration'&&policy&&Object.keys(policy).length===2&&Number.isSafeInteger(policy.maximum_top_1_bps)&&policy.maximum_top_1_bps>=0&&policy.maximum_top_1_bps<=10000&&Number.isSafeInteger(policy.maximum_top_3_bps)&&policy.maximum_top_3_bps>=policy.maximum_top_1_bps&&policy.maximum_top_3_bps<=10000,'INVALID_DEPENDENCY_POLICY')
 const total=operationalDecimal(result.total)
 const assess=(n,threshold)=>{
  if(result.status!=='calculated'||total===null||total<=0n)return {status:'unrated',observed:null,threshold_bps:threshold}
  const amount=result.groups.slice(0,n).reduce((sum,g)=>sum+operationalDecimal(g.amount),0n)
  return {status:amount*10000n>total*BigInt(threshold)?'exceeded':'within',observed:pct(amount,total),threshold_bps:threshold}
 }
 return {top_1:assess(1,policy.maximum_top_1_bps),top_3:assess(3,policy.maximum_top_3_bps)}
}
