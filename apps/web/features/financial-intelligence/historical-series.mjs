import {moneyToMinor,minorToMoney} from './foundation.mjs'
import {FinancialReadError} from './closed-ledger.mjs'
import {buildApprovedStatements} from './historical-statements.mjs'
import {analyzeHistoricalIndicators,metricsWithOpening} from './indicators.mjs'

const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
function check(ok,code){if(!ok)throw new FinancialReadError(code)}
const monthPattern=/^(?!0000)\d{4}-(0[1-9]|1[0-2])-01$/
function monthIndex(month){
 check(typeof month==='string'&&monthPattern.test(month),'INVALID_MONTH')
 return Number(month.slice(0,4))*12+Number(month.slice(5,7))-1
}
export function monthWindow(endMonth,count){
 const end=monthIndex(endMonth)
 check(Number.isSafeInteger(count)&&count>=1&&count<=36&&end-count+1>=12,'INVALID_HISTORY_WINDOW')
 return Array.from({length:count},(_,i)=>{
  const n=end-count+1+i
  return String(Math.floor(n/12)).padStart(4,'0')+'-'+String(n%12+1).padStart(2,'0')+'-01'
 })
}
const metricKeys=['operating_revenue','direct_costs','operating_profit','net_profit','total_income','total_costs','total_expenses']
const fmt=v=>minorToMoney(v)
const sumField=(items,key)=>fmt(items.reduce((total,r)=>total+moneyToMinor(r.income_statement[key]),0n))
function extract(org,period,record,version){
 if(record===null)return null
 check(record.snapshot?.month_start===period.month_start&&record.snapshot?.currency_code===period.currency_code,'HISTORY_SOURCE_SCOPE_MISMATCH')
 const statement=buildApprovedStatements(record,org,period.period_id,version)
 const classification=new Map(record.mappings.map(m=>[m.account_id,m.bucket]))
 return {statement,classification,accounts:new Map(record.accounts.map(a=>[a.account_id,a]))}
}
const capitalKeys=['trade_receivables','inventory','producer_advances','trade_payables','producer_payables','transport_payables']
const cycleKeys=['working_capital','operating_working_capital','current_ratio','quick_ratio','cash_ratio','receivable_days_proxy','inventory_days_proxy','payable_days_proxy','cash_conversion_cycle_proxy']
const operating=b=>capitalKeys.reduce((n,k,i)=>n+(i<3?1n:-1n)*moneyToMinor(b[k]),0n)

// Reconcile individual boundaries even when opposite errors cancel over the window.
export function verifyCapitalContinuity(months){
 for(const [index,month] of months.entries()){
  const detail=month.capital_cycle,prior=months[index-1]
  if(month.status!=='approved'){
   check(!detail,'CAPITAL_HISTORY_DETAIL_UNEXPECTED')
   continue
  }
  check(detail?.metrics&&month.metrics&&capitalKeys.every(k=>typeof detail.closing?.[k]==='string'),'CAPITAL_HISTORY_DETAIL_MISSING')
  check(operating(detail.closing)===moneyToMinor(detail.metrics.operating_working_capital.value),'HISTORY_CAPITAL_RECONCILIATION_FAILED')
  if(detail.continuity==='unavailable'){
   check(detail.opening===null&&detail.delta===null&&detail.operating_capital_change===null&&detail.opening_version_id===null&&detail.opening_period_id===null,'CAPITAL_HISTORY_CONTINUITY_MISMATCH')
   continue
  }
  check(detail.continuity==='verified'&&prior?.status==='approved'&&detail.opening_version_id===prior.classification_version_id&&detail.opening_period_id===prior.period_id&&month.currency_code===prior.currency_code&&month.change_from_previous!=null&&detail.delta&&detail.opening,'CAPITAL_HISTORY_CONTINUITY_MISMATCH')
  for(const k of capitalKeys){
   const opening=moneyToMinor(detail.opening[k])
   check(opening===moneyToMinor(prior.capital_cycle.closing[k]),'CAPITAL_HISTORY_CONTINUITY_MISMATCH')
   check(moneyToMinor(detail.closing[k])-opening===moneyToMinor(detail.delta[k]),'CAPITAL_HISTORY_MOVEMENT_MISMATCH')
  }
  check(operating(detail.delta)===moneyToMinor(detail.operating_capital_change),'CAPITAL_HISTORY_MOVEMENT_MISMATCH')
 }
}

