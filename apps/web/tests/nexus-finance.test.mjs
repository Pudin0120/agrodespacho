import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {amountValue,forecastRows,chartSegments,decimalCents,journalComparison,formatFinancialAmount} from '../features/finance/financial-model.mjs'
test('missing monetary data is not converted to zero',()=>{
 for(const v of [null,undefined,'',false,Infinity,'invalid'])assert.equal(amountValue(v),null)
 assert.equal(amountValue('0'),0)
})
test('forecast keeps missing values and signed axis',()=>{
 const rows=forecastRows([{day_value:'2026-12-08',projected_balance:null},{day_value:'2026-12-07',projected_balance:100},{day_value:'2026-12-09',projected_balance:-50}],'projected_balance')
 const g=chartSegments(rows)
 assert.deepEqual(rows.map(r=>r.value),[100,null,-50])
 assert.equal(g.segments.length,2)
 assert.ok(Math.abs(g.zero-100*2/3)<1e-10)
 assert.equal(g.points[2].y,100)
})
test('comparison uses exact decimal cents when representable',()=>{
 assert.equal(decimalCents('1234567890123456.01'),123456789012345601n)
 assert.equal(journalComparison('1234567890123456.01','1234567890123456.02'),'different')
 assert.equal(journalComparison('0.10','0.1'),'equal')
 assert.equal(journalComparison(null,0),'unknown')
 assert.equal(journalComparison('1.001','1.001'),'unknown')
})
test('original financial authorization and mutation contracts remain',()=>{
 const read=p=>readFileSync(new URL('../app/finance/'+p,import.meta.url),'utf8')
 assert.match(read('treasury/page.tsx'),/action="receivable.approve" label="Aprobar cartera" disabled=\{r.created_by===user.id\}/)
 assert.match(read('page.tsx'),/action="transport.approve" label="Aprobar liquidación" disabled=\{user.id===c.calculated_by\}/)
 assert.match(read('producers/page.tsx'),/prefix="producer" own=\{s.created_by===user.id\}/)
 assert.match(read('ledger/page.tsx'),/action="ledger.post" label="Aprobar y contabilizar" disabled=\{selected.created_by===user.id\}/)
 assert.match(read('liquidity/page.tsx'),/client.rpc\('cash_forecast',\{org,horizon\}\)/)
 assert.match(read('liquidity/page.tsx'),/<LiquidityChart days=\{f.days\}/)
})

test('exact monetary cards retain cents and distinguish absent values',()=>{
 assert.equal(formatFinancialAmount(null,'COP'),'—')
 assert.equal(formatFinancialAmount('1234567890123456.01','USD','en-US'),'$1,234,567,890,123,456.01')
 assert.equal(formatFinancialAmount('-0.01','USD','en-US'),'-$0.01')
 assert.equal(formatFinancialAmount('0','USD','en-US'),'$0.00')
})
test('financial extension retains independent review and no fiscal emission',()=>{
 const read=p=>readFileSync(new URL('../app/finance/'+p,import.meta.url),'utf8')
 assert.match(read('reconciliation/page.tsx'),/g.created_by===user.id\?<p>/)
 assert.match(read('tax/obligations/page.tsx'),/disabled=\{review.created_by===userId\}/)
 assert.match(read('ledger/closing/page.tsx'),/action="ledger.close"/)
 assert.match(read('documents/page.tsx'),/No hay firma, transmisión ni validación externa/)
 assert.match(read('documents/page.tsx'),/action="document.queue.cancel"/)
})

test('financial display supports exact PostgreSQL numeric(24,2) and larger aggregates',()=>{assert.equal(decimalCents('9999999999999999999999.99'),999999999999999999999999n);assert.equal(formatFinancialAmount('9999999999999999999999.99','USD','en-US'),'$9,999,999,999,999,999,999,999.99');assert.equal(decimalCents('-90071992547409.92'),-9007199254740992n);assert.equal(decimalCents(-90071992547409.92),null)})
