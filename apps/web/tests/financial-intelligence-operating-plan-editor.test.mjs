import test from 'node:test'
import assert from 'node:assert/strict'
import {driverCatalog,createDriverDraft,buildDraftPlan,parsePercentBps,repeatMonthlyDates,draftsFromOperatingPlan} from '../features/financial-intelligence/operating-plan-editor.mjs'
const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0')
test('percentage values convert to exact integer basis points without float parsing',()=>{
 assert.equal(parsePercentBps('19.05'),1905);assert.equal(parsePercentBps('0.01'),1);assert.equal(parsePercentBps('100.00'),10000)
 for(const s of ['100.01','1.001','-1','1e2','19,5',''])assert.throws(()=>parsePercentBps(s),e=>e.code==='INVALID_DRAFT_PERCENT')
})
test('draft schema maps only domain input fields and transforms terms and rates',()=>{
 const d=createDriverDraft('sales',id(4),'2026-12-01');d.label='Papa';d.values={...d.values,quantity:'5.250',unit_price:'15000',unit_cost:'10000',output_tax_bps:'19.50',extraneous:'ignored'}
 d.terms=[{days:'0',percent:'50.00'},{days:'30',percent:'50'}]
 const p=buildDraftPlan(id(1),id(2),id(3),12,[d])
 assert.deepEqual(p.sales[0],{id:id(4),date:'2026-12-01',label:'Papa',quantity:'5.250',unit_price:'15000',unit_cost:'10000',revenue_bucket:'agricultural_sales',output_tax_bps:1950,collection_terms:[{lag_days:0,share_bps:5000},{lag_days:30,share_bps:5000}]})
 assert.equal(p.purchases.length,0)
})
test('incomplete drivers identify the specific editable row',()=>{
 const d=createDriverDraft('purchases',id(5),'2026-12-01')
 assert.throws(()=>buildDraftPlan(id(1),id(2),id(3),12,[d]),e=>e.code==='INCOMPLETE_DRIVER_FIELD'&&e.detail===d.id)
})
test('month repetition preserves original date and handles leap February',()=>{
 assert.deepEqual(repeatMonthlyDates('2028-01-31','2028-05-01'),['2028-02-29','2028-03-31','2028-04-30'])
 assert.deepEqual(repeatMonthlyDates('2026-12-30','2027-04-01'),['2027-01-30','2027-02-28','2027-03-30'])
 assert.deepEqual(repeatMonthlyDates('2026-12-15','2027-01-01'),[])
 assert.throws(()=>repeatMonthlyDates('2026-02-30','2027-01-01'),e=>e.code==='INVALID_REPEAT_RANGE')
})
test('opening settlements do not get automatic maturity terms',()=>{
 const d=createDriverDraft('opening_settlements',id(4),'2026-12-01');d.label='Cartera inicial';d.values.amount='100'
 const p=buildDraftPlan(id(1),id(2),id(3),12,[d]);assert.equal(driverCatalog.opening_settlements.terms,false);assert.deepEqual(p.opening_settlements[0],{id:id(4),date:'2026-12-01',label:'Cartera inicial',bucket:'trade_receivables',amount:'100'})
})

test('persisted assumptions hydrate the editor without changing amounts, dates or terms',()=>{
 const d=createDriverDraft('sales',id(4),'2026-12-01');d.label='Papa';d.values={...d.values,quantity:'5.250',unit_price:'15000.10',unit_cost:'10000',output_tax_bps:'19.50'}
 d.terms=[{days:'0',percent:'50.00'},{days:'30',percent:'50'}]
 const plan=buildDraftPlan(id(1),id(2),id(3),12,[d])
 assert.deepEqual(buildDraftPlan(id(1),id(2),id(3),12,draftsFromOperatingPlan(plan)),plan)
})
