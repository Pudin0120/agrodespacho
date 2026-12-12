import assert from 'node:assert/strict'
import {createClient} from '@supabase/supabase-js'
import {createServerClient} from '@supabase/ssr'
import {randomUUID,createHash} from 'node:crypto'
import {syntheticTotp} from './synthetic-totp.mjs'
import {modulesForRole,moduleHref} from '../features/navigation/modules.mjs'
const api=process.env.NEXT_PUBLIC_SUPABASE_URL,app='http://127.0.0.1:3000',key=process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,secret=process.env.SUPABASE_EVIDENCE_SERVER_KEY
if(api!=='http://127.0.0.1:54321'||process.env.CI!=='true'||!key||!secret)throw Error('This test is restricted to disposable loopback CI.')
const opts={auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}}
const service=createClient(api,secret,opts)
const password='Local-only-'+randomUUID()
const org=randomUUID(),otherOrg=randomUUID(),branch=randomUUID(),product=randomUUID(),pres=randomUUID(),supplier=randomUUID(),customer=randomUUID(),driver=randomUUID(),vehicle=randomUUID()
const check=({data,error},label)=>{if(error)throw Error(label+': '+error.code+' '+error.message);return data}
async function user(role){
 const email=role+'-'+randomUUID()+'@example.invalid'
 const created=check(await service.auth.admin.createUser({email,password,email_confirm:true}),'create '+role)
 const id=created.user.id,jar=new Map()
 const client=createServerClient(api,key,{cookies:{getAll:()=>Array.from(jar,([name,value])=>({name,value})),setAll:items=>{for(const {name,value} of items){if(value)jar.set(name,value);else jar.delete(name)}}}})
 check(await client.auth.signInWithPassword({email,password}),'login '+role)
 return {id,email,client,cookie:()=>Array.from(jar,([k,v])=>k+'='+v).join('; ')}
}
const owner=await user('owner'),logistics=await user('logistics'),accountant=await user('accountant'),outsider=await user('outsider')
async function insert(table,rows){check(await service.from(table).insert(rows),'seed '+table)}
await insert('organizations',[{id:org,name:'CI Empresa A'},{id:otherOrg,name:'CI Empresa B'}])
await insert('memberships',[{organization_id:org,user_id:owner.id,role:'owner'},{organization_id:org,user_id:logistics.id,role:'logistics'},{organization_id:org,user_id:accountant.id,role:'accountant'},{organization_id:otherOrg,user_id:outsider.id,role:'owner'}])
await insert('branches',{id:branch,organization_id:org,name:'Bodega CI'})
await insert('products',{id:product,organization_id:org,sku:'CI-PAPA',name:'Papa CI',family:'Tubérculos'})
await insert('presentations',{id:pres,organization_id:org,product_id:product,name:'Bulto CI',unit:'bag',nominal_kg:50})
await insert('parties',[{id:supplier,organization_id:org,display_name:'Productor CI',person_type:'natural'},{id:customer,organization_id:org,display_name:'Cliente CI',person_type:'legal'},{id:driver,organization_id:org,display_name:'Conductor CI',person_type:'natural'}])
await insert('party_roles',[{organization_id:org,party_id:supplier,role:'producer'},{organization_id:org,party_id:customer,role:'customer'},{organization_id:org,party_id:driver,role:'driver'}])
await insert('driver_profiles',{organization_id:org,party_id:driver,license_category:'C2'})
await insert('vehicles',{id:vehicle,organization_id:org,plate:'CITEST1',vehicle_type:'Camión',capacity_kg:5000})
const today=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Bogota',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date())
const operation=async(act,p)=>check(await owner.client.rpc('execute_operation',{org,req:randomUUID(),act,p}),act)
const purchase=await operation('purchase.create',{branch_id:branch,supplier_id:supplier,modality:'direct',pricing:'fixed',business_date:today,lines:[{product_id:product,presentation_id:pres,quantity:'10',unit_price:'60000'}]})
const lot=await operation('stock.receive',{purchase_line_id:purchase.line_ids[0],quantity:'10',weight_kg:'500',lot_code:'CI-LOT'})
const sale=await operation('sale.create',{customer_id:customer,pricing:'fixed',business_date:today,lines:[{product_id:product,presentation_id:pres,quantity:'10',unit_price:'80000'}]})
const dispatch=await operation('dispatch.create',{branch_id:branch,driver_id:driver,vehicle_id:vehicle,scheduled_date:today,stops:[{customer_id:customer,destination:'Destino CI',contact_name:'Contacto ficticio CI',contact_phone:'000',items:[{sale_line_id:sale.line_ids[0],lot_id:lot.id,quantity:'10',weight_kg:'500'}]}]})
await operation('dispatch.depart',{id:dispatch.id})
async function get(path,actor){return fetch(app+path,{headers:actor?{Cookie:actor.cookie()}:undefined,redirect:'manual'})}
async function post(path,p,actor,origin=app){return fetch(app+path,{method:'POST',headers:{'Content-Type':'application/json',Origin:origin,...(actor?{Cookie:actor.cookie()}:{})},body:JSON.stringify(p),redirect:'manual'})}
let r=await get('/?org='+org,owner)
assert.equal(r.status,200);assert.match(await r.text(),/CI Empresa A/);assert.match(r.headers.get('cache-control')??'',/no-store/);assert.equal(r.headers.get('x-frame-options'),'DENY')
r=await get('/?org='+otherOrg,owner);assert.equal(r.status,200);assert.match(await r.text(),/Empresa no disponible/)
r=await get('/api/field?org='+org);assert.equal(r.status,403)
r=await get('/api/field?org='+org,outsider);assert.equal(r.status,403)
r=await get('/api/field?org='+org,accountant);assert.equal(r.status,403)
r=await get('/api/field?org='+org,logistics);assert.equal(r.status,200)
const snapshot=(await r.json()).snapshot
assert.equal(snapshot.items.length,1);assert.equal(snapshot.actor_id,logistics.id)
assert.deepEqual(Object.keys(snapshot.items[0]).sort(),['dispatch_id','item_id','quantity','scheduled_date','stop_number','unit'])
const item=snapshot.items[0],p={action:'submit',org,actor:logistics.id,req:randomUUID(),item_id:item.item_id,dispatch_id:dispatch.id,quantity:item.quantity,accepted_qty:'10',rejected_qty:'0',missing_qty:'0',receiver_name:'Receptor CI',notes:''}
r=await post('/api/field',p,logistics,'https://example.invalid');assert.equal(r.status,403)
r=await post('/api/field',{...p,actor:owner.id},logistics);assert.equal(r.status,403)
r=await post('/api/field',{...p,quantity:'9'},logistics);assert.equal(r.status,409)
r=await post('/api/field',p,logistics);assert.equal(r.status,200,await r.clone().text());const committed=await r.json();assert.equal(committed.status,'committed')
r=await post('/api/field',p,logistics);assert.equal(r.status,200);assert.equal((await r.json()).id,committed.id)
r=await post('/api/field',{...p,receiver_name:'Otro receptor'},logistics);assert.equal(r.status,409)
r=await post('/api/field',{...p,action:'receipt'},logistics);assert.equal(r.status,200);assert.equal((await r.json()).id,committed.id)
r=await post('/api/field',{...p,req:randomUUID()},logistics);assert.equal(r.status,409)
r=await get('/api/integration/export?org='+org,owner);assert.equal(r.status,200,await r.clone().text());assert.match(r.headers.get('content-type'),/text\/csv/);assert.match(await r.text(),/Identificador de origen/)
r=await get('/api/integration/export?org='+org,logistics);assert.equal(r.status,403)
r=await get('/api/integration/export?org='+org,outsider);assert.equal(r.status,403)
r=await get('/integration?org='+org+'&tab=trace&id='+dispatch.id,accountant);assert.equal(r.status,200);assert.match(await r.text(),/CI-LOT/)

