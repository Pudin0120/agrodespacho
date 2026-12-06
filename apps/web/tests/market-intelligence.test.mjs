import test from 'node:test'
import assert from 'node:assert/strict'
import {analyzeSeries,scenario} from '../features/market-intelligence/engine.mjs'
const rows=(values)=>values.map((v,i)=>({date:new Date(Date.UTC(2026,0,1+i)).toISOString().slice(0,10),price:String(v)}))
test('chronological benchmarks use only previous observations and a shared test set',()=>{
 const r=analyzeSeries(rows(Array.from({length:30},(_,i)=>1000+i*10)))
 assert.equal(r.summary.count,30)
 assert.equal(r.summary.dayCoverage,1)
 assert.equal(r.points[6].ma7,1030)
 assert.equal(r.points[7].changePct,(1070/1060-1)*100)
 assert.deepEqual(r.metrics.map(m=>m.count),[23,23,23])
 assert.deepEqual(r.metrics.map(m=>m.mae),[10,40,40])
 assert.equal(r.predictions[0].naive,1060)
 assert.equal(r.predictions[0].actual,1070)
 assert.deepEqual(r.forecast,{date:'2026-01-31',naive:1290,mean7:1260,median7:1260})
 const changed=analyzeSeries(rows([...Array.from({length:7},(_,i)=>1000+i*10),5000,...Array(22).fill(1200)]))
 assert.equal(changed.predictions[0].naive,r.predictions[0].naive)
 assert.equal(changed.predictions[0].mean7,r.predictions[0].mean7)
 assert.equal(changed.points[7].anomaly,true)
})
test('missing dates are neither filled nor scored as consecutive predictions',()=>{
 const r=analyzeSeries(rows(Array.from({length:30},(_,i)=>1000+i*10)).filter((_,i)=>i%2===0))
 assert.equal(r.summary.count,15);assert.equal(r.summary.maxGap,2);assert.equal(r.summary.dailyReturnCount,0);assert.equal(r.summary.dailyVolatilityPct,null)
 assert.equal(r.forecast,null);assert.equal(r.metrics[0].count,0)
 assert.equal(analyzeSeries(rows(Array(30).fill(1000))).points[7].anomaly,null)
 assert.equal(analyzeSeries([]).summary.latest,null)
})
test('rejects duplicate dates, impossible dates, invalid prices and oversized histories',()=>{
 for(const v of [[{date:'2026-02-30',price:'1000'}],[{date:'2026-01-01',price:'0'}],[{date:'2026-01-01',price:'1e3'}],[{date:'2026-01-01',price:'1000'},{date:'2026-01-01',price:'1001'}],rows(Array(367).fill(1000))])assert.throws(()=>analyzeSeries(v))
})
const p={loadedKg:'1000',soldKg:'900',buyPrice:'1000',sellPrice:'1500',freight:'100000',unloading:'50000',other:'0',salesFeePct:'2'}
test('exact contribution and upward-rounded break-even including loss and fees',()=>{
 const r=scenario(p)
 assert.deepEqual(r,{purchase:'1000000.00',gross:'1350000.00',commission:'27000.00',totalCost:'1150000.00',net:'173000.00',breakEven:'1303.8549',lossKg:'100.000',marginPct:'12.81'})
 assert.equal(scenario({...p,sellPrice:r.breakEven}).net,'0.02')
 assert.equal(scenario({...p,sellPrice:'1303.8548'}).net,'-0.07')
})
test('zero sales, precise decimal inputs and bounds',()=>{
 assert.equal(scenario({...p,soldKg:'0'}).net,'-1150000.00')
 assert.equal(scenario({...p,soldKg:'0'}).breakEven,null)
 const r=scenario({loadedKg:'1.001',soldKg:'1.001',buyPrice:'1000.0001',sellPrice:'1000.0101',freight:'0',unloading:'0',other:'0',salesFeePct:'0'})
 assert.equal(r.net,'0.01')
 for(const patch of [{soldKg:'1001'},{loadedKg:'0'},{salesFeePct:'100'},{buyPrice:'1e3'},{freight:'-1'},{soldKg:'1.0001'}])assert.throws(()=>scenario({...p,...patch}))
})
