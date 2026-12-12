import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {finiteNumber,trendRows,signedScale,barGeometry,completionInfo} from '../features/analytics/dashboard-model.mjs'
test('unavailable values never become zero',()=>{
 for(const value of [null,undefined,'','  ',false,NaN,Infinity,'x'])assert.equal(finiteNumber(value),null)
 assert.equal(finiteNumber('0'),0)
 assert.equal(finiteNumber('-125.5'),-125.5)
})
test('trend uses actual ordered days, no invented values and bounded rows',()=>{
 const source=[{completion_date:'2026-12-03',known_contribution:null},{completion_date:'2026-12-01',known_contribution:'-10'},{completion_date:'2026-12-06',known_contribution:0}]
 assert.deepEqual(trendRows(source,'known_contribution',2),[{date:'2026-12-03',value:null},{date:'2026-12-06',value:0}])
 assert.equal(source[0].completion_date,'2026-12-03')
 assert.throws(()=>trendRows(source,'unapproved'))
})
test('signed chart preserves sign and bounds',()=>{
 const scale=signedScale([{value:-100},{value:50},{value:null}])
 const negative=barGeometry(-100,scale),positive=barGeometry(50,scale)
 assert.equal(negative.start,0)
 assert.ok(Math.abs(negative.width-100*2/3)<1e-10)
 assert.ok(Math.abs(positive.start-100*2/3)<1e-10)
 assert.ok(Math.abs(positive.width-100/3)<1e-10)
 assert.equal(barGeometry(null,scale).width,0)
 assert.deepEqual(barGeometry(0,signedScale([{value:0}])),{zero:0,start:0,width:0})
})
test('coverage refuses invalid or empty denominator',()=>{
 assert.deepEqual(completionInfo(4,1),{complete:3,total:4,percent:75})
 for(const pair of [[0,0],[2,3],[2,-1],[null,0],[3,1.5]])assert.equal(completionInfo(...pair),null)
})
test('dashboard is integrated without changing report authorization',()=>{
 const analytics=readFileSync(new URL('../app/analytics/page.tsx',import.meta.url),'utf8')
 const home=readFileSync(new URL('../app/page.tsx',import.meta.url),'utf8')
 assert.match(analytics,/\.in\('role',\['owner','admin','accountant'\]\)/)
 assert.match(analytics,/client\.rpc\('bi_report',\{org,from_day:from,to_day:to,dimension,horizon\}\)/)
 assert.match(analytics,/<ExecutiveDashboard report=\{report\}/)
 const catalog=readFileSync(new URL('../features/catalog/company-catalog.tsx',import.meta.url),'utf8')
 const pulse=readFileSync(new URL('../features/analytics/home-business-pulse.tsx',import.meta.url),'utf8')
 const worklist=readFileSync(new URL('../features/analytics/home-operational-worklist.tsx',import.meta.url),'utf8')
 assert.match(home,/<CompanyCatalog org=\{org\.id\} role=\{membership\?\.role\?\?''\}/)
 assert.match(home,/<HomeBusinessPulse org=\{org\.id\} role=\{membership\?\.role\?\?''\}/)
 assert.match(home,/<HomeOperationalWorklist org=\{org\.id\} role=\{membership\?\.role\?\?''\}/)
 assert.match(catalog,/<HomeOverview org=\{org\} role=\{role\} products=\{count\(totalP\?\?p\)\} branches=\{count\(totalB\?\?b\)\}/)
 assert.match(catalog,/r\.error\?null:r\.count/)
 assert.match(pulse,/new Set\(\['owner','admin','accountant'\]\)/)
 for(const component of [pulse,worklist]){
  assert.match(component,/client\.auth\.getUser\(\)/)
  assert.match(component,/\.eq\('organization_id',org\)\.eq\('user_id',user\.id\)\.eq\('active',true\)/)
 }
 assert.match(pulse,/!allowed\.has\(membership\.data\.role\)/)
 assert.match(worklist,/membership\.data\.role!==role/)
})