const workbookPath='/api/integration/export?'+new URLSearchParams({org,format:'xlsx'})
r=await get(workbookPath,owner);assert.equal(r.status,200,await r.clone().text());assert.match(r.headers.get('content-type'),/spreadsheetml/);assert.equal(Buffer.from(await r.arrayBuffer()).readUInt32LE(0),0x04034b50)
r=await get(workbookPath,logistics);assert.equal(r.status,403)
const tracePath='/api/reports?'+new URLSearchParams({org,kind:'dispatch',id:dispatch.id})
r=await get(tracePath,accountant);assert.equal(r.status,200,await r.clone().text());assert.match(r.headers.get('cache-control'),/no-store/);assert.match(r.headers.get('content-type'),/application\/pdf/);assert.match(Buffer.from(await r.arrayBuffer()).toString('latin1'),/^%PDF-1\.4/)
r=await get(tracePath,outsider);assert.equal(r.status,403)
r=await get(tracePath,logistics);assert.equal(r.status,403)
const fin=async(actor,rpc,act,p)=>check(await actor.client.rpc(rpc,{org,req:randomUUID(),act,p}),act)
const period=await fin(owner,'ledger_command','ledger.period',{month_start:today.slice(0,7)+'-01'})
const expense=await fin(owner,'ledger_command','ledger.account',{code:'5199',name:'Gasto CI',account_class:'expense',normal_side:'debit',is_postable:true})
const equity=await fin(owner,'ledger_command','ledger.account',{code:'3199',name:'Patrimonio CI',account_class:'equity',normal_side:'credit',is_postable:true})
const manual=await fin(owner,'ledger_command','ledger.manual',{business_date:today,description:'Comprobante CI',lines:[{account_id:expense.id,debit:'123.45'},{account_id:equity.id,credit:'123.45'}]})
await fin(accountant,'ledger_command','ledger.post',{id:manual.id})
const balancePath='/api/reports?'+new URLSearchParams({org,kind:'trial',id:period.id})
r=await get(balancePath,accountant);assert.equal(r.status,200,await r.clone().text());const wb=Buffer.from(await r.arrayBuffer());assert.match(wb.toString('utf8'),/123\.45/);assert.match(wb.toString('utf8'),/Gasto CI/)
r=await get(balancePath,outsider);assert.equal(r.status,403)
const admin=await user('admin')
await insert('memberships',{organization_id:org,user_id:admin.id,role:'admin'})
await check(await service.from('parties').update({document_type:'NIT',document_number:'TEST-CI-CUSTOMER'}).eq('organization_id',org).eq('id',customer),'customer identity fixture')
const taxProfile={valid_from:today.slice(0,4)+'-01-01',valid_to:today.slice(0,4)+'-12-31',regime:'ordinary',vat_status:'responsible',invoice_status:'obligated',withholding_agent:'yes',self_withholder:'no',responsibilities:['05'],evidence_reference:'RUT FICTICIO'}
for(const party_id of [null,customer]){
 const profile=await fin(owner,'tax_command','tax.profile.create',{...taxProfile,party_id})
 await fin(admin,'tax_command','tax.profile.approve',{id:profile.id})
}
const series=await fin(owner,'document_command','document.series.create',{document_kind:'sale_invoice',prefix:'INT-CI',first_number:1,last_number:10,valid_from:today,valid_to:today.slice(0,4)+'-12-31'})
await fin(admin,'document_command','document.series.approve',{id:series.id})
const ar=await fin(owner,'treasury_command','receivable.create',{dispatch_item_id:item.item_id,business_date:today,due_date:today})
await fin(accountant,'treasury_command','receivable.approve',{id:ar.id})
const doc=await fin(owner,'document_command','document.create',{source_kind:'receivable',source_id:ar.id,document_date:today,evidence_reference:'Venta propia ficticia CI'})
const docPath='/api/reports?'+new URLSearchParams({org,kind:'document',id:doc.id})
r=await get(docPath,owner);assert.equal(r.status,409)
await fin(admin,'document_command','document.prepare',{id:doc.id,series_id:series.id})
r=await get(docPath,accountant);assert.equal(r.status,200,await r.clone().text());assert.match(r.headers.get('content-type'),/application\/pdf/);const docPdf=Buffer.from(await r.arrayBuffer()).toString('latin1');assert.match(docPdf,/SIN VALIDEZ COMO FACTURA/);assert.match(docPdf,/800000/)
r=await get(docPath,outsider);assert.equal(r.status,403)
console.log('PASS: authorized native XLSX, dispatch PDF, posted balance XLSX and prepared internal document PDF; draft and foreign tenant denied')
const image=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/rZsAAAAASUVORK5CYII=','base64')
const form=new FormData()
for(const [k,v] of Object.entries({org,request_id:randomUUID(),target_id:dispatch.id,category:'delivery_proof',captured_on:today,purpose:'Evidencia sintética de CI'}))form.set(k,v)
form.set('file',new Blob([image],{type:'image/png'}),'ci.png')
r=await fetch(app+'/api/evidence',{method:'POST',headers:{Origin:app,Cookie:logistics.cookie()},body:form})
assert.equal(r.status,200,await r.clone().text());const evidence=(await r.json()).id
r=await get('/api/evidence?id='+evidence,logistics);assert.equal(r.status,200);assert.equal(createHash('sha256').update(Buffer.from(await r.arrayBuffer())).digest('hex'),createHash('sha256').update(image).digest('hex'))
r=await get('/api/evidence?id='+evidence,outsider);assert.equal(r.status,404)
r=await get('/api/evidence?id='+evidence,accountant);assert.equal(r.status,404)