export function closingMetrics(statement,history){
 const metrics=analyzeHistoricalIndicators(statement).periods[0].metrics
 if(!history)return metrics
 const rows=history.months,end=rows?.at(-1)
 check(history.schema_version===1&&history.organization_id===statement.organization_id&&history.end_month===statement.month_start&&Array.isArray(rows)&&rows.length===history.month_count&&end?.status==='approved'&&end.classification_version_id===statement.classification.id&&end.period_id===statement.period_id&&end.currency_code===statement.currency_code,'REPORT_HISTORY_SCOPE_MISMATCH')
 const window=monthWindow(history.end_month,history.month_count)
 check(rows.every((r,i)=>r.month_start===window[i]),'REPORT_HISTORY_SCOPE_MISMATCH')
 if(!rows.some(r=>r.capital_cycle))return metrics
 verifyCapitalContinuity(rows)
 const detail=end.capital_cycle
 check(capitalKeys.every(k=>moneyToMinor(detail.closing[k])===moneyToMinor(statement.balance_sheet.buckets[k])),'HISTORY_CAPITAL_RECONCILIATION_FAILED')
 if(detail.continuity!=='verified')return metrics
 const verified=metricsWithOpening(statement,rows.at(-2))
 for(const k of cycleKeys){
  const value=detail.metrics[k]
  check(value?.unit===verified[k].unit&&value.value===verified[k].value&&value.reason===verified[k].reason,'HISTORY_CAPITAL_RECONCILIATION_FAILED')
 }
 return verified
}

