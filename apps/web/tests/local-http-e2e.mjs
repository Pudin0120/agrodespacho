import assert from 'node:assert/strict'
import {createClient} from '@supabase/supabase-js'
import {createServerClient} from '@supabase/ssr'
import {randomUUID,createHash} from 'node:crypto'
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
assert.ok([302,303,307,308].includes(r.status))
r=await get('/field/sw.js');assert.equal(r.status,200);assert.equal(r.headers.get('service-worker-allowed'),'/field/');assert.doesNotMatch(r.headers.get('cache-control')??'',/immutable/)
console.log('PASS: authenticated HTTP, tenant selection, field delivery replay and conflicts, CSV authorization, trace page, real synthetic upload/download integrity and evidence category isolation, catalog lifecycle, direct mutation denial and filtered pages')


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

if(process.env.AGRO_RECOVERY_FIXTURE==='synthetic-ci'){
 const {writeFile}=await import('node:fs/promises')
 if(process.env.GITHUB_ACTIONS!=='true'||!process.env.RUNNER_TEMP)throw Error('Recovery probe requires isolated CI')
 await writeFile(process.env.RUNNER_TEMP+'/agro-recovery-probe.json',JSON.stringify({email:owner.email,password,org,otherOrg,evidence,sha256:createHash('sha256').update(image).digest('hex')}),{mode:0o600,flag:'wx'})
}