const registered=check(await logistics.client.rpc('catalog_command',{org,req:randomUUID(),act:'party.create',p:{display_name:'Conductor ocasional CI',person_type:'natural',roles:['driver'],license_category:'C2',license_expires_on:'2099-01-01'}}),'catalog driver')
const denyEdit=await logistics.client.rpc('catalog_maintain',{org,req:randomUUID(),act:'party.status',p:{id:registered.id,expected_revision:1,active:false}})
assert.equal(denyEdit.error?.code,'42501')
const directEdit=await logistics.client.from('driver_profiles').update({active:false}).eq('organization_id',org).eq('party_id',registered.id)
assert.equal(directEdit.error?.code,'42501')
const driverRequest={org,req:randomUUID(),act:'driver.status',p:{id:registered.id,expected_revision:1,active:false}}
const inactive=check(await logistics.client.rpc('catalog_maintain',driverRequest),'disable driver')
assert.equal(inactive.revision,2)
const stale=await logistics.client.rpc('catalog_maintain',{...driverRequest,req:randomUUID(),p:{...driverRequest.p,active:true}})
assert.equal(stale.error?.message,'catalog revision conflict')
r=await get('/operations/catalog?org='+org+'&q='+encodeURIComponent('Conductor ocasional')+'&state=active',logistics)
assert.equal(r.status,200);assert.match(await r.text(),/Conductor ocasional CI/)
r=await get('/operations/catalog?org='+org+'&tab=vehicles&q=CITEST1',logistics)
assert.equal(r.status,200);assert.match(await r.text(),/CITEST1/)
r=await get('/operations/catalog?org='+org,outsider)
assert.equal(r.status,200)
const forbiddenCatalog=await r.text()
assert.match(forbiddenCatalog,/No tienes acceso al catálogo de esta empresa/)
assert.doesNotMatch(forbiddenCatalog,/Conductor ocasional CI|CITEST1|Productor CI|Cliente CI/)
r=await get('/field/sw.js');assert.equal(r.status,200);assert.equal(r.headers.get('service-worker-allowed'),'/field/');assert.doesNotMatch(r.headers.get('cache-control')??'',/immutable/)
console.log('PASS: authenticated HTTP, tenant selection, field delivery replay and conflicts, CSV authorization, trace page, real synthetic upload/download integrity and evidence category isolation, catalog lifecycle, direct mutation denial and filtered pages')


