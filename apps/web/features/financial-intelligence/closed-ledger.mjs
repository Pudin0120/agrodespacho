import {moneyToMinor,minorToMoney,reconcileClosedBaseline,taxonomy} from './foundation.mjs'

export const SNAPSHOT_SELECT='organization_id,period_id,month_start,currency_code,closed_by,closed_at,assets::text,liabilities::text,equity::text,cumulative_result::text,monthly_income::text,monthly_cost::text,monthly_expense::text,debit_total::text,credit_total::text,purchase_clearing_balance::text,consignment_clearing_balance::text'
export const JOURNAL_SELECT='organization_id,period_id,currency_code,business_date,line_id,account_id,account_class,normal_side,code,account_name,debit::text,credit::text'
const classes=new Set(Object.values(taxonomy))
const purposes=Object.freeze({customer_ar:'trade_receivables',direct_sales:'agricultural_sales',producer_ap:'producer_payables',producer_advance:'producer_advances',transport_ap:'transport_payables',inventory_asset:'inventory',cost_of_sales:'agricultural_goods_cost',commission_income:'commission_revenue',income_withholding_ap:'tax_payables',ica_withholding_ap:'tax_payables',potato_levy_ap:'tax_payables',sales_vat_ap:'tax_payables',customer_refund_ap:'trade_payables'})
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export class FinancialReadError extends Error{
 constructor(code){super(code);this.name='FinancialReadError';this.code=code}
}
function requireValue(ok,code){if(!ok)throw new FinancialReadError(code)}
export function nextMonth(month){
 requireValue(typeof month==='string'&&/^(?!0000)\d{4}-(0[1-9]|1[0-2])-01$/.test(month),'INVALID_MONTH')
 const y=Number(month.slice(0,4)),m=Number(month.slice(5,7))
 requireValue(y<9999||m<12,'INVALID_MONTH')
 return String(y+(m===12?1:0)).padStart(4,'0')+'-'+String(m===12?1:m+1).padStart(2,'0')+'-01'
}
function validDate(d){
 if(typeof d!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(d))return false
 const parsed=new Date(d+'T00:00:00Z')
 return Number.isFinite(parsed.getTime())&&parsed.toISOString().slice(0,10)===d
}
// Read until an empty page, not a short page: PostgREST may enforce a smaller max_rows.
export async function readAllPages(fetchPage,key,{pageSize=250,maxRows=50000,maxPages=1000}={}){
 requireValue(Number.isSafeInteger(pageSize)&&pageSize>0&&Number.isSafeInteger(maxRows)&&maxRows>=0&&Number.isSafeInteger(maxPages)&&maxPages>0,'INVALID_PAGINATION')
 const out=[];let cursor=null
 for(let page=0;page<maxPages;page++){
  const response=await fetchPage(cursor,pageSize)
  requireValue(response&&!response.error&&Array.isArray(response.data),'SOURCE_UNAVAILABLE')
  if(response.data.length===0)return out
  requireValue(response.data.length<=pageSize&&out.length+response.data.length<=maxRows,'SOURCE_LIMIT_EXCEEDED')
  for(const r of response.data){
   const id=r?.[key]
   requireValue(typeof id==='string'&&id.length>0&&(cursor===null||id>cursor),'UNSTABLE_PAGINATION')
   out.push(r);cursor=id
  }
 }
 throw new FinancialReadError('SOURCE_LIMIT_EXCEEDED')
}
export function aggregateClosedJournal(snapshot,lines){
 requireValue(snapshot&&uuid.test(snapshot.organization_id)&&uuid.test(snapshot.period_id)&&/^[A-Z]{3}$/.test(snapshot.currency_code),'INVALID_SCOPE')
 const end=nextMonth(snapshot.month_start),byAccount=new Map(),seen=new Set()
 for(const line of lines){
  requireValue(line&&line.organization_id===snapshot.organization_id&&line.currency_code===snapshot.currency_code&&uuid.test(line.line_id)&&uuid.test(line.account_id)&&uuid.test(line.period_id)&&validDate(line.business_date)&&line.business_date<end,'JOURNAL_SCOPE_MISMATCH')
  requireValue(!seen.has(line.line_id),'DUPLICATE_JOURNAL_LINE');seen.add(line.line_id)
  requireValue(classes.has(line.account_class)&&['debit','credit'].includes(line.normal_side)&&typeof line.code==='string'&&typeof line.account_name==='string','INVALID_ACCOUNT')
  const inMonth=line.business_date>=snapshot.month_start
  requireValue(inMonth===(line.period_id===snapshot.period_id),'JOURNAL_PERIOD_MISMATCH')
  const d=moneyToMinor(line.debit),c=moneyToMinor(line.credit)
  requireValue((d>0n&&c===0n)||(c>0n&&d===0n),'INVALID_JOURNAL_LINE')
  let a=byAccount.get(line.account_id)
  if(!a){
   a={organization_id:snapshot.organization_id,period_id:snapshot.period_id,currency_code:snapshot.currency_code,account_id:line.account_id,account_class:line.account_class,normal_side:line.normal_side,code:line.code,account_name:line.account_name,cumulative_debit:0n,cumulative_credit:0n,month_debit:0n,month_credit:0n}
   byAccount.set(line.account_id,a)
  }
  requireValue(a.account_class===line.account_class&&a.normal_side===line.normal_side&&a.code===line.code&&a.account_name===line.account_name,'ACCOUNT_METADATA_CHANGED')
  a.cumulative_debit+=d;a.cumulative_credit+=c
  if(inMonth){a.month_debit+=d;a.month_credit+=c}
 }
 return [...byAccount.values()].sort((a,b)=>a.account_id.localeCompare(b.account_id)).map(a=>({...a,cumulative_debit:minorToMoney(a.cumulative_debit),cumulative_credit:minorToMoney(a.cumulative_credit),month_debit:minorToMoney(a.month_debit),month_credit:minorToMoney(a.month_credit)}))
}
export function proposeMappings(org,accounts,rules,cashMaps){
 const known=new Map(accounts.map(a=>[a.account_id,a])),suggestions=new Map()
 function add(r,bucket,evidence){
  requireValue(r&&r.organization_id===org&&uuid.test(r.account_id),'MAPPING_SCOPE_MISMATCH')
  if(!bucket||!known.has(r.account_id))return
  const items=suggestions.get(r.account_id)??[]
  items.push({bucket,evidence});suggestions.set(r.account_id,items)
 }
 for(const r of rules)add(r,Object.hasOwn(purposes,r.purpose)?purposes[r.purpose]:null,'ledger_rule:'+r.purpose)
 for(const r of cashMaps)add(r,'cash','ledger_cash_map')
 const mappings=[],conflicts=[]
 for(const [accountId,items] of suggestions){
  const account=known.get(accountId),buckets=[...new Set(items.map(x=>x.bucket))]
  if(buckets.length!==1||taxonomy[buckets[0]]!==account.account_class){
   conflicts.push({account_id:accountId,candidates:buckets.sort(),evidence:items.map(x=>x.evidence).sort()});continue
  }
  mappings.push({organization_id:org,account_id:accountId,bucket:buckets[0],evidence:[...new Set(items.map(x=>x.evidence))].sort(),review_status:'proposed'})
 }
 return {mappings:mappings.sort((a,b)=>a.account_id.localeCompare(b.account_id)),conflicts:conflicts.sort((a,b)=>a.account_id.localeCompare(b.account_id))}
}
export async function loadClosedBaseline(client,org,period){
 requireValue(uuid.test(org)&&uuid.test(period),'INVALID_SCOPE')
 const snap=await client.from('ledger_close_snapshots').select(SNAPSHOT_SELECT).eq('organization_id',org).eq('period_id',period).maybeSingle()
 requireValue(snap&&!snap.error,'SOURCE_UNAVAILABLE')
 if(!snap.data)return null
 const s=snap.data
 requireValue(s.organization_id===org&&s.period_id===period,'SOURCE_SCOPE_MISMATCH')
 const end=nextMonth(s.month_start)
 const [journal,rules,cashMaps]=await Promise.all([
  readAllPages((cursor,size)=>{let q=client.from('ledger_journal').select(JOURNAL_SELECT).eq('organization_id',org).eq('currency_code',s.currency_code).lt('business_date',end).order('line_id',{ascending:true}).limit(size);if(cursor!==null)q=q.gt('line_id',cursor);return q},'line_id'),
  readAllPages((cursor,size)=>{let q=client.from('ledger_rules').select('organization_id,purpose,account_id').eq('organization_id',org).order('purpose',{ascending:true}).limit(size);if(cursor!==null)q=q.gt('purpose',cursor);return q},'purpose',{maxRows:1000}),
  readAllPages((cursor,size)=>{let q=client.from('ledger_cash_maps').select('organization_id,account_id').eq('organization_id',org).order('account_id',{ascending:true}).limit(size);if(cursor!==null)q=q.gt('account_id',cursor);return q},'account_id',{maxRows:10000})
 ])
 const accounts=aggregateClosedJournal(s,journal)
 const classification=proposeMappings(org,accounts,rules,cashMaps)
 const result=reconcileClosedBaseline(s,accounts,classification.mappings)
 return {reconciliation:result,accounts,classification:{...classification,status:'provisional',projection_ready:false},source_counts:{journal_lines:journal.length,ledger_rules:rules.length,cash_maps:cashMaps.length}}
}
