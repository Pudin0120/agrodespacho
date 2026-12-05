import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {webcrypto} from 'node:crypto'
const source=await readFile(new URL('../public/field/vault.js',import.meta.url),'utf8')
const {milli,validateParts,validateSnapshot,openVault,saveVault,eraseVault}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'))
const org='b1000000-0000-4000-8000-000000000001',actor='a1000000-0000-4000-8000-000000000001',item={item_id:'c1000000-0000-4000-8000-000000000001',dispatch_id:'d1000000-0000-4000-8000-000000000001',quantity:'100.000',unit:'bag',stop_number:1,scheduled_date:'2026-12-05'}
const snapshot={version:1,organization_id:org,actor_id:actor,captured_at:'2026-12-05T05:20:00Z',items:[item]}
test('integer thousandths and exact quantity conservation',()=>{
 assert.equal(milli('0.001'),1)
 assert.equal(milli('999999999.999'),999999999999)
 assert.throws(()=>milli('1e3'))
 assert.throws(()=>milli('1,000'))
 validateParts(item,['98','1','1'])
 assert.throws(()=>validateParts(item,['98','0','1']))
 assert.throws(()=>validateParts(item,['99.5','0.5','0']))
 validateParts({...item,unit:'kg',quantity:'0.300'},['0.1','0.2','0'])
})
test('projection allowlist, duplicate items and invalid unit',()=>{
 const s=validateSnapshot({...snapshot,items:[{...item,receiver_name:'private'}],password:'private'})
 assert.equal(s.password,undefined)
 assert.equal(s.items[0].receiver_name,undefined)
 assert.throws(()=>validateSnapshot({...snapshot,items:[item,item]}))
 assert.throws(()=>validateSnapshot({...snapshot,items:[{...item,unit:'other'}]}))
})
test('ciphertext roundtrip, wrong phrase and stale tab',async()=>{
 const store=new Map()
 Object.defineProperty(globalThis,'window',{value:{isSecureContext:true},configurable:true})
 Object.defineProperty(globalThis,'crypto',{value:webcrypto,configurable:true})
 Object.defineProperty(globalThis,'navigator',{value:{locks:{request:async(_k,fn)=>fn()}},configurable:true})
 Object.defineProperty(globalThis,'localStorage',{value:{getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)},configurable:true})
 const a=await openVault('phrase-for-test-only')
 await saveVault(a,{version:1,snapshot,drafts:[]})
 const raw=[...store.values()][0]
 assert.ok(!raw.includes(org)&&!raw.includes(actor))
 await assert.rejects(()=>openVault('incorrect-phrase'))
 const b=await openVault('phrase-for-test-only')
 assert.deepEqual(b.state.snapshot,snapshot)
 await saveVault(a,{version:1,snapshot:null,drafts:[]})
 await assert.rejects(()=>saveVault(b,b.state),/otra pestaña/)
 await eraseVault(a)
 assert.equal(store.size,0)
})
