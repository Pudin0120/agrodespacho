import {moneyToMinor as money,minorToMoney as fmt} from './foundation.mjs'
const check=(ok,code)=>{if(!ok)throw Error(code)}
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const date=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T00:00:00Z'))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v
const days=(a,b)=>(Date.parse(b+'T00:00:00Z')-Date.parse(a+'T00:00:00Z'))/86400000
const addDays=(d,n)=>new Date(Date.parse(d+'T00:00:00Z')+n*86400000).toISOString().slice(0,10)
const maxDate=(a,b)=>a>b?a:b
export const exposureReadLimit=12000
export const exposureKinds=Object.freeze({customer:'Cartera de clientes',legacy_receivable:'Cartera histórica',transport_refund:'Reintegros de transporte',producer:'Productores',transport:'Transporte',legacy_payable:'Obligaciones históricas',fiscal:'Obligaciones fiscales',customer_refund:'Devoluciones a clientes'})
const incoming=new Set(['customer','legacy_receivable','transport_refund'])
export const exposureBuckets=Object.freeze({current:'Al día',undated:'Sin vencimiento','1_30':'1–30 días','31_60':'31–60 días','61_90':'61–90 días','90_plus':'Más de 90 días'})
const kinds=Object.keys(exposureKinds),buckets=Object.keys(exposureBuckets)
const bucket=(d,today)=>d===null?'undated':d>=today?'current':days(d,today)<=30?'1_30':days(d,today)<=60?'31_60':days(d,today)<=90?'61_90':'90_plus'
const exact=v=>{check(typeof v==='string','EXPOSURE_DECIMAL_REQUIRED');return money(v)}
const ratio=(n,d)=>d>0n?fmt((n*10000n+d/2n)/d):null
export function parseExposureScope(q){
 const one=(k,def)=>{const a=q.getAll(k);check(a.length<=1,'INVALID_EXPOSURE_SCOPE');return a[0]??def}
 const kind=one('kind','customer'),horizon=Number(one('horizon','30'))
 check((kind==='all'||kinds.includes(kind))&&[7,30,60,90].includes(horizon),'INVALID_EXPOSURE_SCOPE')
 return {kind,horizon}
}
function normalized(row,org,today){
 check(row?.organization_id===org&&kinds.includes(row.source_kind)&&uuid.test(row.source_id)&&uuid.test(row.party_id)&&typeof row.currency_code==='string'&&/^[A-Z]{3}$/.test(row.currency_code)&&row.direction===(incoming.has(row.source_kind)?'in':'out'),'INVALID_EXPOSURE_POSITION')
 check(date(row.business_date)&&(row.due_date===null||date(row.due_date))&&['none','draft','approved'].includes(row.plan_status)&&row.aging_bucket===bucket(row.due_date,today),'EXPOSURE_DATE_OR_PLAN_MISMATCH')
 check(row.plan_status==='none'?row.plan_id===null:uuid.test(row.plan_id),'EXPOSURE_PLAN_ID_MISMATCH')
 const balance=exact(row.amount_due),scheduled=exact(row.scheduled_amount),unscheduled=exact(row.unscheduled_amount)
 check(balance>0n&&scheduled>=0n&&unscheduled>=0n&&scheduled+unscheduled===balance,'EXPOSURE_BALANCE_MISMATCH')
 check(row.plan_status==='approved'?date(row.planned_date)&&scheduled>0n:row.planned_date===null&&scheduled===0n,'EXPOSURE_SCHEDULE_MISMATCH')
 check(row.reference===null||typeof row.reference==='string'&&row.reference.length<=1000,'EXPOSURE_REFERENCE_MISMATCH')
 return {key:row.source_kind+':'+row.source_id,source_kind:row.source_kind,source_id:row.source_id,party_id:row.party_id,direction:row.direction,currency_code:row.currency_code,business_date:row.business_date,due_date:row.due_date,reference:row.reference,aging_bucket:row.aging_bucket,plan_status:row.plan_status,plan_id:row.plan_id,planned_date:row.planned_date,balance,scheduled,unscheduled}
}
const blank=()=>({positions:0,parties:new Set(),balance:0n,overdue:0n,undated:0n,scheduled:0n,unscheduled:0n,within_horizon:0n,later:0n,undated_unscheduled:0n,draft_positions:0,overdue_scheduled:0n,overdue_unscheduled:0n})
function add(a,r,today,end){
 a.positions++;a.parties.add(r.party_id);a.balance+=r.balance;a.scheduled+=r.scheduled;a.unscheduled+=r.unscheduled
 if(r.due_date===null)a.undated+=r.balance
 if(r.due_date!==null&&r.due_date<today){a.overdue+=r.balance;a.overdue_scheduled+=r.scheduled;a.overdue_unscheduled+=r.unscheduled}
 if(r.plan_status==='draft')a.draft_positions++
 for(const [amount,day] of [[r.scheduled,r.planned_date],[r.unscheduled,r.due_date]]){
  if(amount===0n)continue
  if(day===null)a.undated_unscheduled+=amount
  else if(maxDate(day,today)<end)a.within_horizon+=amount
  else a.later+=amount
 }
}
function encode(a){
 check(a.balance===a.scheduled+a.unscheduled&&a.balance===a.within_horizon+a.later+a.undated_unscheduled,'EXPOSURE_AGGREGATE_MISMATCH')
 return {positions:a.positions,parties:a.parties.size,balance:fmt(a.balance),overdue:fmt(a.overdue),undated:fmt(a.undated),scheduled:fmt(a.scheduled),unscheduled:fmt(a.unscheduled),within_horizon:fmt(a.within_horizon),later:fmt(a.later),undated_unscheduled:fmt(a.undated_unscheduled),draft_positions:a.draft_positions,overdue_scheduled:fmt(a.overdue_scheduled),overdue_unscheduled:fmt(a.overdue_unscheduled),overdue_percent:ratio(a.overdue,a.balance)}
}
export function buildPositionExposure(org,scope,currency,today,rows,totalCount){
 const p=parseExposureScope(new URLSearchParams({kind:scope.kind,horizon:String(scope.horizon)}))
 check(uuid.test(org)&&/^[A-Z]{3}$/.test(currency)&&date(today)&&Array.isArray(rows)&&rows.length<=exposureReadLimit&&Number.isSafeInteger(totalCount)&&totalCount>=rows.length,'INVALID_EXPOSURE_SOURCE')
 const end=addDays(today,p.horizon)
 const report={schema_version:1,source:'current_financial_position_exposure',organization_id:org,currency_code:currency,as_of:today,scope:p,end_exclusive:end,total_rows:totalCount,loaded_rows:rows.length,policies:{basis:'current_finance_position_schedule; approved_open_customer_and_other_positions; not_historical_snapshot',currency:'other_currencies_excluded_no_conversion',timing:'approved_scheduled_amount_on_planned_date; remaining_on_due_date; overdue_dates_clamped_to_today; undated_remainder_separate',concentration:'gross_incoming_or_outgoing_exposure_by_party; no_netting_receivables_and_payables',coverage:'no_partial_aggregates_when_read_cap_exceeded; paginated_reads_not_transactional_snapshot',official_ledger_writes:0}}
 if(totalCount!==rows.length)return {...report,status:'window_too_large',other_currencies:[],summary:null,parties:[],aging:[],kinds:[],positions:[],daily:[],concentration:null}
 const normalizedRows=rows.map(r=>normalized(r,org,today)),seen=new Set()
 for(const r of normalizedRows){check(!seen.has(r.key)&&(p.kind==='all'||r.source_kind===p.kind),'DUPLICATE_OR_OUT_OF_SCOPE_POSITION');seen.add(r.key)}
 const currencies=new Map(),active=normalizedRows.filter(r=>r.currency_code===currency)
 for(const r of normalizedRows)if(r.currency_code!==currency)currencies.set(r.currency_code,(currencies.get(r.currency_code)??0)+1)
 const totals={in:blank(),out:blank()},parties=new Map(),aging=new Map(),byKind=new Map(),daily=new Map(Array.from({length:p.horizon},(_,i)=>[addDays(today,i),{in:0n,out:0n}]))
 for(const r of active){
  add(totals[r.direction],r,today,end)
  const k=r.party_id+':'+r.direction
  if(!parties.has(k))parties.set(k,{party_id:r.party_id,direction:r.direction,value:blank()})
  add(parties.get(k).value,r,today,end)
  const b=r.direction+':'+r.aging_bucket
  if(!aging.has(b))aging.set(b,blank());add(aging.get(b),r,today,end)
  if(!byKind.has(r.source_kind))byKind.set(r.source_kind,blank());add(byKind.get(r.source_kind),r,today,end)
  for(const [amount,day] of [[r.scheduled,r.planned_date],[r.unscheduled,r.due_date]])if(amount>0n&&day!==null&&daily.has(maxDate(day,today)))daily.get(maxDate(day,today))[r.direction]+=amount
 }
 const partyRows=[...parties.values()].sort((a,b)=>a.direction.localeCompare(b.direction)||(a.value.balance===b.value.balance?a.party_id.localeCompare(b.party_id):a.value.balance>b.value.balance?-1:1))
 const concentration=Object.fromEntries(['in','out'].map(direction=>{
  const values=partyRows.filter(r=>r.direction===direction).map(r=>r.value.balance),total=totals[direction].balance
  const sum=values.reduce((n,v)=>n+v,0n),square=values.reduce((n,v)=>n+v*v,0n)
  check(sum===total,'EXPOSURE_PARTY_RECONCILIATION_FAILED')
  return [direction,{top_1_percent:ratio(values[0]??0n,total),top_3_percent:ratio(values.slice(0,3).reduce((n,v)=>n+v,0n),total),hhi:total>0n?fmt((square*1000000n+total*total/2n)/(total*total)):null}]
 }))
 for(const direction of ['in','out'])check([...daily.values()].reduce((n,r)=>n+r[direction],0n)===totals[direction].within_horizon,'EXPOSURE_DAILY_MISMATCH')
 return {...report,status:'calculated',other_currencies:[...currencies].map(([currency_code,positions])=>({currency_code,positions})),summary:{in:encode(totals.in),out:encode(totals.out)},concentration,parties:partyRows.map(r=>({party_id:r.party_id,direction:r.direction,...encode(r.value),share_percent:ratio(r.value.balance,totals[r.direction].balance)})),aging:['in','out'].flatMap(direction=>buckets.map(aging_bucket=>({direction,aging_bucket,...encode(aging.get(direction+':'+aging_bucket)??blank())}))),kinds:kinds.filter(k=>p.kind==='all'||k===p.kind).map(source_kind=>({source_kind,direction:incoming.has(source_kind)?'in':'out',...encode(byKind.get(source_kind)??blank())})),daily:[...daily].map(([day,v])=>({date:day,inflow:fmt(v.in),outflow:fmt(v.out),net:fmt(v.in-v.out)})),positions:active.map(({balance,scheduled,unscheduled,...r})=>({...r,balance:fmt(balance),scheduled:fmt(scheduled),unscheduled:fmt(unscheduled)})).sort((a,b)=>(a.due_date??'9999-12-31').localeCompare(b.due_date??'9999-12-31')||a.key.localeCompare(b.key))}
}
export async function loadPositionExposure(client,org,scope,currency,today){
 const p=parseExposureScope(new URLSearchParams({kind:scope.kind,horizon:String(scope.horizon)}))
 check(uuid.test(org),'INVALID_EXPOSURE_ORG')
 const fields='organization_id,source_kind,source_id,party_id,direction,currency_code,business_date,due_date,reference,plan_id,plan_status,planned_date,aging_bucket,amount_due::text,scheduled_amount::text,unscheduled_amount::text'
 const scoped=(fields,options)=>{let q=client.from('finance_position_schedule').select(fields,options).eq('organization_id',org);if(p.kind!=='all')q=q.eq('source_kind',p.kind);return q}
 const first=await scoped('source_id',{count:'exact',head:true})
 check(!first.error&&Number.isSafeInteger(first.count)&&first.count>=0,'EXPOSURE_SOURCE_UNAVAILABLE')
 const total=first.count
 if(total>exposureReadLimit)return buildPositionExposure(org,p,currency,today,[],total)
 const rows=[]
 for(let offset=0;offset<total;offset+=1000){
  const q=await scoped(fields,{count:'exact'}).order('source_kind').order('source_id').range(offset,Math.min(total-1,offset+999))
  check(!q.error&&Array.isArray(q.data)&&q.count===total&&q.data.length===Math.min(1000,total-offset),'EXPOSURE_SOURCE_CHANGED')
  rows.push(...q.data)
 }
 const end=await scoped('source_id',{count:'exact',head:true})
 check(!end.error&&end.count===total,'EXPOSURE_SOURCE_CHANGED')
 return buildPositionExposure(org,p,currency,today,rows,total)
}
