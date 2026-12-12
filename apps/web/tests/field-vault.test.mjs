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

const vaultModule='data:text/javascript;base64,'+Buffer.from(source).toString('base64')
const photoSource=(await readFile(new URL('../public/field/photos.js',import.meta.url),'utf8')).replace("'./vault.js'",JSON.stringify(vaultModule))
const {sealPhoto,openPhoto,photoHash}=await import('data:text/javascript;base64,'+Buffer.from(photoSource).toString('base64'))
test('photo envelope encrypts metadata, rejects substitutions and altered bytes',async()=>{
 Object.defineProperty(globalThis,'crypto',{value:webcrypto,configurable:true})
 const key=await webcrypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt'])
 const wrongKey=await webcrypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt'])
 const bytes=Uint8Array.of(255,216,255,224,0,4,255,217)
 const meta={req:'e1000000-0000-4000-8000-000000000001',organization_id:org,actor_id:actor,dispatch_id:item.dispatch_id,category:'dispatch_photo',status:'draft',captured_on:'2026-12-05',size:bytes.length,sha256:await photoHash(bytes)}
 const record=await sealPhoto(key,{...meta,original_name:'private-name.jpg'},bytes)
 assert.deepEqual(Object.keys(record).sort(),['ciphertext','id','iv'])
 assert.ok(!Buffer.from(record.ciphertext).includes(Buffer.from(org)))
 const opened=await openPhoto(key,record)
 assert.deepEqual(opened.meta,meta)
 assert.deepEqual(opened.bytes,bytes)
 await assert.rejects(()=>openPhoto(wrongKey,record))
 await assert.rejects(()=>openPhoto(key,{...record,id:item.item_id}))
 const corrupted=record.ciphertext.slice(0);new Uint8Array(corrupted)[0]^=1
 await assert.rejects(()=>openPhoto(key,{...record,ciphertext:corrupted}))
 await assert.rejects(()=>sealPhoto(key,{...meta,category:'driver_identity'},bytes))
 await assert.rejects(()=>sealPhoto(key,meta,Uint8Array.of(255,216,255,0,0,4,255,217)))
 const second=await sealPhoto(key,{...meta,status:'attempted'},bytes)
 assert.notDeepEqual(second.iv,record.iv)
 assert.equal((await openPhoto(key,second)).meta.status,'attempted')
})
test('vault change and erasure guards prevent committing when photo storage cannot be checked',async()=>{
 const store=new Map()
 Object.defineProperty(globalThis,'window',{value:{isSecureContext:true},configurable:true})
 Object.defineProperty(globalThis,'crypto',{value:webcrypto,configurable:true})
 Object.defineProperty(globalThis,'navigator',{value:{locks:{request:async(_k,fn)=>fn()}},configurable:true})
 Object.defineProperty(globalThis,'localStorage',{value:{getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)},configurable:true})
 const v=await openVault('another-phrase-test')
 const before=v.raw
 await assert.rejects(()=>saveVault(v,{version:1,snapshot,drafts:[]},async()=>{throw Error('pending photos')}),/pending photos/)
 assert.equal(v.raw,before)
 assert.equal(v.state.snapshot,null)
 await assert.rejects(()=>eraseVault(v,async()=>{throw Error('photo erase failed')}),/photo erase failed/)
 assert.equal(store.size,1)
 await eraseVault(v,async()=>{})
 assert.equal(store.size,0)
})

