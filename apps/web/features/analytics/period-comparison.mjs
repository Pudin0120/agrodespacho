// Compare independently scoped operational aggregates; never infer missing group values.
const fail=code=>{throw Error(code)}
const check=(ok,code)=>{if(!ok)fail(code)}
const day=86400000
const date=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T00:00:00Z'))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v
const dimensions=['product','supplier','customer','dispatch','vehicle','destination','branch']
const moneyKeys=['direct_sales','third_party_sales','commissions','approved_logistics_cost','known_contribution','complete_inputs_contribution']
const numberKeys=['items','dispatches','incomplete_items','unvalued_items']
const count=v=>{const n=typeof v==='string'&&/^\d+$/.test(v)?Number(v):v;check(Number.isSafeInteger(n)&&n>=0,'INVALID_OPERATIONAL_COUNT');return n}
const SCALE=100000000n
function decimal(v){
 if(v===null)return null
 check(typeof v==='string'||typeof v==='number'&&Number.isFinite(v)&&Math.abs(v)<1e12,'INVALID_OPERATIONAL_AMOUNT')
 const s=String(v);check(/^-?\d{1,22}(?:\.\d{1,8})?$/.test(s),'INVALID_OPERATIONAL_AMOUNT')
 const [w,f='']=s.replace(/^-/,'').split('.'),n=BigInt(w)*SCALE+BigInt(f.padEnd(8,'0'))
 return s.startsWith('-')?-n:n
}
function fmt(n){
 if(n===null)return null
 const abs=n<0n?-n:n
 return (n<0n?'-':'')+String(abs/SCALE)+'.'+String(abs%SCALE).padStart(8,'0').replace(/0{1,6}$/,'')
}
function compareMoney(a,b){return {reference:fmt(a),alternative:fmt(b),delta:a===null||b===null?null:fmt(b-a)}}
const diffCount=(a,b)=>({reference:a,alternative:b,delta:b-a})
export function validateOperationalComparisonScope(q,today){
 const one=k=>{const v=q.getAll(k);check(v.length===1,'INVALID_OPERATIONAL_SCOPE');return v[0]}
 const p={reference_from:one('reference_from'),reference_to:one('reference_to'),alternative_from:one('alternative_from'),alternative_to:one('alternative_to'),dimension:one('dimension')}
 check(date(today)&&dimensions.includes(p.dimension)&&Object.entries(p).filter(([k])=>k!=='dimension').every(([,v])=>date(v)&&v<=today),'INVALID_OPERATIONAL_SCOPE')
 const n=(Date.parse(p.reference_to)-Date.parse(p.reference_from))/day+1,m=(Date.parse(p.alternative_to)-Date.parse(p.alternative_from))/day+1
 check(n===m&&n>=1&&n<=366&&p.reference_to<p.alternative_from,'OPERATIONAL_WINDOWS_MUST_BE_EQUAL_AND_DISJOINT')
 return {...p,days:n}
}
function normalize(r,from,to,dimension,currency,today){
 check(r&&r.from===from&&r.to===to&&r.today===today&&r.dimension===dimension&&r.currency===currency&&Array.isArray(r.groups)&&r.groups.length<=1000&&r.overview&&typeof r.overview==='object','OPERATIONAL_REPORT_SCOPE_MISMATCH')
 const overview=Object.fromEntries([...numberKeys.map(k=>[k,count(r.overview[k])]),...moneyKeys.map(k=>[k,decimal(r.overview[k])])])
 check(overview.incomplete_items<=overview.items&&overview.unvalued_items<=overview.items&&overview.dispatches<=overview.items,'INVALID_OPERATIONAL_COVERAGE')
 const groupCount=count(r.group_count),otherCurrency=count(r.other_currency_items),seen=new Set()
 const groups=r.groups.map(g=>{
  check(g&&typeof g.dimension_key==='string'&&g.dimension_key.length>0&&g.dimension_key.length<=300&&!seen.has(g.dimension_key)&&(g.label===null||typeof g.label==='string'&&g.label.length<=500),'INVALID_OPERATIONAL_GROUP')
  seen.add(g.dimension_key)
  const items=count(g.item_count),incomplete=count(g.incomplete_items),unvalued=count(g.unvalued_items)
  check(items>0&&incomplete<=items&&unvalued<=items,'INVALID_OPERATIONAL_COVERAGE')
  return {key:g.dimension_key,label:g.label,items,incomplete,unvalued,money:Object.fromEntries(moneyKeys.map(k=>[k,decimal(g[k])]))}
 })
 check(groupCount>=groups.length,'INVALID_OPERATIONAL_GROUP_COUNT')
 const loadedItems=groups.reduce((n,g)=>n+g.items,0)
 check(Number.isSafeInteger(loadedItems)&&loadedItems<=overview.items,'INVALID_OPERATIONAL_GROUP_COVERAGE')
 const complete=groupCount===groups.length&&loadedItems===overview.items
 return {overview,groups,groupCount,loadedItems,complete,otherCurrency}
}
export function compareOperationalPeriods(reference,alternative,scope,currency,today){
 check(typeof currency==='string'&&/^[A-Z]{3}$/.test(currency),'INVALID_OPERATIONAL_CURRENCY')
 const validated=validateOperationalComparisonScope(new URLSearchParams(Object.fromEntries(Object.entries(scope).filter(([k])=>k!=='days'))),today)
 const a=normalize(reference,validated.reference_from,validated.reference_to,validated.dimension,currency,today),b=normalize(alternative,validated.alternative_from,validated.alternative_to,validated.dimension,currency,today)
 const x=new Map(a.groups.map(g=>[g.key,g])),y=new Map(b.groups.map(g=>[g.key,g]))
 const keys=[...new Set([...x.keys(),...y.keys()])].sort()
 const groups=keys.map(key=>{
  const r=x.get(key),s=y.get(key),status=r&&s?'both':r?(b.complete?'not_present_alternative':'alternative_not_loaded'):(a.complete?'not_present_reference':'reference_not_loaded')
  const values=Object.fromEntries(moneyKeys.map(k=>[k,compareMoney(r?.money[k]??null,s?.money[k]??null)]))
  return {key,label:s?.label??r?.label??key,reference_label:r?.label??null,alternative_label:s?.label??null,status,reference_items:r?.items??null,alternative_items:s?.items??null,reference_incomplete:r?.incomplete??null,alternative_incomplete:s?.incomplete??null,reference_unvalued:r?.unvalued??null,alternative_unvalued:s?.unvalued??null,values}
 })
 const coverage=r=>({groups:r.groupCount,loaded_groups:r.groups.length,items:r.overview.items,loaded_items:r.loadedItems,complete_groups:r.complete,other_currency_items:r.otherCurrency,complete_inputs:r.overview.items-r.overview.incomplete_items,unvalued_items:r.overview.unvalued_items})
 return {schema_version:1,source:'operational_completion_period_comparison',currency_code:currency,as_of:today,scope:validated,reference_coverage:coverage(a),alternative_coverage:coverage(b),overview:{counts:Object.fromEntries(numberKeys.map(k=>[k,diffCount(a.overview[k],b.overview[k])])),money:Object.fromEntries(moneyKeys.map(k=>[k,compareMoney(a.overview[k],b.overview[k])]))},groups,policies:{scope:'equal_length_disjoint_completed_dispatch_periods_same_company_currency_dimension; current_revised_operational_data',amounts:'arithmetic_on_returned_report_decimals_up_to_eight_places; numeric_JSON_source_precision_not_independently_guaranteed',groups:'no_zero_fill_for_missing_or_truncated_groups; no_exhaustive_group_totals_from_partial_data',contribution:'known_operational_contribution_not_accounting_profit; excludes_unallocated_general_expenses_and_tax_effects',third_party:'not_own_revenue; compare_separately',stock_cash:'current_stock_receivables_cash_not_compared_as_historical_balances',official_ledger_writes:0}}
}
