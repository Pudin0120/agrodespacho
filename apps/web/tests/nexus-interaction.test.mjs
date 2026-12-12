import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {filterTableRows,createTableSearch,scrollState,tableScrollTarget} from '../features/design/interaction-model.mjs'
const rows=[{id:1,search:'Camión Tunja'},{id:2,search:'Compra Bogotá'},{id:3,search:'PAPA Tunja'}]
test('search remains bounded to authorized loaded rows',()=>{
 assert.deepEqual(filterTableRows(rows,'camion tunja').map(x=>x.id),[1])
 assert.deepEqual(filterTableRows(rows,'TUNJA').map(x=>x.id),[1,3])
 assert.deepEqual(filterTableRows(rows,'bogota').map(x=>x.id),[2])
 assert.deepEqual(filterTableRows(rows,'not loaded'),[])
 assert.equal(rows.length,3)
})
test('horizontal navigation detects both edges',()=>{
 assert.deepEqual(scrollState(0,100,100),{overflow:false,back:false,forward:false})
 assert.deepEqual(scrollState(0,100,200),{overflow:true,back:false,forward:true})
 assert.deepEqual(scrollState(50,100,200),{overflow:true,back:true,forward:true})
 assert.deepEqual(scrollState(100,100,200),{overflow:true,back:true,forward:false})
})
test('shared command preserves the original request on retry and native validation',()=>{
 const form=readFileSync(new URL('../lib/mutation-form.tsx',import.meta.url),'utf8')
 assert.match(form,/execute\(current.org,current.key,current.action,current.payload\)/)
 assert.match(form,/locked.current\|\|disabled\|\|uncertain/)
 assert.match(form,/pending.current=\{key,payload,org,action\}/)
 assert.match(form,/onInvalidCapture/)
 assert.match(form,/org:receipt.org,req:receipt.key/)
 assert.doesNotMatch(form,/localStorage|sessionStorage|noValidate/)
})
test('table migration preserves inventory and ledger query limits',()=>{
 const read=p=>readFileSync(new URL('../app/'+p,import.meta.url),'utf8')
 assert.match(read('operations/page.tsx'),/<NexusDataTable key=\{[^}]+\} label="Existencias por lote"/)
 assert.match(read('operations/warehouse/page.tsx'),/\.range\(\(page-1\)\*size,page\*size-1\)/)
 assert.match(read('finance/ledger/page.tsx'),/\.range\(\(page-1\)\*size,page\*size-1\)/)
 assert.match(read('finance/ledger/page.tsx'),/action="ledger.post"/)
})

test('additional report tables preserve original RPC and catalog command controls',()=>{
 const read=p=>readFileSync(new URL('../app/'+p,import.meta.url),'utf8')
 assert.match(read('analytics/page.tsx'),/client.rpc\('bi_report',\{org,from_day:from,to_day:to,dimension,horizon\}\)/)
 assert.match(read('finance/liquidity/page.tsx'),/client.rpc\('cash_forecast',\{org,horizon\}\)/)
 assert.match(read('operations/catalog/page.tsx'),/<NexusDataTable label="Catálogo de vehículos" searchable=\{false\}/)
 assert.match(read('operations/catalog/page.tsx'),/<VehicleEditForm key=\{v.revision\}/)
 assert.match(read('operations/catalog/page.tsx'),/action="presentation.status"/)
})

test('keyboard table navigation clamps to bounds and ignores unrelated keys',()=>{
 assert.equal(tableScrollTarget('Home',120,100,300),0)
 assert.equal(tableScrollTarget('End',0,100,300),200)
 assert.equal(tableScrollTarget('ArrowRight',190,100,300),200)
 assert.equal(tableScrollTarget('ArrowLeft',5,100,300),0)
 assert.equal(tableScrollTarget('ArrowDown',0,100,300),null)
 assert.equal(tableScrollTarget('End',0,NaN,300),null)
 const source=readFileSync(new URL('../features/design/nexus-data-table.tsx',import.meta.url),'utf8')
 assert.match(source,/e.target!==e.currentTarget/)
 assert.match(source,/data-wrap=\{wrap\}/)
})
test('view refresh failures do not turn confirmed commands into uncertain retries',()=>{
 const source=readFileSync(new URL('../lib/mutation-form.tsx',import.meta.url),'utf8')
 assert.match(source,/pending.current=null;setUncertain\(false\);setNotice\(\{ok:true/)
 assert.match(source,/try\{router.refresh\(\)\}catch\{setRefreshWarning\(true\)\}/)
 assert.match(source,/refreshWarning&&notice\?\.ok/)
})

test('final table integration preserves authorized mapping controls and provision confirmation',()=>{
 const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8')
 assert.match(read('app/operations/sipsa/page.tsx'),/<NexusDataTable label="Comparación de referencias SIPSA" searchable=\{false\}/)
 assert.match(read('app/operations/sipsa/page.tsx'),/<MappingForm org=\{org\} row=\{r\}/)
 assert.match(read('app/provision/page.tsx'),/company_provisioning_status/)
 assert.match(read('app/provision/page.tsx'),/<AuthShell /)
 assert.match(read('features/admin/provision-form.tsx'),/pending.current=null;setUncertain\(false\);setConfirmed\(r.id\);try\{router.replace/)
 assert.match(read('features/admin/provision-form.tsx'),/if\(confirmed\)return/)
})

test('search index retains original rows and is rebuilt for the supplied dataset',()=>{
 const first=createTableSearch(rows),other=createTableSearch([{id:9,search:'Otro catálogo'}])
 assert.equal(first('')[0],rows[0])
 assert.deepEqual(first('camión tunja').map(r=>r.id),[1])
 assert.deepEqual(first('bogota').map(r=>r.id),[2])
 assert.deepEqual(other('camion'),[])
 assert.equal(first(''),rows)
})
