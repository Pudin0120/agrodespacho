import {moneyToMinor,minorToMoney} from './foundation.mjs'
import {ProjectionError} from './projection-ledger.mjs'
import {compareScenarioRevisions,parseRevisionRefs} from './scenario-comparison.mjs'
import {analyzeCashBridge,cashBridgeLabels} from './cash-bridge.mjs'
import {analyzeProjectionLiquidity} from './liquidity-analysis.mjs'
import {replayScenarioRevision} from './scenario-replay.mjs'
const check=(ok,code,detail=null)=>{if(!ok)throw new ProjectionError(code,detail)}
const money=moneyToMinor,fmt=minorToMoney
const flowKeys=['operating','investing','financing']
const bridgeKeys=Object.keys(cashBridgeLabels)
const difference=(a,b)=>fmt(money(b)-money(a))
const pair=(a,b)=>({reference:a,alternative:b,delta:difference(a,b)})
const mapPairs=(a,b,keys)=>Object.fromEntries(keys.map(k=>[k,pair(a[k],b[k])]))
const sumDelta=(rows,keys)=>keys.reduce((n,k)=>n+money(rows[k].delta),0n)
export function parseCashVarianceReserve(value){
 check(typeof value==='string'&&/^\d{1,22}(?:\.\d{1,2})?$/.test(value),'INVALID_CASH_VARIANCE_RESERVE')
 return fmt(money(value))
}
function periodBridge(a,b){
 const effects=mapPairs(a.effects,b.effects,bridgeKeys),direct=mapPairs(a.direct_cash_flow,b.direct_cash_flow,flowKeys),movement=pair(a.cash_change,b.cash_change)
 const opening=pair(a.opening_cash,b.opening_cash),closing=pair(a.closing_cash,b.closing_cash)
 check(sumDelta(effects,bridgeKeys)===money(movement.delta)&&sumDelta(direct,flowKeys)===money(movement.delta)&&money(opening.delta)+money(movement.delta)===money(closing.delta),'CASH_VARIANCE_BRIDGE_RECONCILIATION_FAILED')
 return {opening_cash:opening,closing_cash:closing,net_movement:movement,effects,direct_cash_flow:direct}
}
function transition(a,b){return a?(b?'both':'reference_only'):(b?'alternative_only':'neither')}
function counts(rows,key){
 const result={both:0,reference_only:0,alternative_only:0,neither:0}
 for(const row of rows)result[row[key]]++
 check(Object.values(result).reduce((a,b)=>a+b,0)===rows.length,'CASH_VARIANCE_COVERAGE_FAILED')
 return result
}
function extremes(rows){
 let low=rows[0],high=rows[0]
 for(const row of rows){if(money(row.closing_cash.delta)<money(low.closing_cash.delta))low=row;if(money(row.closing_cash.delta)>money(high.closing_cash.delta))high=row}
 const view=r=>({date:r.date,...r.closing_cash})
 return {lowest_relative_close:view(low),highest_relative_close:view(high)}
}
export function analyzeCashVariance(org,replays,reserveInput='0.00'){
 const reserve=parseCashVarianceReserve(reserveInput)
 check(Array.isArray(replays)&&replays.length===2,'CASH_VARIANCE_TWO_REVISIONS_REQUIRED')
 const comparison=compareScenarioRevisions(org,replays)
 const [a,b]=replays.map(r=>analyzeCashBridge(r.projection)),[al,bl]=replays.map(r=>analyzeProjectionLiquidity(r.projection,reserve))
 check(al.days.length===bl.days.length&&al.days.length>0,'CASH_VARIANCE_DATE_SCOPE_MISMATCH')
 let cumulative=0n
 const days=al.days.map((x,i)=>{
  const y=bl.days[i]
  check(x.date===y.date&&x.month_start===y.month_start,'CASH_VARIANCE_DATE_SCOPE_MISMATCH')
  const direct=mapPairs(x,y,flowKeys),movement=pair(x.net_movement,y.net_movement),opening=pair(x.opening_cash,y.opening_cash),closing=pair(x.closing_cash,y.closing_cash)
  check(sumDelta(direct,flowKeys)===money(movement.delta)&&money(opening.delta)===cumulative,'CASH_VARIANCE_DAILY_FLOW_FAILED',x.date)
  cumulative+=money(movement.delta)
  check(cumulative===money(closing.delta),'CASH_VARIANCE_DAILY_CASH_FAILED',x.date)
  return {date:x.date,month_start:x.month_start,opening_cash:opening,closing_cash:closing,net_movement:movement,direct_cash_flow:direct,minimum_cash:pair(x.minimum_cash,y.minimum_cash),reserve_gap:pair(x.reserve_gap,y.reserve_gap),funding_gap:pair(x.funding_gap,y.funding_gap),reserve_intraday_transition:transition(x.below_reserve_intraday,y.below_reserve_intraday),reserve_close_transition:transition(x.below_reserve_close,y.below_reserve_close),negative_intraday_transition:transition(x.negative_intraday,y.negative_intraday),negative_close_transition:transition(x.negative_close,y.negative_close)}
 })
 const grouped=new Map()
 for(const d of days){if(!grouped.has(d.month_start))grouped.set(d.month_start,[]);grouped.get(d.month_start).push(d)}
 const transitionKeys=['reserve_intraday_transition','reserve_close_transition','negative_intraday_transition','negative_close_transition']
 const exposure=rows=>Object.fromEntries(transitionKeys.map(k=>[k,counts(rows,k)]))
 const months=a.months.map((x,i)=>{
  const y=b.months[i],l=al.months[i],r=bl.months[i],rows=grouped.get(x.month_start)
  check(y.month_start===x.month_start&&l.month_start===x.month_start&&r.month_start===x.month_start&&rows?.length>0,'CASH_VARIANCE_MONTH_SCOPE_MISMATCH')
  const bridge=periodBridge(x,y)
  check(rows[0].opening_cash.delta===bridge.opening_cash.delta&&rows.at(-1).closing_cash.delta===bridge.closing_cash.delta&&rows.reduce((n,d)=>n+money(d.net_movement.delta),0n)===money(bridge.net_movement.delta),'CASH_VARIANCE_MONTH_RECONCILIATION_FAILED',x.month_start)
  for(const k of flowKeys)check(rows.reduce((n,d)=>n+money(d.direct_cash_flow[k].delta),0n)===money(bridge.direct_cash_flow[k].delta),'CASH_VARIANCE_MONTH_FLOW_FAILED',k)
  return {month_start:x.month_start,...bridge,minimum_cash:pair(l.minimum_cash,r.minimum_cash),maximum_funding_gap:pair(l.funding_gap,r.funding_gap),maximum_reserve_gap:pair(l.reserve_gap,r.reserve_gap),exposure:exposure(rows),relative_closing_extremes:extremes(rows)}
 })
 const summary=periodBridge(a.summary,b.summary),coverage=exposure(days)
 check(summary.opening_cash.delta==='0.00'&&summary.closing_cash.delta===fmt(cumulative)&&summary.closing_cash.delta===comparison.variants[1].horizon.closing_cash.delta,'CASH_VARIANCE_HORIZON_RECONCILIATION_FAILED')
 for(const k of bridgeKeys)check(months.reduce((n,m)=>n+money(m.effects[k].delta),0n)===money(summary.effects[k].delta),'CASH_VARIANCE_HORIZON_RECONCILIATION_FAILED',k)
 for(const k of flowKeys)check(months.reduce((n,m)=>n+money(m.direct_cash_flow[k].delta),0n)===money(summary.direct_cash_flow[k].delta),'CASH_VARIANCE_HORIZON_RECONCILIATION_FAILED',k)
 for(const [k,counter] of [['reserve_intraday_transition','below_reserve_intraday'],['reserve_close_transition','below_reserve_close'],['negative_intraday_transition','negative_intraday'],['negative_close_transition','negative_close']]){
  const c=coverage[k]
  check(c.both+c.reference_only===al.summary[counter].days&&c.both+c.alternative_only===bl.summary[counter].days,'CASH_VARIANCE_EXPOSURE_RECONCILIATION_FAILED',k)
 }
 const pin=v=>({scenario_id:v.scenario_id,revision_id:v.revision_id,revision:v.revision,title:v.title,input_sha256:v.input_sha256})
 return {schema_version:1,source:'pinned_cash_variance_and_risk_transitions',organization_id:org,classification_version_id:comparison.classification_version_id,currency_code:comparison.currency_code,start_month:comparison.start_month,end_month_exclusive:comparison.end_month_exclusive,reference:pin(comparison.variants[0]),alternative:pin(comparison.variants[1]),reserve,summary:{...summary,minimum_cash:pair(al.summary.minimum_cash,bl.summary.minimum_cash),maximum_funding_gap:pair(al.summary.maximum_funding_gap,bl.summary.maximum_funding_gap),maximum_reserve_gap:pair(al.summary.maximum_reserve_gap,bl.summary.maximum_reserve_gap),exposure:coverage,relative_closing_extremes:extremes(days),calendar_days:days.length},months,days,policies:{delta:'alternative_minus_reference',bridge:'balance_change_reconciliation_not_cash_flow_classification',reserve:'same_explicit_threshold_for_both_paths',exposure:'paired_calendar_days_reference_only_means_breach_removed_alternative_only_means_breach_added',minimum_cash:'independent_minima_may_occur_at_different_events_or_dates; not_synchronized_intraday_difference',relative_extremes:'difference_of_same_date_closing_cash; first_date_on_tie',official_ledger_writes:0}}
}
export async function loadCashVariance(client,org,refs,reserve){
 const parsed=parseRevisionRefs(refs.map(r=>r.scenario_id+':'+r.revision_id))
 check(parsed.length===2,'CASH_VARIANCE_TWO_REVISIONS_REQUIRED')
 const replays=await Promise.all(parsed.map(r=>replayScenarioRevision(client,org,r.scenario_id,r.revision_id)))
 check(replays.every(Boolean),'COMPARISON_REVISION_NOT_FOUND')
 return analyzeCashVariance(org,replays,reserve)
}