// Exercise the actual HTML login form, not only preconstructed SSR cookies.
const noCompanyEmail='no-company-'+randomUUID()+'@example.invalid'
check(await service.auth.admin.createUser({email:noCompanyEmail,password,email_confirm:true}),'create unassigned login fixture')
const loginPage=await get('/')
assert.equal(loginPage.status,200)
const loginHtml=await loginPage.text()
const loginAction=loginHtml.match(/name="(\$ACTION_ID_[^"]+)"/)?.[1]
assert.ok(loginAction,'Native login form server action not rendered')
const nativeLogin=new FormData()
nativeLogin.set(loginAction,'')
nativeLogin.set('email',noCompanyEmail)
nativeLogin.set('password',password)
const loginResponse=await fetch(app+'/',{method:'POST',headers:{Origin:app},body:nativeLogin,redirect:'manual'})
assert.equal(loginResponse.status,303,'Native login must redirect')
const nativeCookies=loginResponse.headers.getSetCookie().map(v=>v.split(';',1)[0]).join('; ')
assert.ok(nativeCookies,'Native login must issue a session cookie')
const pending=await get('/',{cookie:()=>nativeCookies})
assert.equal(pending.status,200)
const pendingHtml=await pending.text()
assert.match(pendingHtml,/acceso empresarial pendiente/)
assert.match(pendingHtml,/Crear empresa autorizada/)
assert.doesNotMatch(pendingHtml,/Registrar producto/)
console.log('PASS: actual login form, session cookie and authenticated user without membership')
assert.match(loginHtml,/Del campo/)
assert.match(loginHtml,/Mostrar contraseña/)
assert.match(loginHtml,/Tema visual/)
const invitePage=await get('/join')
assert.equal(invitePage.status,200)
assert.match(await invitePage.text(),/next=%2Fjoin/)
const invitedLogin=new FormData()
invitedLogin.set(loginAction,'');invitedLogin.set('email',noCompanyEmail);invitedLogin.set('password',password);invitedLogin.set('next','/join')
const invitedResponse=await fetch(app+'/',{method:'POST',headers:{Origin:app},body:invitedLogin,redirect:'manual'})
assert.equal(invitedResponse.status,303)
assert.equal(new URL(invitedResponse.headers.get('location'),app).pathname,'/join')
const inviteCookies=invitedResponse.headers.getSetCookie().map(v=>v.split(';',1)[0]).join('; ')
const authenticatedJoin=await get('/join',{cookie:()=>inviteCookies})
assert.equal(authenticatedJoin.status,200)
assert.match(await authenticatedJoin.text(),/Código privado de invitación/)
const externalLogin=new FormData()
externalLogin.set(loginAction,'');externalLogin.set('email',noCompanyEmail);externalLogin.set('password',password);externalLogin.set('next','https://example.invalid')
const externalResponse=await fetch(app+'/',{method:'POST',headers:{Origin:app},body:externalLogin,redirect:'manual'})
assert.equal(externalResponse.status,303)
assert.equal(new URL(externalResponse.headers.get('location'),app).origin,app)
assert.equal(new URL(externalResponse.headers.get('location'),app).pathname,'/')
console.log('PASS: native invitation return and rejected external redirect')
// Theme is a presentation-only cookie. It must render identically at SSR
// without affecting authentication or accepting arbitrary values.
for(const [value,expected] of [['dark','dark'],['light','light'],['system','system'],['invalid','system']]){
 const response=await get('/?org='+org,{cookie:()=>owner.cookie()+'; agro_nexus_theme='+value})
 assert.equal(response.status,200)
 const html=await response.text()
 assert.match(html,new RegExp('<html[^>]*data-theme="'+expected+'"'))
 assert.match(html,/CI Empresa A/)
 assert.match(html,/Tema visual/)
}
console.log('PASS: server-rendered theme preference and unchanged authenticated access')

