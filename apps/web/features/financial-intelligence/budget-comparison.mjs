import {moneyToMinor,minorToMoney,taxonomy} from './foundation.mjs'
import {nextMonth,FinancialReadError} from './closed-ledger.mjs'
import {buildApprovedStatements} from './historical-statements.mjs'
import {replayScenarioRevision} from './scenario-replay.mjs'
import {ProjectionError} from './projection-ledger.mjs'

const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const monthPattern=/^(?!0000)\d{4}-(0[1-9]|1[0-2])-01$/
const validId=v=>typeof v==='string'&&uuid.test(v)
const validMonth=v=>typeof v==='string'&&monthPattern.test(v)
const check=(ok,code,detail=null)=>{if(!ok)throw new ProjectionError(code,detail)}
const fmt=minorToMoney
const abs=n=>n<0n?-n:n
const parse=(v,detail)=>{try{return moneyToMinor(v)}catch{throw new ProjectionError('INVALID_BUDGET_AMOUNT',detail)}}
export const budgetMetrics=Object.freeze([
 ['operating_revenue','income','operating_revenue','operating_revenue','higher'],
 ['direct_costs','income','direct_costs','total_costs','lower'],
 ['direct_contribution','income','direct_contribution','direct_contribution','higher'],
 ['operating_expenses','income','operating_expenses','operating_expenses','lower'],
 ['operating_profit','income','operating_profit','operating_profit','higher'],
 ['operating_profit_before_depreciation_amortization','income','operating_profit_before_depreciation_amortization','operating_profit_before_depreciation_amortization','higher'],
 ['finance_net','income','finance_net','finance_net','higher'],
 ['income_tax','income','income_tax','income_tax','neutral'],
 ['net_profit','income','net_profit','net_profit','higher'],
 ['cash','balance','cash','cash','neutral'],
 ['trade_receivables','balance','trade_receivables','trade_receivables','neutral'],
 ['inventory','balance','inventory','inventory','neutral'],
 ['trade_payables','balance','trade_payables','trade_payables','neutral'],
 ['producer_payables','balance','producer_payables','producer_payables','neutral'],
 ['total_assets','balance','total_assets','total_assets','neutral'],
 ['total_liabilities','balance','total_liabilities','total_liabilities','neutral'],
 ['total_equity','balance','total_equity','total_equity','neutral'],
 ['working_capital','balance','working_capital','working_capital','neutral']
].map(([key,type,actual,planned,direction])=>Object.freeze({key,type,actual,planned,direction})))
const flowBuckets=Object.keys(taxonomy).filter(k=>['income','cost','expense'].includes(taxonomy[k]))
export function budgetVariance(actual,budget,direction='neutral'){
 check(['higher','lower','neutral'].includes(direction),'INVALID_VARIANCE_DIRECTION')
 const b=parse(budget,'budget'),a=parse(actual,'actual'),d=a-b
 const signedPercent=b===0n?null:fmt((d<0n?-1n:1n)*((abs(d)*10000n+abs(b)/2n)/abs(b)))
 const effect=d===0n?'on_target':direction==='neutral'?'not_rated':(direction==='higher'?d>0n:d<0n)?'favorable':'unfavorable'
 return {budget:fmt(b),actual:fmt(a),variance:fmt(d),variance_percent:signedPercent,percent_basis:b===0n?'zero_budget':b<0n?'absolute_negative_budget':'positive_budget',effect}
}
function metricValue(statement,definition,side){
 const k=definition[side],group=definition.type==='income'?statement.income_statement:statement.balance_sheet
 return parse(group?.[k]??group?.buckets?.[k],definition.key)
}
function plannedValues(m){
 return Object.fromEntries(budgetMetrics.map(d=>[d.key,fmt(metricValue(m,d,'planned'))]))
}
function bucketValues(m){
 return Object.fromEntries(flowBuckets.map(k=>[k,fmt(parse(m.income_statement?.buckets?.[k],k))]))
}
function unavailableRows(values){
 return Object.fromEntries(Object.entries(values).map(([key,budget])=>[key,{budget,actual:null,variance:null,variance_percent:null,percent_basis:null,effect:'unavailable'}]))
}
function actualRows(values,actual){
 return Object.fromEntries(budgetMetrics.map(d=>[d.key,budgetVariance(fmt(metricValue(actual,d,'actual')),values[d.key],d.direction)]))
}
function actualBuckets(values,actual){
 return Object.fromEntries(flowBuckets.map(k=>[k,budgetVariance(actual.income_statement.buckets[k],values[k],taxonomy[k]==='income'?'higher':'lower')]))
}
function verifyReplay(replay){
 const r=replay?.revision,p=replay?.projection
 check(replay?.schema_version===1&&r?.status==='saved_inputs'&&validId(r.organization_id)&&validId(r.scenario_id)&&validId(r.revision_id)&&validId(r.period_id)&&validId(r.classification_version_id)&&p?.source==='prospective_simulation_only'&&p.organization_id===r.organization_id&&p.scenario_id===r.scenario_id&&p.classification_version_id===r.classification_version_id&&p.source_period_id===r.period_id&&p.summary?.official_ledger_writes===0&&/^[A-Z]{3}$/.test(p.currency_code)&&Array.isArray(p.months)&&p.months.length===r.months&&p.months.length>=1&&p.months.length<=36&&validMonth(p.start_month),'INVALID_BUDGET_REVISION')
 let cursor=p.start_month
 for(const m of p.months){check(m?.month_start===cursor&&m.control?.reconciled===true,'INVALID_BUDGET_MONTH',cursor);cursor=nextMonth(cursor)}
 check(cursor===p.end_month_exclusive,'INVALID_BUDGET_HORIZON')
 return {r,p}
}
export function parseActualPins(raw){
 check(Array.isArray(raw)&&raw.length<=36,'INVALID_ACTUAL_PINS')
 const pins={}
 for(const value of raw){
  check(typeof value==='string','INVALID_ACTUAL_PINS')
  const parts=value.split(':')
  check(parts.length===2&&validMonth(parts[0])&&validId(parts[1])&&!Object.hasOwn(pins,parts[0]),'INVALID_ACTUAL_PINS',value)
  pins[parts[0]]=parts[1]
 }
 return pins
}
function checkPins(pins,months){
 check(pins&&typeof pins==='object'&&!Array.isArray(pins)&&Object.keys(pins).length<=months.size,'INVALID_ACTUAL_PINS')
 for(const [month,id] of Object.entries(pins))check(months.has(month)&&validId(id),'INVALID_ACTUAL_PINS',month)
}
function mappingOf(envelope){return new Map(envelope.mappings.map(m=>[m.account_id,m.bucket]))}
function accountsOf(envelope){return new Map(envelope.accounts.map(a=>[a.account_id,a]))}
function continuity(previous,current){
 const mismatches=[]
 const before=accountsOf(previous),after=accountsOf(current)
 for(const [id,a] of before)if(!after.has(id))mismatches.push({code:'cumulative_account_missing',account_id:id})
 for(const [id,a] of after){
  const b=before.get(id)
  if(parse(a.cumulative_debit,id)!==(b?parse(b.cumulative_debit,id):0n)+parse(a.month_debit,id)||parse(a.cumulative_credit,id)!==(b?parse(b.cumulative_credit,id):0n)+parse(a.month_credit,id))mismatches.push({code:'cumulative_movement_mismatch',account_id:id})
 }
 return mismatches
}
function mapIssues(known,current,month){
 const issues=[]
 for(const [id,prior] of known){
  if(!current.has(id))issues.push({code:'cumulative_account_missing',account_id:id,previous_month:prior.month})
  else if(current.get(id)!==prior.bucket)issues.push({code:'classification_changed',account_id:id,previous_month:prior.month,previous_bucket:prior.bucket,bucket:current.get(id)})
 }
 // Do not overwrite an earlier classification: returning to the budget basis is
 // distinguishable from silently adopting a changed basis in a later month.
 for(const [id,bucket] of current)if(!known.has(id))known.set(id,{bucket,month})
 return issues
}
function summedRows(records,keys,get,direction){
 return Object.fromEntries(keys.map(k=>{
  let actual=0n,budget=0n
  for(const m of records){const v=get(m)[k];actual+=parse(v.actual,k);budget+=parse(v.budget,k)}
  return [k,budgetVariance(fmt(actual),fmt(budget),direction(k))]
 }))
}
export function buildBudgetComparison(replay,baseEnvelope,periods,envelopes,pins={}){
 const {r,p}=verifyReplay(replay),months=new Set(p.months.map(m=>m.month_start))
 checkPins(pins,months)
 const base=buildApprovedStatements(baseEnvelope,r.organization_id,r.period_id,r.classification_version_id)
 check(base.currency_code===p.currency_code&&base.projection.opening_month===p.start_month&&base.projection.ready,'BUDGET_BASE_SCOPE_MISMATCH')
 check(Array.isArray(periods)&&Array.isArray(envelopes)&&periods.length===envelopes.length&&periods.length<=months.size,'INVALID_ACTUAL_SOURCE')
 const byMonth=new Map(),ids=new Set()
 for(let i=0;i<periods.length;i++){
  const period=periods[i]
  check(period?.organization_id===r.organization_id&&validId(period.period_id)&&months.has(period.month_start)&&/^[A-Z]{3}$/.test(period.currency_code)&&!ids.has(period.period_id)&&!byMonth.has(period.month_start),'ACTUAL_SOURCE_SCOPE_MISMATCH')
  ids.add(period.period_id);byMonth.set(period.month_start,{period,envelope:envelopes[i]})
 }
 for(const month of Object.keys(pins))check(byMonth.has(month)&&byMonth.get(month).envelope!==null,'PINNED_ACTUAL_NOT_FOUND',month)
 const known=new Map([...mappingOf(baseEnvelope)].map(([id,bucket])=>[id,{bucket,month:base.month_start}]))
 let previous={month:base.month_start,envelope:baseEnvelope,currency:base.currency_code},records=[]
 for(const projected of p.months){
  const month=projected.month_start,entry=byMonth.get(month),planned=plannedValues(projected),buckets=bucketValues(projected)
  const common={month_start:month,period_id:entry?.period.period_id??null,classification_version_id:null,classification_revision:null,actual_currency_code:entry?.period.currency_code??null,actual_version_selection:null,continuity:'not_checked',issues:[],metrics:unavailableRows(planned),income_buckets:unavailableRows(buckets)}
  if(!entry||entry.envelope===null){
   records.push({...common,status:entry?'no_approved_classification':'no_close_snapshot'})
   previous=null;continue
  }
  const {period,envelope}=entry
  const actual=buildApprovedStatements(envelope,r.organization_id,period.period_id,pins[month]??null)
  check(actual.month_start===month&&actual.currency_code===period.currency_code,'ACTUAL_SOURCE_SCOPE_MISMATCH',month)
  const currentMapping=mappingOf(envelope)
  const issues=[]
  if(actual.currency_code!==p.currency_code)issues.push({code:'currency_mismatch'})
  if(parse(actual.control.clearing.purchase,'purchase clearing')!==0n||parse(actual.control.clearing.consignment,'consignment clearing')!==0n)issues.push({code:'unresolved_clearing'})
  if(actual.currency_code===p.currency_code)issues.push(...mapIssues(known,currentMapping,month))
  let continuous='not_checked'
  if(previous&&nextMonth(previous.month)===month&&previous.currency===actual.currency_code){
   const changes=continuity(previous.envelope,envelope);issues.push(...changes);continuous=changes.length?'failed':'verified'
  }
  const issueMap=new Map(issues.map(x=>[x.code+':'+(x.account_id??''),x]))
  const metadata={...common,classification_version_id:actual.classification.id,classification_revision:actual.classification.revision,actual_version_selection:Object.hasOwn(pins,month)?'pinned':'latest_approved',continuity:continuous,issues:[...issueMap.values()]}
  records.push(issueMap.size?{...metadata,status:'not_comparable'}:{...metadata,status:'comparable',metrics:actualRows(planned,actual),income_buckets:actualBuckets(buckets,actual)})
  previous={month,envelope,currency:actual.currency_code}
 }
 const comparable=records.filter(m=>m.status==='comparable')
 // Only report cumulative totals for an unbroken prefix, including verified
 // adjacent ledger continuity. An isolated later month can still be viewed.
 const prefix=[]
 for(const m of records){if(m.status!=='comparable'||m.continuity!=='verified')break;prefix.push(m)}
 const flows=budgetMetrics.filter(d=>d.type==='income'),last=prefix.at(-1)
 const totals=prefix.length?{through_month:last.month_start,months:prefix.length,
  metrics:summedRows(prefix,flows.map(d=>d.key),m=>m.metrics,k=>flows.find(d=>d.key===k).direction),
  income_buckets:summedRows(prefix,flowBuckets,m=>m.income_buckets,k=>taxonomy[k]==='income'?'higher':'lower'),
  closing_balances:Object.fromEntries(budgetMetrics.filter(d=>d.type==='balance').map(d=>[d.key,last.metrics[d.key]]))}:null
 return {schema_version:1,source:'scenario_reference_vs_approved_closed_ledger',organization_id:r.organization_id,scenario_id:r.scenario_id,scenario_revision_id:r.revision_id,scenario_revision:r.revision,scenario_title:r.title,classification_version_id:r.classification_version_id,currency_code:p.currency_code,start_month:p.start_month,end_month_exclusive:p.end_month_exclusive,months:records,
  coverage:{horizon_months:records.length,comparable_months:comparable.length,not_comparable_months:records.filter(m=>m.status==='not_comparable').length,missing_close_months:records.filter(m=>m.status==='no_close_snapshot').length,missing_approval_months:records.filter(m=>m.status==='no_approved_classification').length,continuous_prefix_months:prefix.length,full_horizon_comparable:prefix.length===records.length},
  actual_version_pins:records.filter(m=>m.classification_version_id!==null).map(m=>m.month_start+':'+m.classification_version_id),
  cumulative_comparable_prefix:totals,policies:{budget_status:'scenario_reference_not_formal_budget_approval',actuals:'approved_closed_months_only',variance:'actual_minus_budget',percent:'variance_over_absolute_budget_zero_is_null',balance_sheet:'stocks_at_last_comparable_close_never_summed',cash_flow:'actual_cash_flow_not_inferred_from_balances',official_ledger_writes:0}}
}
export async function loadBudgetComparison(client,org,scenario,revision,pins={}){
 check(validId(org)&&validId(scenario)&&validId(revision),'INVALID_BUDGET_SCOPE')
 const replay=await replayScenarioRevision(client,org,scenario,revision)
 if(!replay)return null
 const {r,p}=verifyReplay(replay),months=new Set(p.months.map(m=>m.month_start))
 checkPins(pins,months)
 const [base,q]=await Promise.all([
  client.rpc('fi_read_approved_baseline',{org,period:r.period_id,version:r.classification_version_id}),
  client.from('ledger_close_snapshots').select('organization_id,period_id,month_start,currency_code',{count:'exact'}).eq('organization_id',org).gte('month_start',p.start_month).lt('month_start',p.end_month_exclusive).order('month_start',{ascending:true}).limit(p.months.length+1)
 ])
 if(base?.error?.code==='42501'||q?.error?.code==='42501')throw new FinancialReadError('FORBIDDEN')
 check(base&&!base.error&&base.data&&q&&!q.error&&Array.isArray(q.data)&&q.count===q.data.length&&q.data.length<=months.size,'BUDGET_ACTUAL_SOURCE_UNAVAILABLE')
 const ids=new Set(),seen=new Set()
 for(const row of q.data){check(row?.organization_id===org&&validId(row.period_id)&&months.has(row.month_start)&&!ids.has(row.period_id)&&!seen.has(row.month_start),'ACTUAL_SOURCE_SCOPE_MISMATCH');ids.add(row.period_id);seen.add(row.month_start)}
 const actual=[]
 for(let i=0;i<q.data.length;i+=4){
  const batch=await Promise.all(q.data.slice(i,i+4).map(async row=>{
   const result=await client.rpc('fi_read_approved_baseline',{org,period:row.period_id,version:pins[row.month_start]??null})
   if(result?.error?.code==='42501')throw new FinancialReadError('FORBIDDEN')
   check(result&&!result.error&&Object.hasOwn(result,'data'),'BUDGET_ACTUAL_SOURCE_UNAVAILABLE')
   return result.data
  }))
  actual.push(...batch)
 }
 return buildBudgetComparison(replay,base.data,q.data,actual,pins)
}
