import {moneyToMinor,minorToMoney} from './foundation.mjs'
import {createDriverDraft,parsePercentBps} from './operating-plan-editor.mjs'
const check=(ok,code)=>{if(!ok)throw Error(code)}
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const day=v=>typeof v==='string'&&/^(?!0000)\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T00:00:00Z'))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v
const own=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k))
const qty=v=>{check(typeof v==='string'&&/^\d{1,15}(\.\d{1,3})?$/.test(v),'INVALID_DISPATCH_QUANTITY');const [w,f='']=v.split('.');return BigInt(w)*1000n+BigInt(f.padEnd(3,'0'))}
const amount=v=>{check(typeof v==='string'&&/^\d{1,22}(\.\d{1,2})?$/.test(v),'INVALID_DISPATCH_MONEY');return moneyToMinor(v)}
const fmtQty=n=>String(n/1000n)+'.'+String(n%1000n).padStart(3,'0')
const fmt=minorToMoney,round=(n,d)=>(n+d/2n)/d
const cap=10n**24n-1n
const bounded=n=>{check(n>=0n&&n<=cap,'DISPATCH_AMOUNT_OVERFLOW');return n}
const lag=v=>{check(typeof v==='string'&&/^\d{1,3}$/.test(v)&&Number(v)<=730,'INVALID_DISPATCH_LAG');return Number(v)}
const plus=(d,n)=>new Date(Date.parse(d+'T00:00:00Z')+86400000*n).toISOString().slice(0,10)
const product=(q,p)=>bounded(round(q*p,1000n))
const tax=(n,r)=>bounded(round(n*BigInt(r),10000n))
export function calculateDispatchTemplate(input,opening,end){
 check(own(input,['label','purchase_date','sale_date','purchased_kg','sold_kg','purchase_price_per_kg','sale_price_per_kg','purchase_tax_percent','sale_tax_percent','purchase_payable','payment_days','collection_days','freight_estimate','unloading_estimate','other_direct_estimate']),'INVALID_DISPATCH_TEMPLATE')
 check(typeof input.label==='string'&&input.label.trim().length>=3&&input.label.trim().length<=70,'INVALID_DISPATCH_LABEL')
 check(day(opening)&&day(end)&&opening<end&&day(input.purchase_date)&&day(input.sale_date)&&input.purchase_date>=opening&&input.sale_date>=input.purchase_date&&input.sale_date<end,'INVALID_DISPATCH_DATES')
 const purchased=qty(input.purchased_kg),sold=qty(input.sold_kg),buy=amount(input.purchase_price_per_kg),sell=amount(input.sale_price_per_kg)
 check(purchased>0n&&sold<=purchased&&buy>0n&&(sold===0n||sell>0n),'INVALID_DISPATCH_QUANTITY_PRICE')
 check(['trade_payables','producer_payables'].includes(input.purchase_payable),'INVALID_DISPATCH_PAYABLE')
 const payment=lag(input.payment_days),collection=lag(input.collection_days),purchaseTax=parsePercentBps(input.purchase_tax_percent),saleTax=parsePercentBps(input.sale_tax_percent)
 const purchase=product(purchased,buy),revenue=product(sold,sell),goods=product(sold,buy)
 check(purchase>0n&&(sold===0n||revenue>0n)&&goods<=purchase,'INVALID_DISPATCH_ROUNDING')
 const freight=amount(input.freight_estimate),unloading=amount(input.unloading_estimate),other=amount(input.other_direct_estimate),logistics=bounded(freight+unloading+other)
 const pTax=tax(purchase,purchaseTax),sTax=tax(revenue,saleTax),payable=bounded(purchase+pTax),receivable=bounded(revenue+sTax)
 const contribution=revenue-goods,after=contribution-logistics
 const purchaseDue=plus(input.purchase_date,payment),saleDue=sold===0n?null:plus(input.sale_date,collection)
 check(day(purchaseDue)&&(saleDue===null||day(saleDue)),'INVALID_DISPATCH_DATES')
 return {label:input.label.trim(),purchased_kg:fmtQty(purchased),sold_kg:fmtQty(sold),remaining_kg:fmtQty(purchased-sold),purchase_price_per_kg:fmt(buy),sale_price_per_kg:fmt(sell),purchase_net:fmt(purchase),purchase_tax:fmt(pTax),purchase_payable:fmt(payable),sale_net:fmt(revenue),sale_tax:fmt(sTax),sale_receivable:fmt(receivable),goods_cost:fmt(goods),remaining_inventory_value:fmt(purchase-goods),goods_contribution:fmt(contribution),freight_estimate:fmt(freight),unloading_estimate:fmt(unloading),other_direct_estimate:fmt(other),logistics_estimate:fmt(logistics),estimated_contribution_after_logistics:fmt(after),purchase_due_date:purchaseDue,sale_due_date:saleDue,purchase_after_horizon:purchaseDue>=end,sale_after_horizon:saleDue!==null&&saleDue>=end,generated_rows:sold===0n?1:2,policies:{inventory:'remaining_kg_retained_as_inventory_not_loss; value_difference_of_individually_rounded_purchase_and_cost_of_sale; no_FIFO_or_lot_creation',logistics:'estimate_only_not_in_generated_rows; enter_explicit_manual_direct_cost_events_after_application; no_overhead_reclassification',scope:'own_merchandise_only; explicit_tax_assumptions; no_real_dispatch_or_ledger_write'}}
}
export function buildDispatchDrafts(input,opening,end,ids){
 const p=calculateDispatchTemplate(input,opening,end)
 check(Array.isArray(ids)&&ids.length===p.generated_rows&&new Set(ids).size===ids.length&&ids.every(id=>typeof id==='string'&&uuid.test(id)),'INVALID_DISPATCH_DRAFT_IDS')
 const purchase=createDriverDraft('purchases',ids[0],input.purchase_date)
 purchase.label=p.label+' | Compra kg'
 purchase.values={quantity:p.purchased_kg,unit_cost:p.purchase_price_per_kg,payable_bucket:input.purchase_payable,recoverable_tax_bps:input.purchase_tax_percent}
 purchase.terms=[{days:input.payment_days,percent:'100'}]
 const drafts=[purchase]
 if(p.generated_rows===2){
  const sale=createDriverDraft('sales',ids[1],input.sale_date)
  sale.label=p.label+' | Venta kg'
  sale.values={quantity:p.sold_kg,unit_price:p.sale_price_per_kg,unit_cost:p.purchase_price_per_kg,revenue_bucket:'agricultural_sales',output_tax_bps:input.sale_tax_percent}
  sale.terms=[{days:input.collection_days,percent:'100'}]
  drafts.push(sale)
 }
 return {preview:p,drafts}
}
