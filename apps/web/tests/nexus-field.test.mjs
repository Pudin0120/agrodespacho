import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8')
const {pendingSummary,recordState,loadSummary,photoQuota,fieldMatches,receiptKind,createFieldRenderState,mayEditDraft,validateReconciliation,reconciliationSummary}=await import('data:text/javascript;base64,'+Buffer.from(read('public/field/field-ui.js')).toString('base64'))
test('pending counts distinguish missing photographs from zero',()=>{
 const state={drafts:[{status:'draft'},{status:'attempted'}],dispatch_drafts:[{status:'conflict'}],receipts:[{}]}
 assert.deepEqual(pendingSummary(state,[{status:'draft'}]),{deliveries:2,dispatches:1,photos:1,total:4,receipts:1,attention:2})
 assert.equal(pendingSummary(state,[],true).photos,null)
 assert.equal(pendingSummary(state,[],true).total,null)
 assert.equal(pendingSummary({},[]).total,0)
 assert.equal(recordState('attempted'),'Envío sin confirmar')
})
test('field shell keeps every existing control and navigation clears on lock',()=>{
 const html=read('public/field/index.html'),app=read('public/field/app.js')
 for(const id of ['unlockForm','phrase','workspace','lock','forget','snapshotForm','org','snapshotInfo','items','drafts','photoCapture','photos','commercial','syncCenter','offlineReady','network','status'])assert.ok(html.includes('id="'+id+'"'),id)
 assert.match(html,/id="fieldNav"[^>]*hidden/)
 assert.match(app,/function lock\(\)\{\s*unlockGeneration\+\+;clearFieldNavigation\(\);vault=null/)
 assert.match(app,/validateParts\(item,values\)/)
 assert.match(app,/await persist\(replaceDraft\(d.req,\{\.\.\.d,status:'attempted'\}\)\)/)
 assert.match(app,/action:'reconcile_batch'/)
})
test('offline cache adds only same-origin static presentation assets',()=>{
 const sw=read('public/field/sw.js'),html=read('public/field/index.html')
 assert.match(sw,/agro-field-shell-v11/)
 assert.match(sw,/'\/field\/field-ui.js'/)
 assert.match(sw,/credentials:'omit'/)
 assert.match(sw,/!allowed.has\(u.pathname\)/)
 assert.doesNotMatch(sw,/['"]\/api\//)
 assert.match(html,/default-src 'none'/)
 assert.doesNotMatch(html,/<script[^>]*>[^<]+<\/script>|style="/)
})

test('advisory load capacity uses bounded decimal weights and exposes overload',()=>{
 assert.equal(loadSummary([''],100),null)
 assert.equal(loadSummary(['1.0001'],100),null)
 assert.equal(loadSummary(['10'],'0'),null)
 const excess=loadSummary(['60.001','40.001'],'100');assert.equal(excess.weight,100.002);assert.equal(excess.excess,.002);assert.equal(excess.fill,100);assert.equal(excess.state,'excess')
 assert.equal(loadSummary(['90'],'100').state,'near')
 assert.equal(loadSummary(['100'],'100').state,'full')
})
test('photo quota never reports inaccessible photos as zero',()=>{
 assert.deepEqual(photoQuota(10,false),{count:10,remaining:0})
 assert.equal(photoQuota(0,true),null)
 assert.equal(photoQuota(11,false),null)
})
test('dispatch validation and local identity are preserved',()=>{
 const c=read('public/field/commercial.js'),a=read('public/field/app.js')
 assert.match(c,/validateDispatchAgainstQueue\(/)
 assert.match(c,/await persist\(update\(d.req,\{\.\.\.d,status:'attempted'\}\)\)/)
 assert.match(c,/call\(d,'dispatch_submit'\)/)
 assert.match(a,/generation!==unlockGeneration/)
 assert.match(a,/if\(vault!==opened\|\|generation!==unlockGeneration\)return/)
 assert.match(a,/await addPhoto\(current,dispatch.value,category.value,day.value,bytes\)/)
 assert.match(a,/bytes.fill\(0\)/)
})

test('local list filters match accents and combine terms with exact statuses',()=>{
 assert.equal(fieldMatches({search:'Camión 123 · Boyacá',status:'draft'},'boyaca CAMION','draft'),true)
 assert.equal(fieldMatches({search:'Camión 123',status:'attempted'},'camion','draft'),false)
 assert.equal(fieldMatches({search:'Camión 123',status:'draft'},'camion 456'),false)
 assert.equal(fieldMatches({search:'',status:'draft'},'   '),true)
})

test('local receipt categories preserve the meaning of the server confirmation',()=>{assert.equal(receiptKind('photo'),'Fotografía');assert.equal(receiptKind('dispatch'),'Despacho');assert.equal(receiptKind('unknown'),'Operación')})

test('render state is consumed once and discarded on lock',()=>{
 const state=createFieldRenderState();let value='0.3';state.capture('draft',()=>({value}));value='0.4';state.remember();assert.deepEqual(state.take('draft'),{value:'0.4'});assert.equal(state.take('draft'),undefined);
 state.capture('receiver',()=>({receiver:'transient'}));state.clear();state.remember();assert.equal(state.take('receiver'),undefined);
 assert.equal(mayEditDraft('draft'),true);assert.equal(mayEditDraft('attempted'),false);assert.equal(mayEditDraft('conflict'),false);
})

test('batch reconciliation rejects mismatched responses before local commits',()=>{
 const batch=[{kind:'delivery',req:'a'},{kind:'photo',req:'b'}],valid=id=>id==='confirmed-id';
 assert.throws(()=>validateReconciliation(batch,{ok:true,results:[{kind:'delivery',req:'a',status:'committed',id:'confirmed-id'}]},valid));
 assert.throws(()=>validateReconciliation(batch,{ok:true,results:[{kind:'delivery',req:'a',status:'unknown'},{kind:'photo',req:'wrong',status:'committed',id:'confirmed-id'}]},valid));
 const rows=validateReconciliation(batch,{ok:true,results:[{kind:'delivery',req:'a',status:'unknown'},{kind:'photo',req:'b',status:'committed',id:'confirmed-id'}]},valid);
 assert.deepEqual(reconciliationSummary([rows[0],{...rows[1],cleanup:true},{status:'unchecked'}]),{confirmed:1,unresolved:1,unchecked:1,cleanup:1});
})
