import {operationalDecimal as decimal,formatOperationalDecimal as fmt} from '../financial-intelligence/operational-targets.mjs'
export const efficiencyReadLimit=12000
const pageSize=1000
const S=100000000n,check=(ok,code)=>{if(!ok)throw Error(code)},uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i
const date=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T00:00:00Z'))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v
const abs=v=>v<0n?-v:v
export const roundedDivision=(n,d)=>(n<0n?-1n:1n)*((abs(n)+d/2n)/d)
const ratio=(n,d)=>d>0n?fmt(roundedDivision(n*S,d)):null
export const efficiencyDimensions=Object.freeze({product:'Producto',presentation:'Presentación',vehicle:'Vehículo',branch:'Sucursal',supplier:'Productor / proveedor',customer:'Cliente'})
const dimensionKeys={product:'product_id',presentation:'presentation_id',vehicle:'vehicle_id',branch:'branch_id',supplier:'supplier_id',customer:'customer_id'}
export function parseEfficiencyScope(q,today){
 const one=k=>{const v=q.getAll(k);check(v.length===1,'INVALID_EFFICIENCY_SCOPE');return v[0]}
 const from=one('from'),to=one('to'),dimension=one('dimension')
 check(date(today)&&date(from)&&date(to)&&from<=to&&to<=today&&Date.parse(to)-Date.parse(from)<=365*86400000&&Object.hasOwn(efficiencyDimensions,dimension),'INVALID_EFFICIENCY_SCOPE')
 return {from,to,dimension}
}
function commercialComponents(row,values){
 return inspectCommercialComponents(row,values).components
}
function inspectCommercialComponents(row,values){
 // Use only the terms of the actual dispatch profitability equation.
 // Unknown or inconsistent inputs remain unavailable instead of being inferred.
 if(typeof row.modality!=='string'||!row.modality)return {components:null,reason:'modality_unavailable'}
 if(values.approved_logistics_cost===null||values.provisional_contribution===null)return {components:null,reason:'commercial_totals_unavailable'}
 const read=k=>row[k]===undefined?null:decimal(row[k])
 const direct=row.modality==='direct'
 const revenue=direct?read('accepted_sales_value'):read('commission_amount')
 const goods=direct?read('accepted_goods_cost'):0n,loss=direct?read('delivery_loss_cost'):0n
 if(revenue===null||goods===null||loss===null)return {components:null,reason:'commercial_components_unavailable'}
 if(revenue<0n||goods<0n||loss<0n||values.approved_logistics_cost<0n)return {components:null,reason:'signed_commercial_components'}
 if(revenue-goods-loss-values.approved_logistics_cost!==values.provisional_contribution)return {components:null,reason:'commercial_equation_mismatch'}
 return {components:{direct,revenue,goods,loss},reason:null}
}
function normalized(row,org,scope){
 check(row?.organization_id===org&&uuid.test(row.dispatch_item_id)&&uuid.test(row.dispatch_id)&&uuid.test(row.presentation_id)&&date(row.completion_date)&&row.completion_date>=scope.from&&row.completion_date<=scope.to&&/^[A-Z]{3}$/.test(row.currency_code)&&typeof row.reviewed_inputs_complete==='boolean'&&typeof row.unit==='string'&&row.unit.length>0&&row.unit.length<=32,'INVALID_EFFICIENCY_FACT')
 const group=row[dimensionKeys[scope.dimension]]
 check(group===null||typeof group==='string'&&uuid.test(group),'INVALID_EFFICIENCY_GROUP')
 const values=Object.fromEntries(['shipped_qty','shipped_kg','accepted_qty','approved_logistics_cost','provisional_contribution'].map(k=>[k,decimal(row[k])]))
 for(const k of ['shipped_qty','shipped_kg','accepted_qty'])check(values[k]===null||values[k]>=0n,'INVALID_EFFICIENCY_QUANTITY')
 return {id:row.dispatch_item_id,dispatch:row.dispatch_id,presentation:row.presentation_id,group,unit:row.unit,currency:row.currency_code,reviewed:row.reviewed_inputs_complete,month:row.completion_date.slice(0,7)+'-01',commercial:commercialComponents(row,values),...values}
}
const fresh=()=>({items:0,dispatches:new Set(),reviewed_items:0,weight_items:0,weight:0n,cost_items:0,cost:0n,paired_items:0,paired_weight:0n,paired_cost:0n,reviewed_paired_items:0,reviewed_weight:0n,reviewed_cost:0n,contribution_items:0,contribution_weight:0n,contribution:0n,quantity_items:0,quantity:0n,accepted_items:0,accepted_basis:0n,accepted:0n,quantity_cost_items:0,quantity_cost_quantity:0n,quantity_cost:0n,missing_weight:0,missing_cost:0,missing_both:0,negative_cost:0,unreviewed:0,unpaired_known_cost:0n,unpaired_cost_items:0,commercial_items:0,commercial_weight:0n,commercial_direct_sales:0n,commercial_commissions:0n,commercial_goods_cost:0n,commercial_loss_cost:0n,commercial_logistics:0n,commercial_contribution:0n,direct_items:0,intermediated_items:0})
function add(a,r){
 a.items++;a.dispatches.add(r.dispatch)
 if(r.reviewed)a.reviewed_items++
 const w=r.shipped_kg,c=r.approved_logistics_cost,p=r.provisional_contribution,q=r.shipped_qty,x=r.accepted_qty
 if(w===null||w<=0n)a.missing_weight++
 if(c===null)a.missing_cost++
 if((w===null||w<=0n)&&c===null)a.missing_both++
 if(c!==null&&c<0n)a.negative_cost++
 if(!r.reviewed)a.unreviewed++
 if(c!==null&&(w===null||w<=0n)){a.unpaired_known_cost+=c;a.unpaired_cost_items++}
 if(w!==null&&w>0n){a.weight_items++;a.weight+=w}
 if(c!==null){a.cost_items++;a.cost+=c}
 if(w!==null&&w>0n&&c!==null){a.paired_items++;a.paired_weight+=w;a.paired_cost+=c;if(r.reviewed){a.reviewed_paired_items++;a.reviewed_weight+=w;a.reviewed_cost+=c}}
 if(w!==null&&w>0n&&p!==null){a.contribution_items++;a.contribution_weight+=w;a.contribution+=p}
 if(r.commercial&&r.reviewed&&w!==null&&w>0n){
  const e=r.commercial;a.commercial_items++;a.commercial_weight+=w;a.commercial_goods_cost+=e.goods;a.commercial_loss_cost+=e.loss;a.commercial_logistics+=c;a.commercial_contribution+=p
  if(e.direct){a.direct_items++;a.commercial_direct_sales+=e.revenue}else{a.intermediated_items++;a.commercial_commissions+=e.revenue}
 }
 if(q!==null&&q>0n){a.quantity_items++;a.quantity+=q;if(x!==null){a.accepted_items++;a.accepted_basis+=q;a.accepted+=x}if(c!==null){a.quantity_cost_items++;a.quantity_cost_quantity+=q;a.quantity_cost+=c}}
}
function output(a,unit=null){
 const result={items:a.items,dispatches:a.dispatches.size,reviewed_items:a.reviewed_items,weight_items:a.weight_items,known_weight_kg:a.weight_items?fmt(a.weight):null,cost_items:a.cost_items,known_cost:a.cost_items?fmt(a.cost):null,paired_items:a.paired_items,paired_weight_kg:a.paired_items?fmt(a.paired_weight):null,paired_cost:a.paired_items?fmt(a.paired_cost):null,cost_per_kg:ratio(a.paired_cost,a.paired_weight),reviewed_paired_items:a.reviewed_paired_items,reviewed_weight_kg:a.reviewed_paired_items?fmt(a.reviewed_weight):null,reviewed_cost:a.reviewed_paired_items?fmt(a.reviewed_cost):null,reviewed_cost_per_kg:ratio(a.reviewed_cost,a.reviewed_weight),contribution_items:a.contribution_items,contribution_weight_kg:a.contribution_items?fmt(a.contribution_weight):null,known_contribution:a.contribution_items?fmt(a.contribution):null,contribution_per_kg:ratio(a.contribution,a.contribution_weight),complete_cost_weight:a.items>0&&a.reviewed_paired_items===a.items,missing_weight_items:a.missing_weight,missing_cost_items:a.missing_cost,missing_both_items:a.missing_both,negative_cost_items:a.negative_cost,unreviewed_items:a.unreviewed,unpaired_cost_items:a.unpaired_cost_items,unpaired_known_cost:a.unpaired_cost_items?fmt(a.unpaired_known_cost):null,commercial:{items:a.commercial_items,direct_items:a.direct_items,intermediated_items:a.intermediated_items,weight_kg:a.commercial_items?fmt(a.commercial_weight):null,direct_sales:a.commercial_items?fmt(a.commercial_direct_sales):null,commissions:a.commercial_items?fmt(a.commercial_commissions):null,goods_cost:a.commercial_items?fmt(a.commercial_goods_cost):null,loss_cost:a.commercial_items?fmt(a.commercial_loss_cost):null,logistics_cost:a.commercial_items?fmt(a.commercial_logistics):null,contribution:a.commercial_items?fmt(a.commercial_contribution):null,complete:a.items>0&&a.commercial_items===a.items}}
 if(unit!==null)Object.assign(result,{unit,quantity_items:a.quantity_items,shipped_quantity:a.quantity_items?fmt(a.quantity):null,accepted_items:a.accepted_items,accepted_quantity:a.accepted_items?fmt(a.accepted):null,accepted_basis_quantity:a.accepted_items?fmt(a.accepted_basis):null,acceptance_percent:ratio(a.accepted*100n,a.accepted_basis),quantity_cost_items:a.quantity_cost_items,paired_quantity:a.quantity_cost_items?fmt(a.quantity_cost_quantity):null,cost_per_unit:ratio(a.quantity_cost,a.quantity_cost_quantity)})
 return result
}
export function buildLogisticsEfficiency(org,scope,currency,today,rows,totalCount){
 const p=parseEfficiencyScope(new URLSearchParams(scope),today)
 check(uuid.test(org)&&/^[A-Z]{3}$/.test(currency)&&Array.isArray(rows)&&rows.length<=efficiencyReadLimit&&Number.isSafeInteger(totalCount)&&totalCount>=rows.length,'INVALID_EFFICIENCY_SOURCE')
 const base={schema_version:1,source:'completed_dispatch_matched_unit_economics',organization_id:org,currency_code:currency,as_of:today,scope:p,coverage:{total_rows:totalCount,loaded_rows:rows.length,other_currency_rows:null,active_currency_rows:null},policies:{basis:'matched_rows_with_positive_recorded_weight_and_known_cost; not_accepted_weight_or_distance',coverage:'no_partial_period_aggregates_when_read_limit_truncates; no_zero_fill_for_missing_amounts',read_consistency:'bounded_keyset_reads_with_count_and_identity_checks; not_a_transactional_snapshot',reviewed:'existing_reviewed_inputs_complete_flag_not_accounting_certification',units:'quantity_ratios_only_within_identical_presentation_and_unit',cost:'approved_logistics_cost_as_recorded; signed_adjustments_preserved',contribution:'known_operating_contribution_not_net_profit',commercial:'direct_sales_less_goods_loss_and_logistics_or_commission_less_logistics; only_individually_reconciled_reviewed_rows_with_positive_weight_and_nonnegative_components',precision:'text_decimal_source_up_to_eight_places; rounded_ratios',official_ledger_writes:0}}
 if(totalCount!==rows.length)return {...base,status:'window_too_large',summary:null,groups:[],units:[],months:[]}
 const all=rows.map(r=>normalized(r,org,p)),seen=new Set()
 for(const r of all){check(!seen.has(r.id),'DUPLICATE_EFFICIENCY_FACT');seen.add(r.id)}
 const active=all.filter(r=>r.currency===currency),summary=fresh(),groups=new Map(),units=new Map(),months=new Map()
 for(let m=p.from.slice(0,7)+'-01';m<=p.to;){
  months.set(m,fresh());const d=new Date(m+'T00:00:00Z');d.setUTCMonth(d.getUTCMonth()+1);m=d.toISOString().slice(0,10)
 }
 for(const r of active){
  add(summary,r);add(months.get(r.month),r)
  const key=r.group??'unassigned'
  if(!groups.has(key))groups.set(key,fresh())
  add(groups.get(key),r)
  const unitKey=r.presentation+':'+r.unit
  if(!units.has(unitKey))units.set(unitKey,{presentation_id:r.presentation,unit:r.unit,values:fresh()})
  add(units.get(unitKey).values,r)
 }
 return {...base,status:'calculated',coverage:{...base.coverage,other_currency_rows:all.length-active.length,active_currency_rows:active.length},summary:output(summary),months:[...months].map(([month_start,v])=>({month_start,partial_calendar_month:month_start<p.from||new Date(Date.UTC(Number(month_start.slice(0,4)),Number(month_start.slice(5,7)),0)).toISOString().slice(0,10)>p.to,...output(v)})),groups:[...groups].sort(([a],[b])=>a.localeCompare(b)).map(([key,v])=>({key,...output(v)})),units:[...units].sort(([a],[b])=>a.localeCompare(b)).map(([key,v])=>({key,presentation_id:v.presentation_id,...output(v.values,v.unit)}))}
}
async function readLogisticsFacts(client,org,scope,today){
 const p=parseEfficiencyScope(new URLSearchParams(scope),today)
 check(uuid.test(org),'INVALID_EFFICIENCY_ORG')
 const fields='organization_id,dispatch_item_id,dispatch_id,product_id,presentation_id,vehicle_id,branch_id,supplier_id,customer_id,completion_date,currency_code,unit,modality,reviewed_inputs_complete,accepted_sales_value::text,accepted_goods_cost::text,delivery_loss_cost::text,commission_amount::text,shipped_qty::text,shipped_kg::text,accepted_qty::text,approved_logistics_cost::text,provisional_contribution::text'
 const scoped=()=>client.from('bi_delivery_facts').select(fields,{count:'exact'}).eq('organization_id',org).gte('completion_date',p.from).lte('completion_date',p.to)
 const rows=[];let expected=null,cursor=null
 for(let page=0;page<=Math.ceil(efficiencyReadLimit/pageSize);page++){
  let query=scoped()
  if(cursor!==null)query=query.gt('dispatch_item_id',cursor)
  const q=await query.order('dispatch_item_id',{ascending:true}).limit(pageSize)
  check(!q.error&&Array.isArray(q.data)&&Number.isSafeInteger(q.count)&&q.count>=q.data.length,'EFFICIENCY_SOURCE_UNAVAILABLE')
  if(expected===null){
   expected=q.count
   if(expected>efficiencyReadLimit)return {scope:p,rows:[],totalCount:expected}
  }else check(q.count===expected-rows.length,'EFFICIENCY_SOURCE_CHANGED')
  if(rows.length===expected){check(q.data.length===0,'EFFICIENCY_SOURCE_CHANGED');break}
  check(q.data.length>0&&q.data.length<=pageSize&&rows.length+q.data.length<=expected,'EFFICIENCY_SOURCE_CHANGED')
  for(const row of q.data){
   const id=row?.dispatch_item_id
   check(typeof id==='string'&&uuid.test(id)&&(cursor===null||id.toLowerCase()>cursor.toLowerCase()),'EFFICIENCY_SOURCE_CHANGED')
   rows.push(row);cursor=id
  }
  if(rows.length===expected)break
 }
 check(expected!==null&&rows.length===expected,'EFFICIENCY_SOURCE_CHANGED')
 // A count check detects changes in the size of the source, not edits to existing rows.
 const end=await client.from('bi_delivery_facts').select('dispatch_item_id',{count:'exact',head:true}).eq('organization_id',org).gte('completion_date',p.from).lte('completion_date',p.to)
 check(!end.error&&end.count===expected,'EFFICIENCY_SOURCE_CHANGED')
 return {scope:p,rows,totalCount:expected}
}

