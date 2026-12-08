import {moneyToMinor,minorToMoney} from './foundation.mjs'
import {ProjectionError} from './projection-ledger.mjs'
import {replayScenarioRevision} from './scenario-replay.mjs'
import {analyzeProjectedIndicators} from './indicators.mjs'
import {analyzeProjectionLiquidity} from './liquidity-analysis.mjs'

const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const validId=v=>typeof v==='string'&&uuid.test(v)
const check=(ok,code,detail=null)=>{if(!ok)throw new ProjectionError(code,detail)}
const money=moneyToMinor,fmt=minorToMoney
export const comparisonMetrics=Object.freeze({
 operating_revenue:'Ingresos operacionales',direct_contribution:'Contribución directa',operating_profit:'Resultado operacional',net_profit:'Resultado neto',operating_cash_flow:'Flujo operativo',investing_cash_flow:'Flujo de inversión',financing_cash_flow:'Flujo de financiación',closing_cash:'Efectivo al cierre',minimum_cash:'Efectivo mínimo',funding_gap:'Déficit máximo de efectivo',working_capital:'Capital de trabajo al cierre',total_assets:'Activos al cierre',total_liabilities:'Pasivos al cierre',total_equity:'Patrimonio al cierre'
})
const delta=(actual,base)=>fmt(money(actual)-money(base))
function metrics(m){
 const p=m.income_statement,b=m.balance_sheet,c=m.cash_flow
 return {operating_revenue:p.operating_revenue,direct_contribution:p.direct_contribution,operating_profit:p.operating_profit,net_profit:p.net_profit,operating_cash_flow:c.operating,investing_cash_flow:c.investing,financing_cash_flow:c.financing,closing_cash:c.closing_cash,minimum_cash:c.minimum_cash,funding_gap:c.funding_gap,working_capital:b.working_capital,total_assets:b.total_assets,total_liabilities:b.total_liabilities,total_equity:b.total_equity}
}
function totals(p){
 const m=p.months.at(-1),row=metrics(m),sumKeys=['operating_revenue','direct_contribution','operating_profit','net_profit']
 for(const k of sumKeys)row[k]=fmt(p.months.reduce((n,r)=>n+money(r.income_statement[k]),0n))
 Object.assign(row,{operating_cash_flow:p.summary.cash_flow.operating,investing_cash_flow:p.summary.cash_flow.investing,financing_cash_flow:p.summary.cash_flow.financing,closing_cash:p.summary.cash_flow.closing_cash,minimum_cash:p.summary.cash_flow.minimum_cash,funding_gap:p.summary.cash_flow.maximum_funding_gap})
 return row
}
function verify(r,org){
 const x=r?.revision,p=r?.projection
 check(r?.schema_version===1&&x?.status==='saved_inputs'&&x.organization_id===org&&validId(x.scenario_id)&&validId(x.revision_id)&&validId(x.classification_version_id)&&validId(x.period_id)&&/^[a-f0-9]{64}$/.test(x.input_sha256)&&p?.organization_id===org&&p.scenario_id===x.scenario_id&&p.classification_version_id===x.classification_version_id&&p.source_period_id===x.period_id&&p.months.length===x.months,'INVALID_COMPARISON_REVISION')
 const indicators=analyzeProjectedIndicators(p),liquidity=analyzeProjectionLiquidity(p)
 return {revision:x,projection:p,indicators,liquidity}
}
function diffRows(current,baseline){
 return Object.fromEntries(Object.keys(comparisonMetrics).map(k=>[k,{reference:baseline[k],alternative:current[k],delta:delta(current[k],baseline[k])}]))
}
export function compareScenarioRevisions(org,replays){
 check(validId(org)&&Array.isArray(replays)&&replays.length>=2&&replays.length<=5,'INVALID_SCENARIO_COMPARISON')
 const all=replays.map(r=>verify(r,org)),reference=all[0],b=reference.projection,ids=new Set()
 for(const a of all){
  const p=a.projection,r=a.revision
  check(!ids.has(r.revision_id),'DUPLICATE_COMPARISON_REVISION');ids.add(r.revision_id)
  check(p.classification_version_id===b.classification_version_id&&p.source_period_id===b.source_period_id&&p.currency_code===b.currency_code&&p.start_month===b.start_month&&p.end_month_exclusive===b.end_month_exclusive&&p.months.length===b.months.length,'COMPARISON_SCOPE_MISMATCH',r.revision_id)
  for(const k of Object.keys(b.summary.opening_balance_sheet.buckets))check(money(p.summary.opening_balance_sheet.buckets[k])===money(b.summary.opening_balance_sheet.buckets[k]),'COMPARISON_OPENING_MISMATCH',k)
 }
 const summary=totals(b)
 const baseMonthly=b.months.map(metrics)
 return {schema_version:1,source:'pinned_scenario_comparison',organization_id:org,classification_version_id:b.classification_version_id,period_id:b.source_period_id,currency_code:b.currency_code,start_month:b.start_month,end_month_exclusive:b.end_month_exclusive,reference_revision_id:reference.revision.revision_id,
  variants:all.map(a=>({scenario_id:a.revision.scenario_id,revision_id:a.revision.revision_id,revision:a.revision.revision,title:a.revision.title,input_sha256:a.revision.input_sha256,status:a.projection.status,operational_issues:a.projection.summary.operational_issues,
   horizon:diffRows(totals(a.projection),summary),
   months:a.projection.months.map((m,i)=>({month_start:m.month_start,metrics:diffRows(metrics(m),baseMonthly[i]),indicators:a.indicators.periods[i].metrics})),
   liquidity:{negative_intraday_days:a.liquidity.summary.negative_intraday.days,negative_close_days:a.liquidity.summary.negative_close.days,longest_negative_close_days:a.liquidity.summary.negative_close.longest_consecutive_days,minimum_date:a.liquidity.summary.minimum_date}})),
  policies:{reference:'first_selected_revision',delta:'alternative_minus_reference',stocks:'closing_balance_never_summed',minimum_cash:'worst_observed_cash_not_sum',ranking:'none',official_ledger_writes:0}}
}
export function parseRevisionRefs(values){
 check(Array.isArray(values)&&values.length>=2&&values.length<=5,'INVALID_COMPARISON_REFS')
 const seen=new Set()
 return values.map(v=>{
  check(typeof v==='string','INVALID_COMPARISON_REFS')
  const a=v.split(':')
  check(a.length===2&&a.every(validId)&&!seen.has(a[1]),'INVALID_COMPARISON_REFS')
  seen.add(a[1]);return {scenario_id:a[0],revision_id:a[1]}
 })
}
export async function loadScenarioComparison(client,org,refs){
 check(validId(org)&&Array.isArray(refs),'INVALID_SCENARIO_COMPARISON')
 const parsed=parseRevisionRefs(refs.map(r=>r.scenario_id+':'+r.revision_id))
 const rows=await Promise.all(parsed.map(r=>replayScenarioRevision(client,org,r.scenario_id,r.revision_id)))
 check(rows.every(Boolean),'COMPARISON_REVISION_NOT_FOUND')
 return compareScenarioRevisions(org,rows)
}
