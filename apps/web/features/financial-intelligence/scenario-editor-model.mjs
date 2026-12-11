import {compileProjectedEvent,ProjectionError} from './projection-ledger.mjs'
import {taxonomy} from './foundation.mjs'
import {nextMonth} from './closed-ledger.mjs'
const field=(key,label,type='money',choices=[],initial=undefined)=>Object.freeze({key,label,type,choices:Object.freeze(choices),initial:initial??(type==='money'?'0':choices[0]??'')})
const money=(key,label,initial='0')=>field(key,label,'money',[],initial)
const select=(key,label,choices,initial)=>field(key,label,'select',choices,initial)
const amount=()=>money('amount','Importe','')
const net=()=>money('net_amount','Valor antes de impuestos','')
const recover=()=>money('recoverable_tax','Impuesto recuperable')
const debt=()=>select('debt_bucket','Tipo de deuda',['short_term_debt','long_term_debt'])
const asset=()=>select('asset_bucket','Activo',['property_plant_equipment','intangible_assets'])
const flows=['operating','investing','financing']
const entries=[
 ['sale','Venta o comisión',[select('revenue_bucket','Ingreso',['agricultural_sales','commission_revenue','other_operating_revenue']),select('payment_bucket','Cobro',['cash','trade_receivables']),net(),money('output_tax','Impuesto generado')]],
 ['collection','Recaudo de cartera',[amount()]],
 ['inventory_purchase','Compra de inventario',[select('payment_bucket','Contrapartida',['cash','trade_payables','producer_payables']),net(),recover()]],
 ['cost_of_sale','Reconocimiento del costo de venta',[amount()]],
 ['expense','Gasto',[select('expense_bucket','Gasto',['personnel_expense','administrative_expense','commercial_expense','finance_expense','income_tax_expense','other_expense']),select('payment_bucket','Contrapartida',['cash','trade_payables','transport_payables','tax_payables','other_current_liabilities']),net(),recover(),select('cash_flow','Flujo de efectivo',['operating','financing'])]],
 ['liability_payment','Pago de obligación',[select('liability_bucket','Obligación',['trade_payables','producer_payables','transport_payables','tax_payables','other_current_liabilities','other_noncurrent_liabilities']),amount(),select('cash_flow','Flujo de efectivo',flows)]],
 ['loan_draw','Desembolso de préstamo',[debt(),amount()]],
 ['loan_repayment','Amortización de préstamo',[debt(),money('principal','Capital'),money('interest','Intereses'),select('interest_cash_flow','Flujo de intereses',['operating','financing'])]],
 ['capex','Adquisición de activo fijo',[asset(),select('payment_bucket','Contrapartida',['cash','trade_payables','other_noncurrent_liabilities']),net(),recover()]],
 ['depreciation','Depreciación o amortización',[asset(),amount()]],
 ['capital_contribution','Aporte de capital',[amount()]],
 ['dividend','Distribución de dividendos',[amount()]],
 ['debt_reclassification','Traslado de deuda a corto plazo',[amount()]],
 ['manual','Ajuste manual de partida doble',[select('cash_flow','Flujo de efectivo',['none',...flows])]]
]
export const eventCatalog=Object.freeze(Object.fromEntries(entries.map(([kind,label,fields])=>[kind,Object.freeze({label,fields:Object.freeze(fields)})])))
export const allBuckets=Object.freeze(Object.keys(taxonomy))
export function defaultEventPayload(kind){
 if(!Object.hasOwn(eventCatalog,kind))throw new ProjectionError('UNSUPPORTED_PROJECTED_EVENT')
 const p=Object.fromEntries(eventCatalog[kind].fields.map(f=>[f.key,f.initial]))
 if(kind==='manual')p.lines=[{bucket:'cash',debit:'',credit:'0'},{bucket:'contributed_capital',debit:'0',credit:''}]
 return p
}
export function allowedChoices(kind,field,payload){
 if(kind==='expense'&&field.key==='cash_flow'&&payload.expense_bucket!=='finance_expense')return ['operating']
 return field.choices
}
export function horizonEnd(startMonth,months){
 if(typeof startMonth!=='string'||!Number.isSafeInteger(months)||months<1||months>36)throw new ProjectionError('INVALID_PROJECTION_HORIZON')
 let date=startMonth
 for(let i=0;i<months;i++)date=nextMonth(date)
 return date
}
export function validateEditorEvents(events,startMonth,months){
 const end=horizonEnd(startMonth,months)
 if(!Array.isArray(events)||events.length>2000)return [{id:null,code:'INVALID_SCENARIO'}]
 const errors=[],ids=new Set(),orders=new Set()
 for(const e of events){
  try{
   const v=compileProjectedEvent(e)
   if(v.business_date<startMonth||v.business_date>=end)throw new ProjectionError('EVENT_OUTSIDE_PROJECTION_HORIZON')
   const key=v.business_date+':'+v.sequence
   if(ids.has(v.id))throw new ProjectionError('DUPLICATE_PROJECTED_EVENT')
   if(orders.has(key))throw new ProjectionError('DUPLICATE_PROJECTED_SEQUENCE')
   ids.add(v.id);orders.add(key)
  }catch(error){errors.push({id:typeof e?.id==='string'?e.id:null,code:error instanceof ProjectionError?error.code:'INVALID_PROJECTED_EVENT'})}
 }
 return errors
}

 // Merge a regenerated source atomically. Never change independent movements
 // or replace the active plan when the combined journal fails validation.
export function mergeGeneratedEvents(existing,generatedIds,generated,opening,months){
 if(!Array.isArray(existing)||!Array.isArray(generated)||!(generatedIds instanceof Set))throw new ProjectionError('INVALID_SCENARIO')
 const protectedIds=new Set([...generatedIds].map(id=>String(id).toLowerCase()))
 const independent=existing.filter(e=>!protectedIds.has(String(e?.id).toLowerCase()))
 const next=[...independent,...generated]
 const errors=validateEditorEvents(next,opening,months)
 if(errors.length)throw new ProjectionError(errors[0].code,errors[0].id)
 return next
}
