import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {filterRecords,partitionRecords} from '../features/operations/record-filter.mjs'
const records=[{id:'a',search:'CAMIÓN 123 Tunja',status:'in_transit',statusLabel:'En tránsito'},{id:'b',search:'Compra 123 Bogotá',status:'closed',statusLabel:'Cerrada'}]
test('local filtering is accent insensitive and supports multiple words',()=>{
 assert.deepEqual(filterRecords(records,'camion tunja').map(r=>r.id),['a'])
 assert.deepEqual(filterRecords(records,'transito').map(r=>r.id),['a'])
 assert.deepEqual(filterRecords(records,'123','closed').map(r=>r.id),['b'])
 assert.equal(filterRecords(records,'no coincide').length,0)
 assert.equal(records.length,2)
})
test('commercial UI preserves existing commands and membership checks',()=>{
 const page=readFileSync(new URL('../app/operations/page.tsx',import.meta.url),'utf8')
 const forms=readFileSync(new URL('../features/operations/forms.tsx',import.meta.url),'utf8')
 assert.match(page,/\.eq\('user_id',user.id\)\.eq\('active',true\)/)
 const dossier=readFileSync(new URL('../features/operations/order-dossier.tsx',import.meta.url),'utf8')
 assert.match(page,/canTrade=\{trade\} canDispatch=\{logistics\} canReceive=\{receive\}/)
 assert.match(dossier,/canTrade&&order\.status==='open'&&lines\.length>0&&!unknown/)
 assert.match(dossier,/action=\{kind\+'\.close'\}/)
 assert.match(dossier,/action=\{kind\+'\.cancel'\}/)
 assert.match(page,/logistics&&selected\.status==='reserved'/)
 assert.match(page,/action="dispatch.depart"/)
 assert.match(page,/<RecordExplorer/)
 assert.match(forms,/action=\{kind\+'\.create'\}/)
 assert.match(forms,/unit_price:pricing==='fixed'\?l\.price:null/)
 assert.match(forms,/pricing!=='fixed'\|\|priceValid\(l\.price\)/)
 assert.match(forms,/p\.product_id===l\.product/)
 assert.match(page,/orderLines\.count!==commercialLines\.length/)
 assert.match(page,/!!orderParty&&!orderPartyResult\.data/)
 assert.match(page,/!!commercialOrder\?\.branch_id&&!orderBranchResult\.data/)
 assert.match(page,/p\.id===l\.presentation_id&&p\.product_id===l\.product_id/)
})

test('linked records stay visible without appearing twice in local pagination',()=>{
 const {pinned,matches}=partitionRecords(records,'bogota','closed',['a','not-loaded','a'])
 assert.deepEqual(pinned.map(r=>r.id),['a'])
 assert.deepEqual(matches.map(r=>r.id),['b'])
 assert.deepEqual(partitionRecords(records,'camion','closed',['a']).matches,[])
 assert.equal(records.length,2)
})
