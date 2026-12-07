import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {normalizeMotion,motionReduced} from '../features/design/motion.mjs'
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8')
test('motion preferences cannot override operating system reduced motion',()=>{
 assert.equal(normalizeMotion('full'),'system')
 assert.equal(normalizeMotion(null),'system')
 assert.equal(normalizeMotion('reduced'),'reduced')
 assert.equal(motionReduced('system',true),true)
 assert.equal(motionReduced('reduced',false),true)
 assert.equal(motionReduced('system',false),false)
})
test('navigation feedback uses actual Next Link status without blocking navigation',()=>{
 const link=read('features/design/link-feedback.tsx'),directory=read('features/navigation/directory.tsx')
 assert.match(link,/useLinkStatus\(\)/)
 assert.match(link,/pending\?'Abriendo módulo/)
 assert.match(directory,/prefetch=\{false\}/)
 assert.match(directory,/\{contents\}<LinkFeedback\/>/)
 assert.doesNotMatch(link,/setTimeout|setInterval|preventDefault|router.push/)
})
test('motion is opt-in via system and reduced mode overrides animation',()=>{
 const css=read('features/design/nexus-motion.css'),layout=read('app/layout.tsx'),control=read('features/design/motion-control.tsx')
 assert.match(css,/prefers-reduced-motion:no-preference/)
 assert.match(css,/:root\[data-motion=reduced\].*animation:none!important/)
 assert.match(css,/@media print/)
 assert.match(layout,/data-motion=\{motion\}/)
 assert.match(control,/NEXUS_MOTION_COOKIE/)
 assert.doesNotMatch(control,/localStorage|sessionStorage/)
})
test('loading and error do not represent unconfirmed transactions as complete',()=>{
 assert.match(read('app/loading.tsx'),/No se ha confirmado ninguna operación nueva/)
 assert.match(read('app/error.tsx'),/consulta su estado antes de crear una nueva solicitud/)
})

test('motion feedback is integrated into commercial, financial, logistics and executive links',()=>{
 for(const p of ['features/operations/nexus-operations.tsx','features/operations/nexus-logistics.tsx','features/finance/nexus-finance.tsx','features/analytics/executive-dashboard.tsx','features/analytics/home-overview.tsx','app/page.tsx'])assert.match(read(p),/<LinkFeedback\/>/,p)
 assert.match(read('features/design/nexus-data-table.tsx'),/motionReduced\(document.documentElement.dataset.motion,window.matchMedia/)
 assert.match(read('features/operations/nexus-logistics.tsx'),/aria-current=\{day===d\?'date':undefined\}/)
 assert.match(read('app/page.tsx'),/m.path.endsWith\('\.html'\)\?<a/)
})
