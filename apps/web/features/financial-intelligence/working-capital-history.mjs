import {createHash} from 'node:crypto'
import {FinancialReadError} from './closed-ledger.mjs'
import {loadHistoricalSeries,monthWindow} from './historical-series.mjs'
import {moneyToMinor,minorToMoney} from './foundation.mjs'
const check=(ok,code)=>{if(!ok)throw new FinancialReadError(code)}
const money=moneyToMinor,fmt=minorToMoney
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export const capitalHistoryBuckets=Object.freeze({trade_receivables:'Cartera comercial',inventory:'Inventario',producer_advances:'Anticipos a productores',trade_payables:'Obligaciones comerciales',producer_payables:'Obligaciones con productores',transport_payables:'Obligaciones de transporte'})
const keys=Object.keys(capitalHistoryBuckets)
export function parseCapitalHistoryScope(q){
 const one=k=>{const v=q.getAll(k);check(v.length<=1,'INVALID_CAPITAL_HISTORY_SCOPE');return v[0]??null}
 const org=one('org'),end=one('end'),version=one('version'),count=one('months')??'12'
 check(typeof org==='string'&&uuid.test(org)&&typeof end==='string'&&(version===null||uuid.test(version))&&['3','6','12','24'].includes(count),'INVALID_CAPITAL_HISTORY_SCOPE')
 monthWindow(end,Number(count)+1)
 return {org,end,version,count:Number(count)}
}
export function buildCapitalHistory(series,count){
 check(series?.schema_version===1&&[3,6,12,24].includes(count)&&series.month_count===count+1&&Array.isArray(series.months)&&series.months.length===count+1&&uuid.test(series.organization_id),'INVALID_CAPITAL_HISTORY_SOURCE')
 const window=monthWindow(series.end_month,count+1)
 check(series.months.every((m,i)=>m.month_start===window[i]),'CAPITAL_HISTORY_SCOPE_MISMATCH')
 const rows=series.months.slice(1).map((m,i)=>{
  const previous=series.months[i],detail=m.capital_cycle
  if(m.status==='approved'){
   check(detail&&m.metrics&&detail.metrics&&detail.closing&&keys.every(k=>typeof detail.closing[k]==='string'),'CAPITAL_HISTORY_DETAIL_MISSING')
   if(detail.continuity==='verified'){
    check(previous.status==='approved'&&detail.opening_version_id===previous.classification_version_id&&detail.opening_period_id===previous.period_id&&m.currency_code===previous.currency_code&&m.change_from_previous!==null&&detail.delta&&detail.opening,'CAPITAL_HISTORY_CONTINUITY_MISMATCH')
    for(const k of keys)check(money(detail.closing[k])-money(detail.opening[k])===money(detail.delta[k]),'CAPITAL_HISTORY_MOVEMENT_MISMATCH')
   }else check(detail.opening===null&&detail.delta===null&&detail.operating_capital_change===null,'CAPITAL_HISTORY_CONTINUITY_MISMATCH')
  }else check(!detail,'CAPITAL_HISTORY_DETAIL_UNEXPECTED')
  return {month_start:m.month_start,status:m.status,period_id:m.period_id,classification_version_id:m.classification_version_id,revision:m.revision,currency_code:m.currency_code,detail:detail??null,operating_revenue:m.metrics?.operating_revenue??null,direct_costs:m.metrics?.direct_costs??null,previous_source:{month_start:previous.month_start,status:previous.status,period_id:previous.period_id,classification_version_id:previous.classification_version_id,currency_code:previous.currency_code}}
 })
 const covered=rows.filter(r=>r.detail!==null),cycles=rows.filter(r=>r.detail?.metrics.cash_conversion_cycle_proxy.value!==null&&r.detail?.metrics.cash_conversion_cycle_proxy.value!==undefined)
 const currencies=new Set(covered.map(r=>r.currency_code)),last=rows.at(-1),prior=series.months[0]
 const uninterrupted=covered.length===rows.length&&currencies.size===1&&rows.every(r=>r.detail?.continuity==='verified')
 let bridge=null
 if(uninterrupted){
  const first=rows[0].detail,lastDetail=last.detail,components=Object.fromEntries(keys.map((k,i)=>{
   const opening=money(first.opening[k]),closing=money(lastDetail.closing[k]),movement=closing-opening
   check(rows.reduce((n,r)=>n+money(r.detail.delta[k]),0n)===movement,'CAPITAL_HISTORY_BRIDGE_MISMATCH')
   return [k,{opening:fmt(opening),closing:fmt(closing),movement:fmt(movement),capital_effect:fmt((i<3?1n:-1n)*movement)}]
  }))
  const opening=keys.reduce((n,k,i)=>n+(i<3?1n:-1n)*money(first.opening[k]),0n),closing=money(lastDetail.metrics.operating_working_capital.value),movement=closing-opening
  check(Object.values(components).reduce((n,r)=>n+money(r.capital_effect),0n)===movement&&rows.reduce((n,r)=>n+money(r.detail.operating_capital_change),0n)===movement,'CAPITAL_HISTORY_BRIDGE_MISMATCH')
  bridge={opening:fmt(opening),closing:fmt(closing),movement:fmt(movement),components}
 }
 const report={schema_version:1,source:'approved_historical_working_capital_cycle',organization_id:series.organization_id,start_month:rows[0].month_start,end_month:series.end_month,month_count:count,currency_code:currencies.size===1?[...currencies][0]:null,approved_months:covered.length,verified_opening_months:rows.filter(r=>r.detail?.continuity==='verified').length,calculated_cycle_months:cycles.length,opening_source:{month_start:prior.month_start,status:prior.status,period_id:prior.period_id,classification_version_id:prior.classification_version_id,currency_code:prior.currency_code},rows,bridge,policies:{stocks:'closing_balances_not_summed; net_operating_capital_is_assets_minus_commercial_producer_transport_liabilities',cycle:'monthly_average_balances_and_calendar_days; revenue_and_direct_costs_as_proxies_not_credit_sales_or_purchases',continuity:'adjacent_approved_frozen_accounts_and_currency_required_for_opening; no_interpolation',bridge:'only_full_uninterrupted_requested_window; balance_changes_not_real_cash_flows',missing:'unknown_not_zero; ratios_not_averaged_across_months',official_ledger_writes:0}}
 return {...report,fingerprint:createHash('sha256').update(JSON.stringify(report),'utf8').digest('hex')}
}
export async function loadCapitalHistory(client,scope){
 check([3,6,12,24].includes(scope.count),'INVALID_CAPITAL_HISTORY_SCOPE')
 const series=await loadHistoricalSeries(client,scope.org,scope.end,scope.count+1,scope.version,{includeCapitalCycle:true})
 return buildCapitalHistory(series,scope.count)
}