function capitalCycle(statement,prior,comparable){
 const m=analyzeHistoricalIndicators(statement,comparable?prior.statement:null).periods[0]
 const closing=Object.fromEntries(capitalKeys.map(k=>[k,statement.balance_sheet.buckets[k]]))
 const opening=comparable?Object.fromEntries(capitalKeys.map(k=>[k,prior.statement.balance_sheet.buckets[k]])):null
 const delta=opening?Object.fromEntries(capitalKeys.map(k=>[k,fmt(moneyToMinor(closing[k])-moneyToMinor(opening[k]))])):null
 check(fmt(operating(closing))===m.metrics.operating_working_capital.value,'HISTORY_CAPITAL_RECONCILIATION_FAILED')
 return {opening_version_id:comparable?prior.statement.classification.id:null,opening_period_id:comparable?prior.statement.period_id:null,continuity:comparable?'verified':'unavailable',calendar_days:m.calendar_days,closing,opening,delta,operating_capital_change:delta?fmt(operating(delta)):null,metrics:Object.fromEntries(cycleKeys.map(k=>[k,m.metrics[k]]))}
}
export function buildHistoricalSeries(org,endMonth,count,periods,envelopes,{endVersion=null,includeCapitalCycle=false}={}){
 check(uuid.test(org)&&(endVersion===null||uuid.test(endVersion)),'INVALID_SCOPE')
 const months=monthWindow(endMonth,count),wanted=new Set(months)
 check(Array.isArray(periods)&&Array.isArray(envelopes)&&periods.length===envelopes.length&&periods.length<=months.length,'INVALID_HISTORY_SOURCE')
 const byMonth=new Map(),periodIds=new Set()
 for(let i=0;i<periods.length;i++){
  const p=periods[i]
  check(p&&p.organization_id===org&&uuid.test(p.period_id)&&wanted.has(p.month_start)&&/^[A-Z]{3}$/.test(p.currency_code)&&!byMonth.has(p.month_start)&&!periodIds.has(p.period_id),'HISTORY_SOURCE_SCOPE_MISMATCH')
  byMonth.set(p.month_start,{period:p,envelope:envelopes[i]});periodIds.add(p.period_id)
 }
 if(endVersion!==null)check(byMonth.has(endMonth),'PINNED_PERIOD_NOT_FOUND')
 const records=[],statements=[],seenMappings=new Map(),currencySet=new Set(),changes=[]
 let previous=null
 for(const month of months){
  const entry=byMonth.get(month)
  if(!entry){
   records.push({month_start:month,status:'no_close_snapshot',period_id:null,currency_code:null,classification_version_id:null,revision:null,metrics:null,change_from_previous:null})
   previous=null;continue
  }
  const p=entry.period
  const result=extract(org,p,entry.envelope,month===endMonth?endVersion:null)
  if(result===null){
   check(!(month===endMonth&&endVersion!==null),'PINNED_CLASSIFICATION_NOT_FOUND')
   records.push({month_start:month,status:'no_approved_classification',period_id:p.period_id,currency_code:p.currency_code,classification_version_id:null,revision:null,metrics:null,change_from_previous:null})
   previous=null;continue
  }
  const s=result.statement,map=result.classification,accounts=result.accounts
  let changed=0,adjacentChanged=false
  for(const [account,bucket] of map){
   const prior=seenMappings.get(account)
   if(prior&&prior.bucket!==bucket){changed++;changes.push({month_start:month,previous_month:prior.month_start,account_id:account,previous_bucket:prior.bucket,bucket})}
   if(previous?.mapping.has(account)&&previous.mapping.get(account)!==bucket)adjacentChanged=true
   seenMappings.set(account,{bucket,month_start:month})
  }
  // If a prior cumulative account disappeared in an adjacent month, the closed sources are not comparable.
  const disappearing=previous?[...previous.mapping.keys()].filter(k=>!map.has(k)).length:0
  if(disappearing)changes.push({month_start:month,previous_month:previous.statement.month_start,code:'cumulative_accounts_missing',count:disappearing})
  let discontinuities=0
  if(previous&&previous.statement.currency_code===s.currency_code){
   for(const [id,a] of accounts){
    const prior=previous.accounts.get(id)
    if(moneyToMinor(a.cumulative_debit)!==(prior?moneyToMinor(prior.cumulative_debit):0n)+moneyToMinor(a.month_debit)
    ||moneyToMinor(a.cumulative_credit)!==(prior?moneyToMinor(prior.cumulative_credit):0n)+moneyToMinor(a.month_credit)){
     discontinuities++
     changes.push({month_start:month,previous_month:previous.statement.month_start,code:'cumulative_movement_mismatch',account_id:id})
    }
   }
  }
  const comparable=previous!==null&&previous.statement.currency_code===s.currency_code&&!adjacentChanged&&!disappearing&&!discontinuities
  const metrics={operating_revenue:s.income_statement.operating_revenue,direct_costs:s.income_statement.direct_costs,operating_profit:s.income_statement.operating_profit,net_profit:s.income_statement.net_profit,total_assets:s.balance_sheet.total_assets,total_liabilities:s.balance_sheet.total_liabilities,total_equity:s.balance_sheet.total_equity,working_capital:s.balance_sheet.working_capital,cash:s.balance_sheet.buckets.cash}
  const delta=comparable?Object.fromEntries(Object.entries(metrics).map(([k,v])=>[k,fmt(moneyToMinor(v)-moneyToMinor(previous.metrics[k]))])):null
  records.push({month_start:month,status:'approved',period_id:p.period_id,currency_code:p.currency_code,classification_version_id:s.classification.id,revision:s.classification.revision,metrics,change_from_previous:delta,classification_changes:changed,cumulative_accounts_missing:disappearing,movement_discontinuities:discontinuities,...(includeCapitalCycle?{capital_cycle:capitalCycle(s,previous,comparable)}:{})})
  statements.push(s);currencySet.add(s.currency_code)
  previous={statement:s,mapping:map,accounts,metrics}
 }
 const blockers=[]
 if(statements.length!==months.length)blockers.push('incomplete_months')
 if(currencySet.size>1)blockers.push('multiple_currencies')
 if(changes.length)blockers.push('classification_or_account_continuity_changed')
 const totals=blockers.length?null:Object.fromEntries(metricKeys.map(k=>[k,sumField(statements,k)]))
 return {schema_version:1,organization_id:org,start_month:months[0],end_month:endMonth,month_count:months.length,approved_months:statements.length,missing_months:months.length-statements.length,currency_code:currencySet.size===1?[...currencySet][0]:null,months:records,comparability:{changes,blockers},period_income_totals:totals}
}
export async function loadHistoricalSeries(client,org,endMonth,count=12,endVersion=null,{includeCapitalCycle=false}={}){
 check(uuid.test(org)&&(endVersion===null||uuid.test(endVersion)),'INVALID_SCOPE')
 const window=monthWindow(endMonth,count)
 const q=await client.from('ledger_close_snapshots').select('organization_id,period_id,month_start,currency_code',{count:'exact'}).eq('organization_id',org).gte('month_start',window[0]).lte('month_start',endMonth).order('month_start',{ascending:true}).limit(count+1)
 check(q&&!q.error&&Array.isArray(q.data)&&q.count===q.data.length&&q.data.length<=count,'HISTORY_SOURCE_UNAVAILABLE')
 const ids=new Set(),months=new Set(window)
 for(const p of q.data){check(p&&p.organization_id===org&&uuid.test(p.period_id)&&months.has(p.month_start)&&!ids.has(p.period_id),'HISTORY_SOURCE_SCOPE_MISMATCH');ids.add(p.period_id)}
 const envelopes=[]
 for(let i=0;i<q.data.length;i+=4){
  const batch=await Promise.all(q.data.slice(i,i+4).map(async p=>{
   const r=await client.rpc('fi_read_approved_baseline',{org,period:p.period_id,version:p.month_start===endMonth?endVersion:null})
   if(r?.error?.code==='42501')throw new FinancialReadError('FORBIDDEN')
   check(r&&!r.error&&Object.hasOwn(r,'data'),'HISTORY_SOURCE_UNAVAILABLE')
   return r.data
  }))
  envelopes.push(...batch)
 }
 return buildHistoricalSeries(org,endMonth,count,q.data,envelopes,{endVersion,includeCapitalCycle})
}