const {validateDispatchContext,validateDispatchAgainstContext}=await import(vaultModule)
const driver='d2000000-0000-4000-8000-000000000001',vehicle='d2000000-0000-4000-8000-000000000002',dest='d2000000-0000-4000-8000-000000000003',customer='d2000000-0000-4000-8000-000000000004',branch='d2000000-0000-4000-8000-000000000005',lot='d2000000-0000-4000-8000-000000000006',product='d2000000-0000-4000-8000-000000000007',presentation='d2000000-0000-4000-8000-000000000008',sale='d2000000-0000-4000-8000-000000000009'
const commercialContext={version:1,organization_id:org,actor_id:actor,captured_at:snapshot.captured_at,today:'2026-12-05',can_trade:true,branches:[{id:branch,name:'Bodega'}],drivers:[{id:driver,label:'Operador ficticio',revision:'1',party_revision:'2',license_expires_on:'2027-12-05',document_number:'secret'}],vehicles:[{id:vehicle,label:'TEST123',revision:'1',capacity_kg:'500'}],destinations:[{id:dest,label:'Mercado',customer_id:customer,revision:'1',contact_phone:'secret'}],lots:[{id:lot,branch_id:branch,product_id:product,presentation_id:presentation,lot_code:'L-1',product_name:'Papa',presentation_name:'Bulto',unit:'bag',available_qty:'10',available_kg:'500',review_due_on:'2026-12-07'}],sales:[{id:sale,customer_id:customer,product_id:product,presentation_id:presentation,available_qty:'5'}]}
const commercialDraft={branch_id:branch,driver_id:driver,driver_revision:'1',party_revision:'2',vehicle_id:vehicle,vehicle_revision:'1',destination_id:dest,destination_revision:'1',scheduled_date:'2026-12-05',mode:'new',pricing:'fixed',items:[{lot_id:lot,quantity:'2',weight_kg:'100',unit_price:'80000'}]}
test('commercial snapshot allowlist and exact cargo aggregation',()=>{
 const ctx=validateDispatchContext(commercialContext)
 assert.equal(ctx.drivers[0].document_number,undefined)
 assert.equal(ctx.destinations[0].contact_phone,undefined)
 assert.deepEqual(validateDispatchAgainstContext(commercialDraft,ctx),commercialDraft)
 assert.throws(()=>validateDispatchAgainstContext({...commercialDraft,destination_revision:'2'},ctx))
 assert.throws(()=>validateDispatchAgainstContext({...commercialDraft,scheduled_date:'2026-12-08'},ctx))
 assert.throws(()=>validateDispatchAgainstContext(commercialDraft,{...ctx,can_trade:false}))
 assert.throws(()=>validateDispatchAgainstContext({...commercialDraft,items:Array(6).fill(commercialDraft.items[0])},ctx))
 const existing={...commercialDraft,mode:'existing',pricing:null,items:[{lot_id:lot,sale_line_id:sale,quantity:'3',weight_kg:'150'}]}
 assert.deepEqual(validateDispatchAgainstContext(existing,{...ctx,can_trade:false}),existing)
 assert.throws(()=>validateDispatchAgainstContext({...existing,items:Array(2).fill(existing.items[0])},ctx))
})
test('commercial drafts survive encrypted vault reopening and cannot switch scope',async()=>{
 const store=new Map()
 Object.defineProperty(globalThis,'window',{value:{isSecureContext:true},configurable:true})
 Object.defineProperty(globalThis,'crypto',{value:webcrypto,configurable:true})
 Object.defineProperty(globalThis,'navigator',{value:{locks:{request:async(_k,fn)=>fn()}},configurable:true})
 Object.defineProperty(globalThis,'localStorage',{value:{getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)},configurable:true})
 const v=await openVault('commercial-test-only')
 const draft={req:'e2000000-0000-4000-8000-000000000001',status:'attempted',payload:commercialDraft}
 await saveVault(v,{version:1,snapshot,drafts:[],dispatch_context:commercialContext,dispatch_drafts:[draft]})
 const raw=v.raw
 assert.ok(!raw.includes('80000')||!raw.includes('Operador ficticio'))
 const reopened=await openVault('commercial-test-only')
 assert.deepEqual(reopened.state.dispatch_drafts,[draft])
 assert.equal(reopened.state.dispatch_context.drivers[0].document_number,undefined)
 await assert.rejects(()=>saveVault(reopened,{...reopened.state,snapshot:{...snapshot,actor_id:customer}}))
 assert.equal(reopened.raw,raw)
})

