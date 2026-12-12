import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {reviewCoverage} from '../features/design/ecosystem-model.mjs'
const read=p=>readFileSync(new URL('../app/'+p,import.meta.url),'utf8')
test('review coverage distinguishes incomplete, rejected and unknown',()=>{
 assert.deepEqual(reviewCoverage('2','4','1'),{approved:2,total:4,rejected:1,pending:1,percent:50,state:'rejected'})
 assert.equal(reviewCoverage(4,4,0).state,'complete')
 for(const v of [[null,4,0],[2,0,0],[4,4,1],[1.5,4,0],[true,4,0]])assert.equal(reviewCoverage(...v),null)
})
test('market data retain complete query checks and independent source review',()=>{
 assert.match(read('operations/intelligence/page.tsx'),/seriesQ.count!==seriesQ.data\?\.length/)
 assert.match(read('operations/intelligence/page.tsx'),/<MarketTrend key=\{id\+':'\+windowDays\}/)
 const engine=readFileSync(new URL('../features/market-intelligence/engine.mjs',import.meta.url),'utf8')
 const trend=readFileSync(new URL('../features/market-intelligence/market-trend.tsx',import.meta.url),'utf8')
 assert.match(engine,/points\.filter\(p=>p\.gapDays===1\)/)
 assert.match(trend,/p\.gapDays===1\?<g/)
 assert.match(read('operations/sipsa/page.tsx'),/detail.created_by!==user.id/)
 assert.match(read('operations/sipsa-acquisition/page.tsx'),/f.created_by!==user.id/)
})
test('quality and devices retain independent release and authorized editing',()=>{
 assert.match(read('operations/quality/page.tsx'),/admin&&j.inspection_actor!==user.id/)
 assert.match(read('operations/scales/page.tsx'),/admin&&<section[^>]*><h2>Nuevo dispositivo<\/h2><ScaleDeviceForm/)
 assert.match(read('operations/prices/page.tsx'),/canWrite&&company.data/)
 for(const p of ['intelligence','sipsa','sipsa-acquisition','quality','scales','prices'])assert.match(read('operations/'+p+'/page.tsx'),/<EcosystemHero /)
})

test('administration and evidence controls preserve permissions and independent reviews',()=>{
 assert.match(read('admin/page.tsx'),/selectedMember\.user_id!==uid&&\(owner\|\|!\['owner','admin'\].includes\(selectedMember\.role\)\)\?<MemberForm/)
 assert.match(read('admin/setup/page.tsx'),/readiness!.core_ready&&member.role==='owner'&&!confirmed/)
 assert.match(read('admin/health/page.tsx'),/client.rpc\('operational_health',\{org\}\)/)
 assert.match(read('integration/receipts/page.tsx'),/lookupCommandReceipt\(client,org,req\)/)
 assert.match(read('evidence/page.tsx'),/action="evidence.approve" label="Aprobar evidencia" disabled=\{r.created_by===user.id\}/)
 assert.match(read('evidence/ocr/page.tsx'),/selected.created_by===userId\|\|selected.worker_id===userId/)
 assert.match(read('integration/workflow/page.tsx'),/recipient_id',user.id/)
})

test('fiscal workspaces retain explicit boundaries and existing server contracts',()=>{
 for(const p of ['fiscal','preflight','factus-preparation','providers','simulation','simulation/worklist','responses','incidents','external']){
  const source=read('finance/documents/'+p+'/page.tsx')
  assert.match(source,/<EcosystemHero /,p)
  assert.match(source,/<ComplianceBoundary mode=/,p)
 }
 assert.match(read('finance/documents/fiscal/page.tsx'),/r.created_by!==user.id/)
 assert.match(read('finance/documents/preflight/page.tsx'),/source.data.environment==='sandbox'/)
 assert.match(read('finance/documents/simulation/page.tsx'),/queueQ.data.environment==='sandbox'/)
 assert.match(read('operations/rndc-contingencies/page.tsx'),/active.data.created_by!==user.id/)
 assert.match(read('operations/rndc/page.tsx'),/No genera radicados oficiales/)
})

test('enterprise control surfaces preserve source authorization and independent review',()=>{
 for(const p of ['integration/automation','integration/communications','integration/integrity','integration/processes','evidence/attestations','evidence/identity'])assert.match(read(p+'/page.tsx'),/<EcosystemHero /,p)
 assert.match(read('integration/communications/page.tsx'),/mask\(m.recipient_address\)/)
 assert.match(read('integration/communications/page.tsx'),/m.created_by!==user.id/)
 assert.match(read('integration/integrity/page.tsx'),/!j.finding_present&&admin&&j.opened_by!==user.id/)
 assert.match(read('evidence/identity/page.tsx'),/j.created_by!==user.id&&j.worker_id!==user.id/)
 assert.match(read('evidence/attestations/page.tsx'),/a.effective_status==='pending'&&a.signer_id===user.id/)
})

test('inventory migration workspaces retain original operation guards',()=>{
 for(const p of ['admin/imports','admin/opening','operations/opening','operations/transformations','operations/costing','operations/transport-costs'])assert.match(read(p+'/page.tsx'),/<EcosystemHero /,p)
 assert.match(read('admin/imports/page.tsx'),/j.status==='validated'&&<ImportFinalize/)
 assert.match(read('admin/opening/page.tsx'),/cutoff\?<OpeningStage/)
 assert.match(read('operations/costing/page.tsx'),/disabled=\{user.id===c.created_by\}/)
 assert.match(read('operations/transport-costs/page.tsx'),/selected&&\(!single\?/)
})

test('remaining accounting views use ecosystem presentation and preserve transaction guards',()=>{
 for(const p of ['finance/ledger/customer-refunds','finance/ledger/inventory','finance/ledger/sales-tax','finance/legacy','finance/tax','finance/tax/potato'])assert.match(read(p+'/page.tsx'),/<EcosystemHero /,p)
 assert.match(read('finance/legacy/page.tsx'),/j.accounting_status==='posted'&&Number\(j.amount_due\)>0/)
 assert.match(read('finance/ledger/customer-refunds/page.tsx'),/r.created_by===user.id/)
 assert.match(read('finance/tax/page.tsx'),/disabled=\{r.created_by===userId\}/)
 assert.match(read('finance/tax/potato/page.tsx'),/d.created_by!==user.id/)
 assert.match(read('finance/ledger/inventory/page.tsx'),/s.readiness==='ready'&&<SourceVoucher/)
})
