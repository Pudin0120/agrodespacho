import {moneyToMinor,minorToMoney} from './foundation.mjs'
import {compileProjectedEvent} from './projection-ledger.mjs'
const check=(ok,code)=>{if(!ok)throw Error(code)}
const day=v=>typeof v==='string'&&/^(?!0000)\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T00:00:00Z'))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v
const amount=(v)=>{check(typeof v==='string'&&/^\d{1,22}(\.\d{1,2})?$/.test(v),'INVALID_DIRECT_COST_AMOUNT');return moneyToMinor(v)}
const cap=10n**24n-1n
export function buildDirectCostEvent(input,opening,end,existing,id){
 check(input&&typeof input.label==='string'&&input.label.trim().length>=3&&input.label.trim().length<=120&&day(input.date)&&day(opening)&&day(end)&&input.date>=opening&&input.date<end,'INVALID_DIRECT_COST_SCOPE')
 check(['direct_logistics_cost','other_direct_cost','inventory_loss_cost'].includes(input.bucket),'INVALID_DIRECT_COST_BUCKET')
 check(Array.isArray(existing)&&existing.length<2000&&typeof id==='string'&&!existing.some(e=>typeof e?.id==='string'&&e.id.toLowerCase()===id.toLowerCase()),'DIRECT_COST_EVENT_LIMIT')
 const net=amount(input.net),tax=amount(input.tax)
 check(net>0n&&net+tax<=cap,'INVALID_DIRECT_COST_AMOUNT')
 const loss=input.bucket==='inventory_loss_cost'
 check(loss?input.counterpart==='inventory'&&tax===0n:['cash','trade_payables','transport_payables','other_current_liabilities'].includes(input.counterpart),'INVALID_DIRECT_COST_COUNTERPART')
 const lines=[{bucket:input.bucket,debit:minorToMoney(net),credit:'0.00'}]
 if(tax>0n)lines.push({bucket:'tax_receivables',debit:minorToMoney(tax),credit:'0.00'})
 lines.push({bucket:input.counterpart,debit:'0.00',credit:minorToMoney(net+tax)})
 // Generated source sequences are <= 2000; reserve the manual range
 // so re-generating the linked plan cannot collide with this event.
 const sequence=1+existing.filter(e=>e.business_date===input.date).reduce((n,e)=>Math.max(n,e.sequence),9999)
 check(sequence<=1000000,'DIRECT_COST_SEQUENCE_LIMIT')
 const event={id,business_date:input.date,sequence,kind:'manual',description:input.label.trim(),payload:{lines,cash_flow:input.counterpart==='cash'?'operating':'none'}}
 compileProjectedEvent(event)
 return event
}
