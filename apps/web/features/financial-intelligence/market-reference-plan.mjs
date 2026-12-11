import {ProjectionError} from './projection-ledger.mjs'
import {minorToMoney} from './foundation.mjs'
import {createDriverDraft} from './operating-plan-editor.mjs'
const check=(ok,code)=>{if(!ok)throw new ProjectionError(code)}
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const date=v=>typeof v==='string'&&/^(?!0000)\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T00:00:00Z'))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v
function scaled(v){
 check(typeof v==='string'&&/^\d{1,15}(?:\.\d{1,8})?$/.test(v),'INVALID_MARKET_REFERENCE_PRICE')
 const [w,f='']=v.split('.'),n=BigInt(w)*100000000n+BigInt(f.padEnd(8,'0'))
 check(n>0n,'INVALID_MARKET_REFERENCE_PRICE')
 return n
}
export function normalizeMarketReference(row,org){
 check(row&&row.organization_id===org&&uuid.test(org)&&typeof row.id==='string'&&uuid.test(row.id)&&date(row.price_date)&&['city','market'].includes(row.source_scope),'INVALID_MARKET_REFERENCE')
 for(const k of ['product_code','product_name','market_code','market_name'])check(typeof row[k]==='string'&&row[k].trim().length>0&&row[k].length<=250,'INVALID_MARKET_REFERENCE')
 scaled(row.avg_cop_kg)
 return {organization_id:org,id:row.id,price_date:row.price_date,source_scope:row.source_scope,product_code:row.product_code,product_name:row.product_name,market_code:row.market_code,market_name:row.market_name,avg_cop_kg:row.avg_cop_kg,currency_code:'COP',unit:'kg'}
}
export function deriveMarketPrice(reference,bps){
 check(reference?.currency_code==='COP'&&reference.unit==='kg'&&Number.isSafeInteger(bps)&&bps>=-9000&&bps<=20000,'INVALID_MARKET_PRICE_ADJUSTMENT')
 const n=scaled(reference.avg_cop_kg)*BigInt(10000+bps),den=10000000000n
 const cents=(n+den/2n)/den
 check(cents>0n,'INVALID_MARKET_REFERENCE_PRICE')
 return minorToMoney(cents)
}
export function marketReferenceDraft(reference,{kind,id,planned_date,opening_month,end_month_exclusive,adjustment_bps,currency_code}){
 const ref=normalizeMarketReference(reference,reference?.organization_id)
 check(currency_code==='COP'&&['sales','purchases'].includes(kind)&&uuid.test(id)&&date(planned_date)&&date(opening_month)&&date(end_month_exclusive)&&planned_date>=opening_month&&planned_date<end_month_exclusive&&ref.price_date<=planned_date,'INVALID_MARKET_DRAFT_SCOPE')
 const price=deriveMarketPrice(ref,adjustment_bps)
 const draft=createDriverDraft(kind,id,planned_date)
 // This is a human-editable reference label, not immutable SIPSA provenance.
 // The original observation identity and date are retained within the plan's
 // existing 100-character label field without changing the stored schema.
 draft.label='SIPSA '+ref.id+' '+ref.price_date+' '+ref.avg_cop_kg+' COP/kg '+(adjustment_bps>=0?'+':'')+adjustment_bps+'pb'
 check(draft.label.length<=100,'INVALID_MARKET_REFERENCE_LABEL')
 draft.values[kind==='sales'?'unit_price':'unit_cost']=price
 return draft
}
