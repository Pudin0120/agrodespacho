import test from 'node:test'
import assert from 'node:assert/strict'
import {groups,modulesForRole,searchModules,moduleHref} from '../features/navigation/modules.mjs'
const org='b1000000-0000-4000-8000-000000000001'
const flatten=gs=>gs.flatMap(g=>g.entries)
const paths=role=>flatten(modulesForRole(role)).map(e=>e.path)
test('directory paths are unique and unknown roles fail closed',()=>{
 const entries=flatten(groups);assert.equal(new Set(entries.map(x=>x.path)).size,entries.length)
 assert.deepEqual(modulesForRole('unknown'),[])
 assert.deepEqual(paths('viewer'),['/'])
 assert.ok(paths('owner').includes('/evidence/identity'))
 assert.ok(!paths('logistics').includes('/evidence/identity'))
 assert.ok(!paths('commercial').includes('/finance/documents/external'))
 assert.ok(!paths('accountant').includes('/admin'))
 assert.ok(paths('logistics').includes('/field/index.html'))
 assert.ok(!paths('accountant').includes('/field/index.html'))
})
test('search normalizes accents and never adds hidden modules',()=>{
 const commercial=modulesForRole('commercial')
 assert.ok(flatten(searchModules(commercial,'precios sipsa')).some(e=>e.path==='/operations/sipsa'))
 assert.ok(flatten(searchModules(modulesForRole('logistics'),'basculas')).some(e=>e.path==='/operations/scales'))
 assert.deepEqual(searchModules(commercial,'CUFE'),[])
 assert.equal(flatten(searchModules(commercial,'')).length,flatten(commercial).length)
})
test('only registered paths and valid organization IDs generate links',()=>{
 assert.equal(moduleHref('/operations/scales',org),'/operations/scales?org='+org)
 assert.throws(()=>moduleHref('https://example.invalid',org))
 assert.throws(()=>moduleHref('/operations','invalid&org=other'))
})

test('every business page is represented in the module directory',async()=>{
 const {readdirSync,existsSync}=await import('node:fs')
 const {fileURLToPath}=await import('node:url')
 const {join}=await import('node:path')
 const root=fileURLToPath(new URL('../app/',import.meta.url))
 const exemptions=new Set(['/account','/join','/modules','/provision','/recover'])
 const routes=[]
 function walk(dir,parts=[]){for(const item of readdirSync(dir,{withFileTypes:true})){if(item.isDirectory())walk(join(dir,item.name),[...parts,item.name]);else if(item.name==='page.tsx')routes.push('/'+parts.join('/'))}}
 walk(root)
 const catalog=new Set(flatten(groups).map(e=>e.path))
 for(const route of routes)if(!exemptions.has(route))assert.ok(catalog.has(route),'Unlisted workspace: '+route)
 for(const route of catalog)if(route!=='/field/index.html')assert.ok(routes.includes(route),'Missing workspace: '+route)
 assert.ok(existsSync(fileURLToPath(new URL('../public/field/index.html',import.meta.url))))
})
