import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8')
const {pendingSummary,recordState}=await import('data:text/javascript;base64,'+Buffer.from(read('public/field/field-ui.js')).toString('base64'))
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
 assert.match(app,/function lock\(\)\{\s*clearFieldNavigation\(\);vault=null/)
 assert.match(app,/validateParts\(item,values\)/)
 assert.match(app,/await persist\(replaceDraft\(d.req,\{\.\.\.d,status:'attempted'\}\)\)/)
 assert.match(app,/action:'reconcile_batch'/)
})
test('offline cache adds only same-origin static presentation assets',()=>{
 const sw=read('public/field/sw.js'),html=read('public/field/index.html')
 assert.match(sw,/agro-field-shell-v6/)
 assert.match(sw,/'\/field\/field-ui.js'/)
 assert.match(sw,/credentials:'omit'/)
 assert.match(sw,/!allowed.has\(u.pathname\)/)
 assert.doesNotMatch(sw,/['"]\/api\//)
 assert.match(html,/default-src 'none'/)
 assert.doesNotMatch(html,/<script[^>]*>[^<]+<\/script>|style="/)
})