const {validateDispatchAgainstQueue,recordFieldReceipt}=await import(vaultModule)
test('pending dispatches consume local planning quantities and weight across requests',()=>{
 const ctx=validateDispatchContext(commercialContext)
 const queued={req:actor,status:'draft',payload:{...commercialDraft,items:[{...commercialDraft.items[0],quantity:'9',weight_kg:'450'}]}}
 assert.throws(()=>validateDispatchAgainstQueue(commercialDraft,ctx,[queued]),/saldo local/)
 assert.deepEqual(validateDispatchAgainstQueue(commercialDraft,ctx,[]),commercialDraft)
 const existing={...commercialDraft,mode:'existing',pricing:null,items:[{lot_id:lot,sale_line_id:sale,quantity:'3',weight_kg:'150'}]}
 assert.throws(()=>validateDispatchAgainstQueue(existing,ctx,[{req:actor,status:'draft',payload:existing}]),/saldo del pedido/)
})
test('receipt journal reconciles exactly once and invalidates catalog',()=>{
 const req='e2000000-0000-4000-8000-000000000001',id='e2000000-0000-4000-8000-000000000002',at='2026-12-05T06:00:00Z'
 const state={version:1,snapshot,drafts:[{req,item_id:item.item_id}],dispatch_context:commercialContext,dispatch_drafts:[{req:actor,status:'attempted',payload:commercialDraft}]}
 const delivered=recordFieldReceipt(state,'delivery',req,id,at)
 assert.equal(delivered.drafts.length,0);assert.equal(delivered.snapshot.items.length,0)
 assert.equal(delivered.receipts.length,1)
 assert.deepEqual(recordFieldReceipt(delivered,'delivery',req,id,at),delivered)
 assert.throws(()=>recordFieldReceipt(delivered,'delivery',req,actor,at))
 const reserved=recordFieldReceipt(delivered,'dispatch',actor,item.dispatch_id,at)
 assert.equal(reserved.dispatch_context,null);assert.equal(reserved.dispatch_drafts.length,0);assert.equal(reserved.receipts.length,2)
 assert.equal(state.drafts.length,1)
})
test('receipt journal stays encrypted and cannot be transferred to another company or actor',async()=>{
 const store=new Map()
 Object.defineProperty(globalThis,'window',{value:{isSecureContext:true},configurable:true})
 Object.defineProperty(globalThis,'crypto',{value:webcrypto,configurable:true})
 Object.defineProperty(globalThis,'navigator',{value:{locks:{request:async(_k,fn)=>fn()}},configurable:true})
 Object.defineProperty(globalThis,'localStorage',{value:{getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)},configurable:true})
 const v=await openVault('receipt-test-only')
 const state=recordFieldReceipt({version:1,snapshot,drafts:[]},'photo',item.item_id,item.dispatch_id,'2026-12-05T06:00:00Z')
 await saveVault(v,state)
 assert.ok(!v.raw.includes(item.dispatch_id))
 const reopened=await openVault('receipt-test-only')
 assert.deepEqual(reopened.state.receipts,state.receipts)
 await assert.rejects(()=>saveVault(reopened,{...reopened.state,snapshot:{...snapshot,actor_id:customer}}),/otra cuenta/)
})

test('scope replacement cannot silently drop previously saved pending operations',async()=>{
 const store=new Map()
 Object.defineProperty(globalThis,'window',{value:{isSecureContext:true},configurable:true})
 Object.defineProperty(globalThis,'crypto',{value:webcrypto,configurable:true})
 Object.defineProperty(globalThis,'navigator',{value:{locks:{request:async(_k,fn)=>fn()}},configurable:true})
 Object.defineProperty(globalThis,'localStorage',{value:{getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)},configurable:true})
 const v=await openVault('scope-replacement-test')
 const draft={req:'e3000000-0000-4000-8000-000000000001',status:'attempted',payload:commercialDraft}
 await saveVault(v,{version:1,snapshot,drafts:[],dispatch_context:commercialContext,dispatch_drafts:[draft]})
 const before=v.raw
 for(const replacement of [null,{...snapshot,actor_id:customer},{...snapshot,organization_id:customer}]){
  await assert.rejects(()=>saveVault(v,{version:1,snapshot:replacement,drafts:[]}),/otra cuenta/)
  assert.equal(v.raw,before)
  assert.deepEqual(v.state.dispatch_drafts,[draft])
 }
 await saveVault(v,recordFieldReceipt(v.state,'dispatch',draft.req,item.dispatch_id))
 assert.equal(v.state.dispatch_drafts.length,0)
 await saveVault(v,{version:1,snapshot:{...snapshot,actor_id:customer},drafts:[]})
 assert.equal(v.state.snapshot.actor_id,customer)
})
