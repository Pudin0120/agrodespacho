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
 assert.match(read('operations/intelligence/page.tsx'),/r.gapDays===1/)
 assert.match(read('operations/sipsa/page.tsx'),/detail.created_by!==user.id/)
 assert.match(read('operations/sipsa-acquisition/page.tsx'),/f.created_by!==user.id/)
})
test('quality and devices retain independent release and authorized editing',()=>{
 assert.match(read('operations/quality/page.tsx'),/admin&&j.inspection_actor!==user.id/)
 assert.match(read('operations/scales/page.tsx'),/admin&&<ScaleDeviceForm/)
 assert.match(read('operations/prices/page.tsx'),/canWrite&&company.data/)
 for(const p of ['intelligence','sipsa','sipsa-acquisition','quality','scales','prices'])assert.match(read('operations/'+p+'/page.tsx'),/<EcosystemHero /)
})
