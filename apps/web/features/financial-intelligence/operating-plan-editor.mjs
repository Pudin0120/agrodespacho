import {ProjectionError} from './projection-ledger.mjs'
import {nextMonth} from './closed-ledger.mjs'
const field=(key,label,type='money',initial='',choices=[])=>Object.freeze({key,label,type,initial,choices:Object.freeze(choices)})
const choice=(key,label,choices)=>field(key,label,'choice',choices[0],choices)
const pct=(key,label)=>field(key,label,'percent','0')
const commonPay=['trade_payables','producer_payables']
const opening=['trade_receivables','trade_payables','producer_payables','transport_payables','tax_payables','other_current_liabilities','other_noncurrent_liabilities']
export const driverCatalog=Object.freeze({
 sales:Object.freeze({label:'Venta prevista',terms:true,fields:Object.freeze([
  field('quantity','Cantidad (hasta 3 decimales)','quantity'),field('unit_price','Precio por unidad'),field('unit_cost','Costo por unidad vendida'),
  choice('revenue_bucket','Tipo de ingreso',['agricultural_sales','commission_revenue','other_operating_revenue']),pct('output_tax_bps','Impuesto de venta (%)')
 ])}),
 purchases:Object.freeze({label:'Compra de inventario',terms:true,fields:Object.freeze([
  field('quantity','Cantidad (hasta 3 decimales)','quantity'),field('unit_cost','Costo por unidad'),
  choice('payable_bucket','Cuenta por pagar',commonPay),pct('recoverable_tax_bps','Impuesto recuperable (%)')
 ])}),
 expenses:Object.freeze({label:'Gasto presupuestado',terms:true,fields:Object.freeze([
  field('amount','Importe antes de impuestos'),choice('expense_bucket','Categoría de gasto',['personnel_expense','administrative_expense','commercial_expense','income_tax_expense','other_expense']),
  choice('payable_bucket','Cuenta por pagar',['trade_payables','transport_payables','tax_payables','other_current_liabilities']),pct('recoverable_tax_bps','Impuesto recuperable (%)')
 ])}),
 opening_settlements:Object.freeze({label:'Cobro o pago del saldo inicial',terms:false,fields:Object.freeze([
  choice('bucket','Cuenta de apertura',opening),field('amount','Importe a liquidar')
 ])})
})
function requireValue(ok,code,detail=null){if(!ok)throw new ProjectionError(code,detail)}
export function parsePercentBps(value){
 requireValue(typeof value==='string'&&/^\d{1,3}(?:\.\d{1,2})?$/.test(value),'INVALID_DRAFT_PERCENT')
 const [w,f='']=value.split('.'),n=Number(w)*100+Number(f.padEnd(2,'0'))
 requireValue(n>=0&&n<=10000,'INVALID_DRAFT_PERCENT')
 return n
}
function lagDays(value){
 requireValue(typeof value==='string'&&/^\d{1,3}$/.test(value),'INVALID_DRAFT_LAG')
 const n=Number(value);requireValue(n<=730,'INVALID_DRAFT_LAG');return n
}
export function createDriverDraft(kind,id,date){
 requireValue(typeof kind==='string'&&Object.hasOwn(driverCatalog,kind),'INVALID_DRIVER_KIND')
 const definition=driverCatalog[kind]
 return {kind,id,date,label:'',values:Object.fromEntries(definition.fields.map(f=>[f.key,f.initial])),terms:definition.terms?[{days:'0',percent:'100'}]:[]}
}
export function buildDraftPlan(org,version,id,months,drafts){
 requireValue(Array.isArray(drafts)&&drafts.length<=240,'OPERATING_PLAN_ROW_LIMIT')
 const plan={id,organization_id:org,classification_version_id:version,months,sales:[],purchases:[],expenses:[],opening_settlements:[]}
 for(const d of drafts){
  requireValue(d&&Object.hasOwn(driverCatalog,d.kind),'INVALID_DRIVER_KIND')
  const definition=driverCatalog[d.kind],row={id:d.id,label:d.label,date:d.date}
  try{
   for(const f of definition.fields){
    const v=d.values?.[f.key]
    requireValue(typeof v==='string'&&v.length>0,'INCOMPLETE_DRIVER_FIELD',f.key)
    if(f.type==='choice')requireValue(f.choices.includes(v),'INVALID_PLAN_BUCKET',f.key)
    row[f.key]=f.type==='percent'?parsePercentBps(v):v
   }
   if(definition.terms){
    requireValue(Array.isArray(d.terms)&&d.terms.length>=1&&d.terms.length<=12,'INVALID_PAYMENT_TERMS')
    row[d.kind==='sales'?'collection_terms':'payment_terms']=d.terms.map(t=>({lag_days:lagDays(t.days),share_bps:parsePercentBps(t.percent)}))
   }
  }catch(e){throw new ProjectionError(e instanceof ProjectionError?e.code:'INVALID_OPERATING_PLAN_ROW',d.id)}
  plan[d.kind].push(row)
 }
 return plan
}
function validDate(v){
 if(typeof v!=='string'||!/^(?!0000)\d{4}-\d{2}-\d{2}$/.test(v))return false
 const d=new Date(v+'T00:00:00Z')
 return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===v
}
// Preserve the original calendar day, clamping only short months, not subsequent ones.
export function repeatMonthlyDates(date,endExclusive){
 requireValue(validDate(date)&&validDate(endExclusive)&&endExclusive.endsWith('-01')&&date<endExclusive,'INVALID_REPEAT_RANGE')
 const day=Number(date.slice(8,10)),out=[]
 let month=nextMonth(date.slice(0,7)+'-01')
 while(month<endExclusive){
  const following=nextMonth(month)
  const last=new Date(Date.parse(following+'T00:00:00Z')-86400000).getUTCDate()
  requireValue(Number.isSafeInteger(last)&&last>=28&&out.length<36,'INVALID_REPEAT_RANGE')
  out.push(month.slice(0,8)+String(Math.min(day,last)).padStart(2,'0'))
  month=following
 }
 return out
}

function percentText(n){
 requireValue(Number.isSafeInteger(n)&&n>=0&&n<=10000,'INVALID_DRAFT_PERCENT')
 return String(Math.floor(n/100))+'.'+String(n%100).padStart(2,'0')
}
export function draftsFromOperatingPlan(plan){
 const drafts=[]
 for(const [kind,definition] of Object.entries(driverCatalog)){
  requireValue(Array.isArray(plan?.[kind]),'INVALID_OPERATING_PLAN_ROW')
  for(const row of plan[kind]){
   const d=createDriverDraft(kind,row.id,row.date)
   d.label=row.label
   for(const f of definition.fields)d.values[f.key]=f.type==='percent'?percentText(row[f.key]):row[f.key]
   if(definition.terms)d.terms=row[kind==='sales'?'collection_terms':'payment_terms'].map(t=>({days:String(t.lag_days),percent:percentText(t.share_bps)}))
   drafts.push(d)
  }
 }
 return drafts
}
