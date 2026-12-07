import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,readFileSync,writeFileSync,appendFileSync,rmSync,existsSync} from 'node:fs'
import {join} from 'node:path'
import {createRequire} from 'node:module'

const origin='http://127.0.0.1:3000'
if(process.env.CI!=='true'||process.env.GITHUB_ACTIONS!=='true'||!process.env.RUNNER_TEMP||process.env.AGRODESPACHO_APP_ORIGIN!==origin)throw Error('Lighthouse audit requires disposable loopback CI')
const tools=join(process.env.RUNNER_TEMP,'nexus-browser')
const require=createRequire(join(tools,'package.json'))
const chrome=['/usr/bin/google-chrome','/usr/bin/google-chrome-stable',require('playwright').chromium.executablePath()].find(existsSync)
assert.ok(chrome,'No Chrome executable installed')
const dir=mkdtempSync(join(process.env.RUNNER_TEMP,'nexus-lighthouse-'))
const results=[]
const safeEnv={...process.env,CHROME_PATH:chrome}
delete safeEnv.SUPABASE_EVIDENCE_SERVER_KEY
delete safeEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
try{
 for(const [name,path] of [['Acceso','/'],['Campo (bloqueado)','/field/index.html']]){
  for(const form of ['mobile','desktop']){
   const report=join(dir,'audit.json')
   const args=[join(tools,'node_modules/lighthouse/cli/index.js'),origin+path,'--quiet','--only-categories=performance,accessibility,best-practices','--output=json','--output-path='+report,'--chrome-flags=--headless --disable-dev-shm-usage --no-sandbox',...(form==='desktop'?['--preset=desktop']:[])]
   execFileSync(process.execPath,args,{env:safeEnv,stdio:'pipe',timeout:120000,maxBuffer:8*1024*1024})
   const lhr=JSON.parse(readFileSync(report,'utf8'))
   rmSync(report,{force:true})
   assert.ok(!lhr.runtimeError,'Lighthouse runtime error: '+(lhr.runtimeError?.code??''))
   assert.equal(new URL(lhr.finalDisplayedUrl??lhr.finalUrl).origin,origin)
   const score=k=>{const v=lhr.categories[k]?.score;assert.ok(Number.isFinite(v)&&v>=0&&v<=1,'Missing category '+k);return Math.round(v*100)}
   const metric=k=>{const v=lhr.audits[k]?.numericValue;return Number.isFinite(v)?Math.round(v*1000)/1000:null}
   results.push({page:name,form,performance:score('performance'),accessibility:score('accessibility'),bestPractices:score('best-practices'),lcpMs:metric('largest-contentful-paint'),tbtMs:metric('total-blocking-time'),cls:metric('cumulative-layout-shift')})
  }
 }
 const header='| Pantalla | Perfil | Rendimiento | Accesibilidad | Buenas prácticas | LCP ms | TBT ms | CLS |'
 const rows=results.map(r=>'| '+[r.page,r.form,r.performance,r.accessibility,r.bestPractices,r.lcpMs??'—',r.tbtMs??'—',r.cls??'—'].join(' | ')+' |')
 const summary=['## Lighthouse — entorno local sintético','',header,'|---|---|---:|---:|---:|---:|---:|---:|',...rows,'','Mediciones de laboratorio sin sesión ni datos de producción. No equivalen a métricas de usuarios reales ni certificación WCAG.'].join('\n')
 console.log(summary)
 if(process.env.GITHUB_STEP_SUMMARY)appendFileSync(process.env.GITHUB_STEP_SUMMARY,summary+'\n')
 // Retain only numeric aggregate observations, not the full browser report or screenshots.
 writeFileSync(join(process.env.RUNNER_TEMP,'nexus-lighthouse-summary.json'),JSON.stringify(results,null,2),{mode:0o600})
}finally{rmSync(dir,{recursive:true,force:true})}