// Visit every owner-visible workspace in populated and empty companies.
// Fail on HTTP errors or the shared server error boundary; do not mistake
// an empty-state or an unconfigured external integration for a crash.
const panelFailures=[]
const paths=modulesForRole('owner').flatMap(g=>g.entries).map(e=>e.path)
for(const [actor,company,label] of [[owner,org,'populated'],[outsider,otherOrg,'empty']]){
 for(const path of paths){
  const url=moduleHref(path,company)
  try {
   const response=await get(url,actor)
   const html=await response.text()
   if(response.status!==200||/No se pudo cargar esta pantalla|Application error: a server-side exception|NEXT_HTTP_ERROR_FALLBACK;500/.test(html))panelFailures.push(label+' '+path+' status='+response.status)
  } catch {panelFailures.push(label+' '+path+' request failed')}
 }
}
assert.deepEqual(panelFailures,[],'Panel navigation failures')
console.log('PASS: '+paths.length+' owner module routes in populated and empty companies')

// Exercise real browser rendering with the existing synthetic administrator session.
const {runNexusBrowserAudit}=await import('./nexus-browser-audit.mjs')
await runNexusBrowserAudit({app,org,cookie:admin.cookie()})

// Real Auth sessions and local-only recovery email. Never print codes or tokens.
r=await get('/account',owner);assert.equal(r.status,200);assert.match(await r.text(),/Seguridad de cuenta/)
const second=createClient(api,key,opts)
const secondLogin=check(await second.auth.signInWithPassword({email:owner.email,password}),'second session')
const staleToken=secondLogin.session.access_token
const listed=check(await owner.client.rpc('account_sessions'),'own session list')
assert.equal(listed.count,2)
assert.equal(listed.sessions.filter(x=>x.current).length,1)
assert.ok(listed.sessions.every(x=>!('id' in x)&&!('ip' in x)&&!('refresh_token' in x)))
r=await post('/api/account',{action:'others'},owner,'https://example.invalid');assert.equal(r.status,403)
r=await post('/api/account',{action:'others'},owner);assert.equal(r.status,200);assert.equal((await r.json()).revoked,true)
assert.equal(check(await owner.client.rpc('account_sessions'),'remaining session').count,1)
const revoked=await fetch(api+'/rest/v1/organizations?select=id',{headers:{apikey:key,Authorization:'Bearer '+staleToken}})
if(revoked.ok)assert.deepEqual(await revoked.json(),[]);else assert.ok([401,403].includes(revoked.status))
const denied=await fetch(api+'/rest/v1/rpc/account_sessions',{method:'POST',headers:{apikey:key,Authorization:'Bearer '+staleToken,'Content-Type':'application/json'},body:'{}'})
assert.ok([401,403].includes(denied.status))
const changedPassword='CI-new-accountant-'+randomUUID()
r=await post('/api/account',{action:'change',current:'wrong-password',password:changedPassword},accountant);assert.equal(r.status,400)
r=await post('/api/account',{action:'change',current:password,password:changedPassword},accountant);assert.equal(r.status,200);assert.equal((await r.json()).revoked,true)
const authCheck=createClient(api,key,opts)
assert.ok((await authCheck.auth.signInWithPassword({email:accountant.email,password})).error)
check(await authCheck.auth.signInWithPassword({email:accountant.email,password:changedPassword}),'new password login')
await authCheck.auth.signOut({scope:'local'})
r=await get('/recover');assert.equal(r.status,200);assert.match(await r.text(),/Recuperar contraseña/)
r=await post('/api/account',{action:'request',email:logistics.email});assert.equal(r.status,202);const genericResponse=await r.json()
r=await post('/api/account',{action:'request',email:'missing-'+randomUUID()+'@example.invalid'});assert.equal(r.status,202);assert.deepEqual(await r.json(),genericResponse)
let code=null
for(let i=0;i<15&&!code;i++){
 const mail=await fetch('http://127.0.0.1:54324/view/latest.html?query='+encodeURIComponent('to:'+logistics.email))
 if(mail.ok){const html=await mail.text();code=html.match(/letter-spacing:5px">\s*(\d{6})\s*<\/p>/)?.[1]??null}
 if(!code)await new Promise(resolve=>setTimeout(resolve,1000))
}
assert.ok(code,'Expected recovery code in local SMTP test mailbox')
const recoveredPassword='CI-recovered-'+randomUUID()
r=await post('/api/account',{action:'recover',email:logistics.email,code:code==='000000'?'000001':'000000',password:recoveredPassword});assert.equal(r.status,400)
r=await post('/api/account',{action:'recover',email:logistics.email,code,password:recoveredPassword});assert.equal(r.status,200);const recoveryResult=await r.json();assert.equal(recoveryResult.ok,true);assert.equal(recoveryResult.revoked,true)
assert.equal(r.headers.has('set-cookie'),false)
r=await post('/api/account',{action:'recover',email:logistics.email,code,password:'CI-replay-'+randomUUID()});assert.equal(r.status,400)
assert.ok((await authCheck.auth.signInWithPassword({email:logistics.email,password})).error)
check(await authCheck.auth.signInWithPassword({email:logistics.email,password:recoveredPassword}),'recovered password login')
await authCheck.auth.signOut({scope:'local'})
console.log('PASS: password recovery from local email, generic request response, one-time code, password change and real session revocation')

// Real GoTrue-generated recovery credentials for both supported hosted template styles.
// No external email, real user credentials or hosted project is involved.
for(const mode of ['recover_token','recover_link']){
 const fixture=await user('recovery-'+mode)
 const link=check(await service.auth.admin.generateLink({type:'recovery',email:fixture.email,options:{redirectTo:app+'/recover'}}),'generate local recovery link')
 assert.ok(link.properties?.hashed_token)
 let credentials={token_hash:link.properties.hashed_token}
 if(mode==='recover_link'){
  const action=new URL(link.properties.action_link)
  assert.equal(action.origin,api,'Recovery verification must stay on the isolated Auth server')
  const verification=await fetch(action,{redirect:'manual'})
  assert.ok([302,303,307].includes(verification.status),'Expected local Auth redirect')
  const target=new URL(verification.headers.get('location'))
  assert.equal(target.origin,app,'Recovery redirect must stay on the isolated web app')
  assert.ok(['/recover','/'].includes(target.pathname))
  const fragment=new URLSearchParams(target.hash.slice(1))
  assert.equal(fragment.get('type'),'recovery')
  credentials={access_token:fragment.get('access_token'),refresh_token:fragment.get('refresh_token')}
  assert.ok(credentials.access_token&&credentials.refresh_token,'Recovery link must carry valid session credentials')
 }
 const newPassword='CI-recovered-link-'+randomUUID()
 r=await post('/api/account',{action:mode,...credentials,password:newPassword});assert.equal(r.status,200);const changed=await r.json();assert.equal(changed.ok,true);assert.equal(changed.revoked,true);assert.equal(r.headers.has('set-cookie'),false)
 assert.ok((await fixture.client.rpc('account_sessions')).error,'Recovery must revoke the original session')
 r=await post('/api/account',{action:mode,...credentials,password:'CI-replay-link-'+randomUUID()});assert.equal(r.status,400,'Consumed recovery credentials must not change the password again')
 assert.ok((await authCheck.auth.signInWithPassword({email:fixture.email,password})).error)
 check(await authCheck.auth.signInWithPassword({email:fixture.email,password:newPassword}),'recovered link login')
 await authCheck.auth.signOut({scope:'local'})
}
console.log('PASS: real local token-hash and implicit-link recovery, session revocation and rejected replay')

// Administrative health is tenant scoped and read-only.
const health=check(await owner.client.rpc('operational_health',{org}),'health')
assert.equal(health.version,1)
assert.equal(health.communication_uncertain,0)
assert.ok((await accountant.client.rpc('operational_health',{org})).error)
assert.ok((await outsider.client.rpc('operational_health',{org})).error)
r=await get('/admin/health?org='+org,owner);assert.equal(r.status,200);assert.match(await r.text(),/Salud operativa y recuperación/)
r=await post('/api/account/mfa',{action:'enroll',password},owner,'https://example.invalid');assert.equal(r.status,403)
r=await post('/api/account/mfa',{action:'enroll',password:'wrong'},owner);assert.equal(r.status,400)
r=await post('/api/account/mfa',{action:'enroll',password},owner);assert.equal(r.status,200)
const mfa=await r.json();assert.ok(mfa.ok&&mfa.factorId&&mfa.secret)
assert.match(r.headers.get('cache-control')??'',/no-store/)
r=await post('/api/account/mfa',{action:'verify',factorId:mfa.factorId,code:'invalid'},owner);assert.equal(r.status,400)
const checkedAt=Date.now()
r=await post('/api/account/mfa',{action:'verify',factorId:mfa.factorId,code:syntheticTotp(mfa.secret,checkedAt)},owner);assert.equal(r.status,200)
assert.equal((await r.json()).aal,'aal2')
assert.ok(r.headers.getSetCookie().length>0,'MFA elevation must reach browser session cookies')
const logoutFixture=await user('logout-check')
r=await post('/api/account',{action:'global'},logoutFixture);assert.equal(r.status,200);assert.equal((await r.json()).revoked,true)
assert.ok(r.headers.getSetCookie().some(v=>/Max-Age=0|Expires=Thu, 01 Jan 1970/i.test(v)),'Global sign-out must clear browser session cookies')
assert.ok((await logoutFixture.client.rpc('account_sessions')).error,'Revoked token must not authorize account access')
console.log('PASS: tenant health permissions, origin checks, password confirmation and real synthetic TOTP enrollment')
if(process.env.AGRO_RECOVERY_FIXTURE==='synthetic-ci'){
 const {writeFile}=await import('node:fs/promises')
 if(process.env.GITHUB_ACTIONS!=='true'||!process.env.RUNNER_TEMP)throw Error('Recovery probe requires isolated CI')
 await writeFile(process.env.RUNNER_TEMP+'/agro-recovery-probe.json',JSON.stringify({email:owner.email,password,org,otherOrg,evidence,mfa:{factorId:mfa.factorId,secret:mfa.secret,checkedAt},sha256:createHash('sha256').update(image).digest('hex')}),{mode:0o600,flag:'wx'})
}
