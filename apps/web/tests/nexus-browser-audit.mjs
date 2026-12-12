import assert from 'node:assert/strict'
import {pathToFileURL} from 'node:url'
import {join} from 'node:path'

// Browser audit runs only against disposable synthetic CI. Never save session cookies,
// trace files, screenshots or private data as artifacts.
export async function runNexusBrowserAudit({app,org,cookie}){
 if(app!=='http://127.0.0.1:3000'||process.env.CI!=='true'||process.env.GITHUB_ACTIONS!=='true'||!process.env.RUNNER_TEMP)throw Error('Browser audit requires isolated local CI')
 const {chromium}=await import(pathToFileURL(join(process.env.RUNNER_TEMP,'nexus-browser/node_modules/playwright/index.mjs')).href)
 const browser=await chromium.launch({headless:true,args:['--disable-dev-shm-usage']})
 const results=[],errors=[]
 async function visit(page,path,width,height,theme){
  await page.setViewportSize({width,height})
  const response=await page.goto(app+path,{waitUntil:'load',timeout:45000})
  assert.equal(response?.status(),200,'HTTP '+path.split('?')[0])
  await page.locator('main h1').first().waitFor({state:'visible',timeout:15000})
  await page.waitForFunction(()=>!document.querySelector('.workspace-loading'),{},{timeout:15000})
  const metrics=await page.evaluate(async()=>{
   await document.fonts.ready
   await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
   const n=performance.getEntriesByType('navigation')[0]
   return {viewport:document.documentElement.clientWidth,document:document.documentElement.scrollWidth,main:document.querySelectorAll('main').length,heading:document.querySelector('main h1')?.textContent?.trim(),domReady:Math.round(n?.domContentLoadedEventEnd??0),load:Math.round(n?.loadEventEnd??0),transferBytes:performance.getEntriesByType('resource').reduce((sum,r)=>sum+r.transferSize,0)}
  })
  assert.equal(metrics.main,1,'Main landmark '+path.split('?')[0])
  assert.ok(metrics.heading&&!/No se pudo cargar esta pantalla/.test(metrics.heading),'Route error boundary '+path.split('?')[0])
  assert.ok(metrics.document<=metrics.viewport+3,'Horizontal page overflow '+path.split('?')[0]+' '+width+'px: '+metrics.document+' / '+metrics.viewport)
  results.push({route:path.split('?')[0],width,theme,domReadyMs:metrics.domReady,loadMs:metrics.load,resourceTransferBytes:metrics.transferBytes})
 }
 const watch=page=>{page.on('pageerror',()=>errors.push('Uncaught browser error'));page.on('console',msg=>{if(msg.type()==='error'&&/hydration|Minified React error/i.test(msg.text()))errors.push('React hydration error')})}
 try{
  const publicContext=await browser.newContext({colorScheme:'light',reducedMotion:'reduce'})
  const publicPage=await publicContext.newPage();watch(publicPage)
  for(const [width,height] of [[360,800],[768,1024],[1440,900]])await visit(publicPage,'/',width,height,'system-light')
  await publicPage.getByRole('button',{name:'Mostrar contraseña'}).click()
  await publicPage.waitForFunction(()=>document.getElementById('login-password')?.type==='text')
  await publicPage.getByRole('button',{name:'Ocultar contraseña'}).click()
  await publicPage.waitForFunction(()=>document.getElementById('login-password')?.type==='password')
  await publicPage.getByLabel('Tema visual').selectOption('dark')
  await publicPage.waitForFunction(()=>document.documentElement.dataset.theme==='dark')
  await publicPage.reload({waitUntil:'load'})
  assert.equal(await publicPage.locator('html').getAttribute('data-theme'),'dark')
  await publicPage.getByRole('link',{name:/Olvidaste tu contraseña/}).click()
  await publicPage.getByRole('heading',{name:'Recuperar contraseña',exact:true}).waitFor()
  await publicPage.getByLabel('Correo electrónico').waitFor()
  await publicPage.getByRole('link',{name:/Volver al inicio de sesión/}).click()
  await publicPage.getByRole('heading',{name:'Iniciar sesión',exact:true}).waitFor()
  // A synthetic link must show the reset fields without redeeming anything.
  await publicPage.goto(app+'/#type=recovery&access_token=synthetic.access.token&refresh_token=synthetic-refresh')
  await publicPage.locator('#recovery-password').waitFor({state:'visible'})
  await publicPage.waitForFunction(()=>location.pathname==='/'&&location.search==='?recover=1'&&!location.hash)
  assert.equal(await publicPage.locator('#login-password').count(),0)
  await publicPage.goto(app+'/#error=access_denied&error_code=otp_expired')
  await publicPage.getByRole('alert').filter({hasText:'El enlace no es válido o ha vencido'}).waitFor()
  await visit(publicPage,'/recover',360,800,'dark')
  await visit(publicPage,'/field/index.html',360,800,'system-light')
  assert.equal(await publicPage.locator('#fieldNav').isVisible(),false)
  await publicPage.locator('#phrase').fill('synthetic-browser-audit-only')
  await publicPage.locator('#unlockForm button').click()
  await publicPage.locator('#workspace').waitFor({state:'visible',timeout:30000})
  await publicPage.locator('#fieldNav').waitFor({state:'visible'})
  // The field lock deliberately asks for confirmation. Playwright dismisses unattended dialogs.
  publicPage.once('dialog',async dialog=>{assert.equal(dialog.type(),'confirm');await dialog.dismiss()})
  await publicPage.locator('#lock').click()
  assert.equal(await publicPage.locator('#workspace').isVisible(),true)
  publicPage.once('dialog',async dialog=>{assert.equal(dialog.type(),'confirm');await dialog.accept()})
  await publicPage.locator('#lock').click()
  await publicPage.locator('#workspace').waitFor({state:'hidden'})
  assert.equal(await publicPage.locator('#phrase').inputValue(),'')
  for(const id of ['items','drafts','syncCenter','commercial','photoCapture','photos'])assert.equal(await publicPage.locator('#'+id).innerHTML(),'','Locked local data must be cleared: '+id)
  assert.equal(await publicPage.locator('#fieldNav').isVisible(),false)
  await publicContext.close()
  const privateContext=await browser.newContext({colorScheme:'dark',reducedMotion:'reduce'})
  await privateContext.addCookies(cookie.split('; ').filter(Boolean).map(pair=>{const i=pair.indexOf('=');return {name:pair.slice(0,i),value:pair.slice(i+1),url:app}}))
  await privateContext.addCookies([{name:'agro_nexus_theme',value:'dark',url:app}])
  const page=await privateContext.newPage();watch(page)
  const suffix='?org='+org
  for(const [width,height] of [[360,800],[768,1024],[1440,900]]){
   for(const path of ['/','/modules','/operations/warehouse','/finance/treasury','/admin/health'])await visit(page,path+suffix,width,height,'dark')
  }
  await visit(page,'/modules'+suffix,360,800,'dark')
  const directory=page.getByRole('region',{name:'Filtrar módulos',exact:true})
  const query=directory.getByLabel('Buscar módulo',{exact:true})
  await query.fill('basculas')
  await page.waitForFunction(()=>document.querySelectorAll('.nx-area-tile').length===1)
  assert.match(await page.locator('.nx-area-tile').innerText(),/Básculas electrónicas/)
  await directory.getByRole('button',{name:'Limpiar filtros',exact:true}).click()
  await page.waitForFunction(()=>document.querySelectorAll('.nx-area-tile').length>1)
  await page.getByLabel('Preferencia de movimiento').selectOption('reduced')
  await page.waitForFunction(()=>document.documentElement.dataset.motion==='reduced')
  await page.reload({waitUntil:'load'})
  assert.equal(await page.locator('html').getAttribute('data-motion'),'reduced')
  await visit(page,'/'+suffix,360,800,'dark')
  const grid=page.getByRole('region',{name:'Catálogo de productos',exact:true})
  await grid.getByRole('button',{name:'Compacta',exact:true}).click()
  await page.waitForFunction(()=>document.querySelector('.nx-data-table[aria-label="Catálogo de productos"]')?.dataset.density==='compact')
  await grid.getByRole('button',{name:'Ajustar texto',exact:true}).click()
  await page.waitForFunction(()=>document.querySelector('.nx-data-table[aria-label="Catálogo de productos"]')?.dataset.wrap==='true')
  await privateContext.close()
  assert.deepEqual(errors,[],'Browser runtime errors')
  console.log('NEXUS browser measurements (synthetic local environment; not Lighthouse): '+JSON.stringify(results))
  console.log('PASS: responsive widths, live theme and motion controls, directory search, table controls and PWA lock lifecycle')
 }finally{await browser.close()}
}
