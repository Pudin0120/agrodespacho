import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const css=readFileSync(new URL('../features/design/tokens.css',import.meta.url),'utf8')
const block=marker=>Object.fromEntries([...css.slice(css.indexOf(marker)).split('}')[0].matchAll(/--nx-([\w-]+):\s*(#[\dA-Fa-f]{6});/g)].map(m=>[m[1],m[2]]))
const light=block(':root {'),dark=block(':root[data-theme="dark"] {')
const lum=hex=>{assert.match(hex,/^#[\da-f]{6}$/i);return [1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4).reduce((s,x,i)=>s+x*[.2126,.7152,.0722][i],0)}
const contrast=(a,b)=>{const x=lum(a),y=lum(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05)}
for(const [name,p] of [['light',light],['dark',dark]]){
 test(name+' semantic text and button contrast',()=>{
  for(const surface of ['canvas','surface','raised','field'])for(const ink of ['ink','subtle','brand','positive','warning','negative','info','neutral','link']){
   assert.ok(contrast(p[ink],p[surface])>=4.5,ink+' on '+surface+' '+contrast(p[ink],p[surface]).toFixed(2))
  }
  for(const key of ['brand','brand-hover'])assert.ok(contrast(p['on-brand'],p[key])>=4.5)
  for(const surface of ['canvas','surface','field'])assert.ok(contrast(p['control-edge'],p[surface])>=3)
  for(const surface of ['canvas','surface','field'])assert.ok(contrast(p.focus,p[surface])>=3)
 })
}
test('navigation remains readable in both modes',()=>{
 assert.ok(contrast(light['nav-ink'],light.nav)>=4.5)
 assert.ok(contrast(light['nav-muted'],light.nav)>=4.5)
 assert.ok(contrast(light['nav-accent'],light['nav-active'])>=4.5)
})
test('shared root imports one token source and honors system and reduced motion',()=>{
 const layout=readFileSync(new URL('../app/layout.tsx',import.meta.url),'utf8')
 const workspace=readFileSync(new URL('../app/workspace.css',import.meta.url),'utf8')
 const components=readFileSync(new URL('../features/design/components.css',import.meta.url),'utf8')
 assert.match(layout,/design\/tokens\.css/)
 assert.match(layout,/data-theme=\{theme\}/)
 assert.match(css,/prefers-color-scheme: dark/)
 assert.match(css,/@media print/)
 assert.match(workspace,/prefers-reduced-motion:reduce/)
 assert.match(components,/prefers-reduced-motion:reduce/)
 assert.doesNotMatch(workspace,/--bg:\s*#/)
})

test('self-hosted fonts match verified upstream bytes and include redistribution licenses',async()=>{
 const {createHash}=await import('node:crypto')
 const fonts=[["manrope.ttf","75274da58537d6123b14f2cd0c355ad4681fc2b3"],["space-grotesk.ttf","a1b2e6c26093066510a31147e7aec9abdc8d6c5e"],["ibm-plex-mono.ttf","0c9770d5183ba60dc4350d3e011b782a320761ae"]]
 for(const [name,sha] of fonts){
  const bytes=readFileSync(new URL('../features/design/fonts/'+name,import.meta.url))
  assert.equal(bytes.readUInt32BE(0),0x00010000)
  assert.equal(createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex'),sha)
 }
 for(const file of ['MANROPE-OFL.txt','SPACE-GROTESK-OFL.txt','IBM-PLEX-MONO-OFL.txt'])assert.match(readFileSync(new URL('../features/design/fonts/'+file,import.meta.url),'utf8'),/SIL OPEN FONT LICENSE/)
 const fontsCss=readFileSync(new URL('../features/design/fonts.css',import.meta.url),'utf8')
 assert.doesNotMatch(fontsCss,/https?:\/\//)
 assert.equal([...fontsCss.matchAll(/font-display: swap/g)].length,3)
})
