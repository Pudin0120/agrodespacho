import {moneyToMinor} from './foundation.mjs'
import {FinancialReadError} from './closed-ledger.mjs'
import {loadHistoricalSeries,monthWindow} from './historical-series.mjs'
const check=(ok,code)=>{if(!ok)throw new FinancialReadError(code)}
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const id=v=>typeof v==='string'&&uuid.test(v)
const abs=n=>n<0n?-n:n
export const sectorMetrics=Object.freeze({
 direct_margin:{label:'Margen directo',definition:'Ingresos operacionales menos costos directos, dividido por ingresos operacionales × 100.'},
 operating_margin:{label:'Margen operativo',definition:'Resultado operativo dividido por ingresos operacionales × 100.'},
 net_margin:{label:'Margen neto',definition:'Resultado neto dividido por ingresos operacionales × 100.'},
 liabilities_to_assets:{label:'Pasivos / activos',definition:'Pasivos totales al cierre divididos por activos totales al cierre × 100.'}
})
export const sectorSizes=Object.freeze({micro:'Microempresa',small:'Pequeña empresa',medium:'Mediana empresa',large:'Gran empresa',all:'Todos los tamaños'})
const amount=/^-?\d{1,8}(?:\.\d{1,4})?$/
function scaled(v){
 check(typeof v==='string'&&amount.test(v),'INVALID_SECTOR_RATIO')
 const [whole,fraction='']=v.replace(/^-/,'').split('.')
 return (v.startsWith('-')?-1n:1n)*(BigInt(whole)*10000n+BigInt(fraction.padEnd(4,'0')))
}
function display(v){
 const n=abs(v);return (v<0n?'-':'')+String(n/10000n)+'.'+String(n%10000n).padStart(4,'0')
}
function pct(n,d){return d<=0n?null:{numerator:n*1000000n,denominator:d}}
function rounded(n,d){return (n<0n?-1n:1n)*((abs(n)+d/2n)/d)}
function date(v){
 if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v))return false
 const d=new Date(v+'T00:00:00Z');return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===v
}
const nonempty=(v,min,max)=>typeof v==='string'&&v.trim().length>=min&&v.trim().length<=max
export function validateSectorMetrics(rows){
 check(Array.isArray(rows)&&rows.length>=1&&rows.length<=4,'INVALID_SECTOR_METRICS')
 const seen=new Set()
 return rows.map(r=>{
  check(r&&typeof r==='object'&&!Array.isArray(r)&&Object.keys(r).length===5&&['key','median','p25','p75','sample_count'].every(k=>Object.hasOwn(r,k))&&Object.hasOwn(sectorMetrics,r.key)&&!seen.has(r.key),'INVALID_SECTOR_METRIC')
  seen.add(r.key)
  check(Number.isSafeInteger(r.sample_count)&&r.sample_count>=5&&r.sample_count<=999999999,'INVALID_SECTOR_SAMPLE')
  const median=scaled(r.median)
  check(r.key!=='liabilities_to_assets'||median>=0n,'INVALID_SECTOR_RATIO')
  check((r.p25===null)===(r.p75===null),'INVALID_SECTOR_QUARTILES')
  const low=r.p25===null?null:scaled(r.p25),high=r.p75===null?null:scaled(r.p75)
  if(low!==null)check(low<=median&&median<=high&&(r.key!=='liabilities_to_assets'||low>=0n),'INVALID_SECTOR_QUARTILES')
  return {key:r.key,median:display(median),p25:low===null?null:display(low),p75:high===null?null:display(high),sample_count:r.sample_count}
 })
}
export function validateSectorReference(r,org){
 check(r&&id(org)&&r.organization_id===org&&id(r.id)&&id(r.proposed_by)&&Number.isSafeInteger(r.reference_year)&&r.reference_year>=2000&&r.reference_year<=2100&&r.country_code==='CO'&&typeof r.ciiu_code==='string'&&/^\d{4}$/.test(r.ciiu_code)&&Object.hasOwn(sectorSizes,r.company_size),'INVALID_SECTOR_REFERENCE')
 for(const [key,min,max] of [['geography',2,160],['cohort_definition',10,1000],['publisher',2,180],['publication_title',3,240],['source_locator',2,200],['methodology',10,2000]])check(nonempty(r[key],min,max),'INVALID_SECTOR_SOURCE')
 check(nonempty(r.source_url,8,1000)&&! /\s/.test(r.source_url),'INVALID_SECTOR_SOURCE')
 let url;try{url=new URL(r.source_url)}catch{throw new FinancialReadError('INVALID_SECTOR_SOURCE')}
 check(url.protocol==='https:'&&!url.username&&!url.password&&!!url.hostname,'INVALID_SECTOR_SOURCE')
 check(date(r.publication_date)&&r.publication_date>=String(r.reference_year+1)+'-01-01'&&typeof r.proposed_at==='string'&&Number.isFinite(Date.parse(r.proposed_at)),'INVALID_SECTOR_SOURCE')
 check(['pending','approved','rejected','withdrawn'].includes(r.status),'INVALID_SECTOR_STATUS')
 if(r.status==='pending')check(r.decided_by===null&&r.decided_at===null&&r.decision_note===null,'INVALID_SECTOR_DECISION')
 else check(id(r.decided_by)&&typeof r.decided_at==='string'&&Number.isFinite(Date.parse(r.decided_at))&&nonempty(r.decision_note,5,1000)&&(r.status==='withdrawn'?r.decided_by===r.proposed_by:r.decided_by!==r.proposed_by),'INVALID_SECTOR_DECISION')
 return {...r,metrics:validateSectorMetrics(r.metrics)}
}
export async function readSectorReference(client,org,reference){
 check(id(org)&&id(reference),'INVALID_SCOPE')
 const q=await client.from('fi_sector_reference_status').select('*').eq('organization_id',org).eq('id',reference).maybeSingle()
 if(q.error?.code==='42501')throw new FinancialReadError('FORBIDDEN')
 check(q&&!q.error,'SECTOR_REFERENCE_UNAVAILABLE')
 return q.data===null?null:validateSectorReference(q.data,org)
}
export function compareSectorReference(series,rawReference){
 const reference=validateSectorReference(rawReference,series?.organization_id)
 check(reference.status==='approved','SECTOR_REFERENCE_NOT_APPROVED')
 const end=String(reference.reference_year)+'-12-01',window=monthWindow(end,12)
 check(series.schema_version===1&&series.start_month===window[0]&&series.end_month===end&&series.month_count===12&&Array.isArray(series.months)&&series.months.length===12&&series.months.every((r,i)=>r.month_start===window[i]),'SECTOR_SCOPE_MISMATCH')
 const source_months=series.months.map(m=>({month_start:m.month_start,status:m.status,period_id:m.period_id,classification_version_id:m.classification_version_id,revision:m.revision,currency_code:m.currency_code}))
 const blockers=[]
 if(series.months.some(m=>m.status!=='approved'||!m.metrics))blockers.push('incomplete_year')
 if(series.currency_code!=='COP'||series.months.some(m=>m.status==='approved'&&m.currency_code!=='COP'))blockers.push('currency_not_cop')
 if(!series.comparability||!Array.isArray(series.comparability.blockers)||!Array.isArray(series.comparability.changes)||series.comparability.changes.length||series.comparability.blockers.some(b=>b!=='incomplete_months'))blockers.push('classification_or_continuity_changed')
 if(series.months.some(m=>m.status==='approved'&&(!id(m.period_id)||!id(m.classification_version_id)||!Number.isSafeInteger(m.revision)||m.revision<1)))blockers.push('unverified_source_revision')
 let rows=null
 if(!blockers.length){
  const sum=k=>series.months.reduce((n,m)=>n+moneyToMinor(m.metrics[k]),0n)
  const revenue=sum('operating_revenue'),cost=sum('direct_costs'),operating=sum('operating_profit'),net=sum('net_profit')
  const close=series.months.at(-1).metrics,assets=moneyToMinor(close.total_assets),liabilities=moneyToMinor(close.total_liabilities)
  const ratios={direct_margin:pct(revenue-cost,revenue),operating_margin:pct(operating,revenue),net_margin:pct(net,revenue),liabilities_to_assets:liabilities<0n?null:pct(liabilities,assets)}
  rows=reference.metrics.map(m=>{
   const company=ratios[m.key],median=scaled(m.median),low=m.p25===null?null:scaled(m.p25),high=m.p75===null?null:scaled(m.p75)
   return {...m,label:sectorMetrics[m.key].label,company:company===null?null:display(rounded(company.numerator,company.denominator)),delta_median_pp:company===null?null:display(rounded(company.numerator-median*company.denominator,company.denominator)),position:company===null?'unavailable':low===null?'median_only':company.numerator<low*company.denominator?'below_p25':company.numerator>high*company.denominator?'above_p75':'within_quartiles',reason:company===null?'invalid_or_nonpositive_denominator':null}
  })
 }
 return {schema_version:1,source:'reviewed_external_sector_comparison',organization_id:series.organization_id,reference,status:blockers.length?'blocked':'comparable',blockers,source_months,rows,policies:{cohort:'user_selected_reviewed_reference_not_automatic_company_size_or_activity_certification',scope:'calendar_year_same_period_COP_only',ratio:'ratio_of_annual_sums_or_year_end_positions; percentages_to_four_decimal_places',position:'exact_rational_comparison_to_quartile_bounds_before_display_rounding_not_percentile_rank_or_quality_score',reference:'manually_transcribed_aggregate_statistics_independently_reviewed_not_live_feed',official_ledger_writes:0}}
}
export async function loadSectorComparison(client,org,referenceId,version=null){
 check(version===null||id(version),'INVALID_SCOPE')
 const reference=await readSectorReference(client,org,referenceId)
 if(!reference)return null
 check(reference.status==='approved','SECTOR_REFERENCE_NOT_APPROVED')
 const series=await loadHistoricalSeries(client,org,String(reference.reference_year)+'-12-01',12,version)
 return compareSectorReference(series,reference)
}
