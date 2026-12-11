import {operationalDecimal as decimal,formatOperationalDecimal as fmt} from '../financial-intelligence/operational-targets.mjs'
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
function normalized(row,org,scope){
 check(row?.organization_id===org&&uuid.test(row.dispatch_item_id)&&uuid.test(row.dispatch_id)&&uuid.test(row.presentation_id)&&date(row.completion_date)&&row.completion_date>=scope.from&&row.completion_date<=scope.to&&/^[A-Z]{3}$/.test(row.currency_code)&&typeof row.reviewed_inputs_complete==='boolean'&&typeof row.unit==='string'&&row.unit.length>0&&row.unit.length<=32,'INVALID_EFFICIENCY_FACT')
 const group=row[dimensionKeys[scope.dimension]]
 check(group===null||typeof group==='string'&&uuid.test(group),'INVALID_EFFICIENCY_GROUP')
 const values=Object.fromEntries(['shipped_qty','shipped_kg','accepted_qty','approved_logistics_cost','provisional_contribution'].map(k=>[k,decimal(row[k])]))
 for(const k of ['shipped_qty','shipped_kg','accepted_qty'])check(values[k]===null||values[k]>=0n,'INVALID_EFFICIENCY_QUANTITY')
 return {id:row.dispatch_item_id,dispatch:row.dispatch_id,presentation:row.presentation_id,group,unit:row.unit,currency:row.currency_code,reviewed:row.reviewed_inputs_complete,...values}
}
const fresh=()=>({items:0,dispatches:new Set(),reviewed_items:0,weight_items:0,weight:0n,cost_items:0,cost:0n,paired_items:0,paired_weight:0n,paired_cost:0n,reviewed_paired_items:0,reviewed_weight:0n,reviewed_cost:0n,contribution_items:0,contribution_weight:0n,contribution:0n,quantity_items:0,quantity:0n,accepted_items:0,accepted_basis:0n,accepted:0n,quantity_cost_items:0,quantity_cost_quantity:0n,quantity_cost:0n})
function add(a,r){
 a.items++;a.dispatches.add(r.dispatch)
 if(r.reviewed)a.reviewed_items++
 const w=r.shipped_kg,c=r.approved_logistics_cost,p=r.provisional_contribution,q=r.shipped_qty,x=r.accepted_qty
 if(w!==null&&w>0n){a.weight_items++;a.weight+=w}
 if(c!==null){a.cost_items++;a.cost+=c}
 if(w!==null&&w>0n&&c!==null){a.paired_items++;a.paired_weight+=w;a.paired_cost+=c;if(r.reviewed){a.reviewed_paired_items++;a.reviewed_weight+=w;a.reviewed_cost+=c}}
 if(w!==null&&w>0n&&p!==null){a.contribution_items++;a.contribution_weight+=w;a.contribution+=p}
 if(q!==null&&q>0n){a.quantity_items++;a.quantity+=q;if(x!==null){a.accepted_items++;a.accepted_basis+=q;a.accepted+=x}if(c!==null){a.quantity_cost_items++;a.quantity_cost_quantity+=q;a.quantity_cost+=c}}
}
function output(a,unit=null){
 const result={items:a.items,dispatches:a.dispatches.size,reviewed_items:a.reviewed_items,weight_items:a.weight_items,known_weight_kg:a.weight_items?fmt(a.weight):null,cost_items:a.cost_items,known_cost:a.cost_items?fmt(a.cost):null,paired_items:a.paired_items,paired_weight_kg:a.paired_items?fmt(a.paired_weight):null,paired_cost:a.paired_items?fmt(a.paired_cost):null,cost_per_kg:ratio(a.paired_cost,a.paired_weight),reviewed_paired_items:a.reviewed_paired_items,reviewed_weight_kg:a.reviewed_paired_items?fmt(a.reviewed_weight):null,reviewed_cost:a.reviewed_paired_items?fmt(a.reviewed_cost):null,reviewed_cost_per_kg:ratio(a.reviewed_cost,a.reviewed_weight),contribution_items:a.contribution_items,contribution_weight_kg:a.contribution_items?fmt(a.contribution_weight):null,known_contribution:a.contribution_items?fmt(a.contribution):null,contribution_per_kg:ratio(a.contribution,a.contribution_weight),complete_cost_weight:a.items>0&&a.reviewed_paired_items===a.items}
 if(unit!==null)Object.assign(result,{unit,quantity_items:a.quantity_items,shipped_quantity:a.quantity_items?fmt(a.quantity):null,accepted_items:a.accepted_items,accepted_quantity:a.accepted_items?fmt(a.accepted):null,accepted_basis_quantity:a.accepted_items?fmt(a.accepted_basis):null,acceptance_percent:ratio(a.accepted*100n,a.accepted_basis),quantity_cost_items:a.quantity_cost_items,paired_quantity:a.quantity_cost_items?fmt(a.quantity_cost_quantity):null,cost_per_unit:ratio(a.quantity_cost,a.quantity_cost_quantity)})
 return result
}
export function buildLogisticsEfficiency(org,scope,currency,today,rows,totalCount){
 const p=parseEfficiencyScope(new URLSearchParams(scope),today)
 check(uuid.test(org)&&/^[A-Z]{3}$/.test(currency)&&Array.isArray(rows)&&rows.length<=1000&&Number.isSafeInteger(totalCount)&&totalCount>=rows.length,'INVALID_EFFICIENCY_SOURCE')
 const base={schema_version:1,source:'completed_dispatch_matched_unit_economics',organization_id:org,currency_code:currency,as_of:today,scope:p,coverage:{total_rows:totalCount,loaded_rows:rows.length,other_currency_rows:null,active_currency_rows:null},policies:{basis:'matched_rows_with_positive_recorded_weight_and_known_cost; not_accepted_weight_or_distance',coverage:'no_partial_period_aggregates_when_read_limit_truncates; no_zero_fill_for_missing_amounts',reviewed:'existing_reviewed_inputs_complete_flag_not_accounting_certification',units:'quantity_ratios_only_within_identical_presentation_and_unit',cost:'approved_logistics_cost_as_recorded; signed_adjustments_preserved',contribution:'known_operating_contribution_not_net_profit',precision:'text_decimal_source_up_to_eight_places; rounded_ratios',official_ledger_writes:0}}
 if(totalCount!==rows.length)return {...base,status:'window_too_large',summary:null,groups:[],units:[]}
 const all=rows.map(r=>normalized(r,org,p)),seen=new Set()
 for(const r of all){check(!seen.has(r.id),'DUPLICATE_EFFICIENCY_FACT');seen.add(r.id)}
 const active=all.filter(r=>r.currency===currency),summary=fresh(),groups=new Map(),units=new Map()
 for(const r of active){
  add(summary,r)
  const key=r.group??'unassigned'
  if(!groups.has(key))groups.set(key,fresh())
  add(groups.get(key),r)
  const unitKey=r.presentation+':'+r.unit
  if(!units.has(unitKey))units.set(unitKey,{presentation_id:r.presentation,unit:r.unit,values:fresh()})
  add(units.get(unitKey).values,r)
 }
 return {...base,status:'calculated',coverage:{...base.coverage,other_currency_rows:all.length-active.length,active_currency_rows:active.length},summary:output(summary),groups:[...groups].sort(([a],[b])=>a.localeCompare(b)).map(([key,v])=>({key,...output(v)})),units:[...units].sort(([a],[b])=>a.localeCompare(b)).map(([key,v])=>({key,presentation_id:v.presentation_id,...output(v.values,v.unit)}))}
}
export async function loadLogisticsEfficiency(client,org,scope,currency,today){
 const p=parseEfficiencyScope(new URLSearchParams(scope),today)
 check(uuid.test(org),'INVALID_EFFICIENCY_ORG')
 const q=await client.from('bi_delivery_facts').select('organization_id,dispatch_item_id,dispatch_id,product_id,presentation_id,vehicle_id,branch_id,supplier_id,customer_id,completion_date,currency_code,unit,reviewed_inputs_complete,shipped_qty::text,shipped_kg::text,accepted_qty::text,approved_logistics_cost::text,provisional_contribution::text',{count:'exact'}).eq('organization_id',org).gte('completion_date',p.from).lte('completion_date',p.to).order('dispatch_item_id').limit(1000)
 check(!q.error&&Array.isArray(q.data)&&q.count!==null,'EFFICIENCY_SOURCE_UNAVAILABLE')
 return buildLogisticsEfficiency(org,p,currency,today,q.data,q.count)
}