export async function loadLogisticsEfficiency(client,org,scope,currency,today){
 const read=await readLogisticsFacts(client,org,scope,today)
 return buildLogisticsEfficiency(org,read.scope,currency,today,read.rows,read.totalCount)
}
export const evidenceReasons=Object.freeze({other_currency:'Moneda excluida del análisis',missing_weight:'Sin peso positivo',missing_cost:'Costo no disponible',negative_cost:'Ajuste negativo de costo',missing_contribution:'Contribución no disponible',review_pending:'Insumos de revisión incompletos',modality_unavailable:'Modalidad no disponible',commercial_totals_unavailable:'Totales comerciales no disponibles',commercial_components_unavailable:'Componentes comerciales no disponibles',signed_commercial_components:'Componentes comerciales negativos',commercial_equation_mismatch:'Ecuación comercial no conciliada'})
export function buildLogisticsEvidence(org,scope,currency,today,rows,totalCount){
 const p=parseEfficiencyScope(new URLSearchParams(scope),today)
 check(uuid.test(org)&&/^[A-Z]{3}$/.test(currency)&&Array.isArray(rows)&&rows.length<=efficiencyReadLimit&&Number.isSafeInteger(totalCount)&&totalCount>=rows.length,'INVALID_EVIDENCE_SOURCE')
 const base={schema_version:1,source:'completed_dispatch_economics_evidence',organization_id:org,currency_code:currency,as_of:today,scope:p,total_rows:totalCount,loaded_rows:rows.length,policies:{scope:'same_read_model_and_scope_as_efficiency; no_transactional_snapshot',reasons:'overlapping_observed_conditions_not_root_cause_diagnosis',cost:'approved_logistics_cost_may_be_zero_when_no_allocation_exists; review_flag_required_for_complete_basis',currency:'other_currency_rows_are_excluded_not_conversion_errors',official_ledger_writes:0}}
 if(totalCount!==rows.length)return {...base,status:'window_too_large',summary:null,rows:[]}
 const seen=new Set(),counts=Object.fromEntries(Object.keys(evidenceReasons).map(k=>[k,0])),details=[]
 let active=0,paired=0,reviewed=0,commercial=0,contribution=0,clean=0
 for(const raw of rows){
  const r=normalized(raw,org,p)
  check(!seen.has(r.id),'DUPLICATE_EFFICIENCY_FACT');seen.add(r.id)
  const w=r.shipped_kg,c=r.approved_logistics_cost,profit=r.provisional_contribution,issues=[]
  const inCurrency=r.currency===currency,positiveWeight=w!==null&&w>0n
  const inspection=inspectCommercialComponents(raw,r)
  if(!inCurrency)issues.push('other_currency')
  if(!positiveWeight)issues.push('missing_weight')
  if(c===null)issues.push('missing_cost')
  if(c!==null&&c<0n)issues.push('negative_cost')
  if(profit===null)issues.push('missing_contribution')
  if(!r.reviewed)issues.push('review_pending')
  if(inspection.reason)issues.push(inspection.reason)
  const eligibility={cost_weight:inCurrency&&positiveWeight&&c!==null,reviewed_cost_weight:inCurrency&&positiveWeight&&c!==null&&r.reviewed,contribution_weight:inCurrency&&positiveWeight&&profit!==null,commercial:inCurrency&&positiveWeight&&r.reviewed&&inspection.components!==null}
  if(inCurrency)active++
  if(eligibility.cost_weight)paired++
  if(eligibility.reviewed_cost_weight)reviewed++
  if(eligibility.contribution_weight)contribution++
  if(eligibility.commercial)commercial++
  if(!issues.length)clean++
  for(const issue of issues)counts[issue]++
  details.push({dispatch_item_id:r.id,dispatch_id:r.dispatch,group_key:r.group??'unassigned',presentation_id:r.presentation,completion_date:raw.completion_date,unit:r.unit,currency_code:r.currency,modality:typeof raw.modality==='string'?raw.modality:null,weight_kg:fmt(w),shipped_quantity:fmt(r.shipped_qty),accepted_quantity:fmt(r.accepted_qty),approved_logistics_cost:fmt(c),provisional_contribution:fmt(profit),reviewed:r.reviewed,eligibility,issues})
 }
 return {...base,status:'calculated',summary:{active_currency_rows:active,excluded_currency_rows:rows.length-active,clean_rows:clean,flagged_rows:rows.length-clean,cost_weight_rows:paired,reviewed_cost_weight_rows:reviewed,contribution_weight_rows:contribution,commercial_rows:commercial,reason_counts:counts},rows:details}
}
export async function loadLogisticsEvidence(client,org,scope,currency,today){
 const read=await readLogisticsFacts(client,org,scope,today)
 return buildLogisticsEvidence(org,read.scope,currency,today,read.rows,read.totalCount)
}
export function filterLogisticsEvidence(report,input){
 check(report?.source==='completed_dispatch_economics_evidence'&&report.status==='calculated'&&input&&typeof input==='object','INVALID_EVIDENCE_FILTER')
 const {reason,group,month,dispatch,eligibility}=input
 check(reason==='all'||reason==='flagged'||reason==='clean'||Object.hasOwn(evidenceReasons,reason),'INVALID_EVIDENCE_REASON')
 check(group===''||group==='unassigned'||uuid.test(group),'INVALID_EVIDENCE_GROUP')
 check(month===''||date(month)&&month.endsWith('-01'),'INVALID_EVIDENCE_MONTH')
 check(dispatch===''||uuid.test(dispatch),'INVALID_EVIDENCE_DISPATCH')
 check(['all','cost_weight','reviewed_cost_weight','contribution_weight','commercial','excluded_commercial'].includes(eligibility),'INVALID_EVIDENCE_ELIGIBILITY')
 return report.rows.filter(r=>(reason==='all'||reason==='flagged'&&r.issues.length>0||reason==='clean'&&r.issues.length===0||r.issues.includes(reason))&&(!group||r.group_key===group)&&(!month||r.completion_date.slice(0,7)===month.slice(0,7))&&(!dispatch||r.dispatch_id===dispatch)&&(eligibility==='all'||eligibility==='excluded_commercial'&&!r.eligibility.commercial||r.eligibility[eligibility]===true)).sort((a,b)=>b.completion_date.localeCompare(a.completion_date)||a.dispatch_id.localeCompare(b.dispatch_id)||a.dispatch_item_id.localeCompare(b.dispatch_item_id))
}
