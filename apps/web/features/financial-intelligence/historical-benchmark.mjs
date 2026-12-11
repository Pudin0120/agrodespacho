import {moneyToMinor,minorToMoney} from './foundation.mjs'
import {FinancialReadError} from './closed-ledger.mjs'
import {loadHistoricalSeries,monthWindow} from './historical-series.mjs'
const check=(ok,code)=>{if(!ok)throw new FinancialReadError(code)}
const money=moneyToMinor,fmt=minorToMoney,abs=n=>n<0n?-n:n
export const benchmarkMetrics=Object.freeze({
 operating_revenue:{label:'Ingresos operacionales',unit:'money',aggregation:'flow'},
 direct_costs:{label:'Costos directos',unit:'money',aggregation:'flow'},
 direct_contribution:{label:'Contribución directa',unit:'money',aggregation:'flow'},
 operating_profit:{label:'Resultado operativo',unit:'money',aggregation:'flow'},
 net_profit:{label:'Resultado neto',unit:'money',aggregation:'flow'},
 total_assets:{label:'Activos al cierre',unit:'money',aggregation:'stock'},
 total_liabilities:{label:'Pasivos al cierre',unit:'money',aggregation:'stock'},
 total_equity:{label:'Patrimonio al cierre',unit:'money',aggregation:'stock'},
 working_capital:{label:'Capital de trabajo al cierre',unit:'money',aggregation:'stock'},
 cash:{label:'Efectivo al cierre',unit:'money',aggregation:'stock'},
 direct_margin:{label:'Margen directo',unit:'percent',aggregation:'ratio'},
 operating_margin:{label:'Margen operativo',unit:'percent',aggregation:'ratio'},
 net_margin:{label:'Margen neto',unit:'percent',aggregation:'ratio'},
 liabilities_to_assets:{label:'Pasivos / activos al cierre',unit:'percent',aggregation:'ratio'}
})
const flow=['operating_revenue','direct_costs','operating_profit','net_profit']
const stock=['total_assets','total_liabilities','total_equity','working_capital','cash']
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
function scaled(n,d){check(d>0n,'INVALID_BENCHMARK_DENOMINATOR');return fmt((n<0n?-1n:1n)*((abs(n)*10000n+d/2n)/d))}
const ratio=(n,d)=>d>0n?scaled(n,d):null
export function validateBenchmarkWindow(end,months,comparison){
 check([1,3,6,12].includes(months)&&['previous','prior_year'].includes(comparison),'INVALID_BENCHMARK_WINDOW')
 return monthWindow(end,comparison==='previous'?2*months:12+months)
}
function aggregate(rows){
 const amounts=Object.fromEntries(flow.map(k=>[k,rows.reduce((sum,r)=>sum+money(r.metrics[k]),0n)]))
 for(const k of stock)amounts[k]=money(rows.at(-1).metrics[k])
 amounts.direct_contribution=amounts.operating_revenue-amounts.direct_costs
 const values=Object.fromEntries(Object.entries(amounts).map(([k,v])=>[k,fmt(v)]))
 values.direct_margin=ratio(amounts.direct_contribution,amounts.operating_revenue)
 values.operating_margin=ratio(amounts.operating_profit,amounts.operating_revenue)
 values.net_margin=ratio(amounts.net_profit,amounts.operating_revenue)
 values.liabilities_to_assets=amounts.total_liabilities<0n?null:ratio(amounts.total_liabilities,amounts.total_assets)
 return values
}
export function buildHistoricalBenchmark(series,months,comparison){
 check(series?.schema_version===1&&uuid.test(series.organization_id),'INVALID_BENCHMARK_SOURCE')
 const window=validateBenchmarkWindow(series.end_month,months,comparison)
 check(series.start_month===window[0]&&series.month_count===window.length&&Array.isArray(series.months)&&series.months.length===window.length,'BENCHMARK_SCOPE_MISMATCH')
 check(series.months.every((r,i)=>r.month_start===window[i]),'BENCHMARK_SCOPE_MISMATCH')
 const previous=series.months.slice(0,months),current=series.months.slice(-months)
 const coverage=rows=>({start_month:rows[0].month_start,end_month:rows.at(-1).month_start,expected_months:months,approved_months:rows.filter(r=>r.status==='approved'&&r.metrics).length,months:rows.map(r=>({month_start:r.month_start,status:r.status,period_id:r.period_id,classification_version_id:r.classification_version_id,currency_code:r.currency_code,revision:r.revision}))})
 const base=coverage(previous),target=coverage(current)
 const blockers=[]
 if(series.months.some(r=>r.status!=='approved'||!r.metrics))blockers.push('incomplete_continuity_window')
 const currencies=new Set(series.months.filter(r=>r.status==='approved').map(r=>r.currency_code))
 if(currencies.size!==1||!series.currency_code||!/^[A-Z]{3}$/.test(series.currency_code)||!currencies.has(series.currency_code))blockers.push('currency_not_comparable')
 if(!series.comparability||!Array.isArray(series.comparability.changes)||!Array.isArray(series.comparability.blockers)||series.comparability.changes.length||series.comparability.blockers.some(b=>b!=='incomplete_months'))blockers.push('classification_or_continuity_changed')
 if(series.months.some(r=>r.status==='approved'&&(!uuid.test(r.period_id??'')||!uuid.test(r.classification_version_id??'')||!Number.isSafeInteger(r.revision)||r.revision<1)))blockers.push('unverified_source_revision')
 let metrics=null
 if(!blockers.length){
  const b=aggregate(previous),t=aggregate(current)
  metrics=Object.entries(benchmarkMetrics).map(([key,definition])=>{
   const reference=b[key],actual=t[key]
   if(reference===null||actual===null)return {key,...definition,reference,actual,delta:null,relative_change_percent:null,reason:'nonpositive_or_invalid_denominator'}
   const v=money(actual),p=money(reference),difference=v-p
   return {key,...definition,reference,actual,delta:fmt(difference),relative_change_percent:definition.unit==='money'&&p>0n?scaled(difference,p):null,reason:definition.unit==='money'&&p<=0n?'relative_change_requires_positive_reference':null}
  })
 }
 return {schema_version:1,source:'internal_approved_history_benchmark',organization_id:series.organization_id,currency_code:series.currency_code,comparison,months,reference:base,current:target,continuity:{start_month:window[0],end_month:window.at(-1),expected_months:window.length,approved_months:series.months.filter(r=>r.status==='approved'&&r.metrics).length},status:blockers.length?'blocked':'comparable',blockers,metrics,policies:{scope:'same_enterprise_only_not_external_peer_benchmark',flow:'sum_equal_length_periods',stock:'last_month_of_each_period',ratio:'ratio_of_aggregates_not_average_of_monthly_ratios',continuity:'every_month_between_reference_and_current_must_be_approved_and_comparable',percentage_delta:'percentage_points_for_ratios',relative_change:'only_positive_reference_money_metrics',official_ledger_writes:0}}
}
// Each change in direct contribution is decomposed exactly into revenue and
// cost movements. No inferred price/volume or causal attribution is made.
export function buildBenchmarkBridge(result){
 check(result?.source==='internal_approved_history_benchmark','INVALID_BENCHMARK_SOURCE')
 if(result.status!=='comparable'||!result.metrics)return null
 const by=new Map(result.metrics.map(r=>[r.key,r]))
 const value=(k,field)=>{const r=by.get(k);check(r&&r[field]!==null,'BENCHMARK_BRIDGE_SOURCE_MISSING');return money(r[field])}
 const entries=['reference','actual'].map(field=>{
  const revenue=value('operating_revenue',field),cost=value('direct_costs',field),direct=value('direct_contribution',field),op=value('operating_profit',field),net=value('net_profit',field)
  check(revenue-cost===direct,'BENCHMARK_BRIDGE_RECONCILIATION_FAILED')
  return {revenue,cost,direct,op,net,opex:direct-op,below:net-op}
 })
 const [b,a]=entries
 const components=[
  {key:'revenue',label:'Variación de ingresos operativos',amount:a.revenue-b.revenue},
  {key:'direct_costs',label:'Efecto de costos directos',amount:-(a.cost-b.cost)},
  {key:'operating_expenses',label:'Efecto de gastos operativos netos de contribución',amount:-(a.opex-b.opex)},
  {key:'below_operating',label:'Variación de partidas por debajo del resultado operativo',amount:a.below-b.below}
 ]
 let running=b.net
 const rows=components.map(r=>{const before=running;running+=r.amount;return {key:r.key,label:r.label,amount:fmt(r.amount),before:fmt(before),after:fmt(running)}})
 check(running===a.net&&rows.reduce((n,r)=>n+money(r.amount),0n)===a.net-b.net,'BENCHMARK_BRIDGE_RECONCILIATION_FAILED')
 return {reference_net_profit:fmt(b.net),actual_net_profit:fmt(a.net),net_change:fmt(a.net-b.net),rows,reconciled:true,policy:'arithmetic_bridge_not_causal_attribution'}
}
export async function loadHistoricalBenchmark(client,org,end,months,comparison,version=null){
 check(uuid.test(org)&&(version===null||uuid.test(version)),'INVALID_SCOPE')
 const window=validateBenchmarkWindow(end,months,comparison)
 const result=buildHistoricalBenchmark(await loadHistoricalSeries(client,org,end,window.length,version),months,comparison)
 return {...result,profit_bridge:buildBenchmarkBridge(result)}
}
