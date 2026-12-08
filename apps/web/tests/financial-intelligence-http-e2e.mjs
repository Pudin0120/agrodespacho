import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {createClient} from '@supabase/supabase-js'
import {createServerClient} from '@supabase/ssr'

const api=process.env.NEXT_PUBLIC_SUPABASE_URL,app='http://127.0.0.1:3000',key=process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,secret=process.env.SUPABASE_EVIDENCE_SERVER_KEY
if(api!=='http://127.0.0.1:54321'||process.env.CI!=='true'||!key||!secret)throw Error('Financial integration is restricted to disposable loopback CI')
const service=createClient(api,secret,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}})
function ok(r,label){if(r.error)throw Error(label+': '+r.error.code+' '+r.error.message);return r.data}
const org=randomUUID(),otherOrg=randomUUID(),password='Local-only-'+randomUUID()
async function actor(role){
 const email='fi-'+role+'-'+randomUUID()+'@example.invalid'
 const created=ok(await service.auth.admin.createUser({email,password,email_confirm:true}),'create '+role)
 const jar=new Map()
 const client=createServerClient(api,key,{cookies:{getAll:()=>Array.from(jar,([name,value])=>({name,value})),setAll:items=>{for(const {name,value} of items){if(value)jar.set(name,value);else jar.delete(name)}}}})
 ok(await client.auth.signInWithPassword({email,password}),'login '+role)
 return {id:created.user.id,client,cookie:()=>Array.from(jar,([k,v])=>k+'='+v).join('; ')}
}
const owner=await actor('owner'),accountant=await actor('accountant'),logistics=await actor('logistics'),outsider=await actor('outsider')
ok(await service.from('organizations').insert([{id:org,name:'FI CI synthetic'},{id:otherOrg,name:'FI CI other'}]),'organizations')
ok(await service.from('memberships').insert([{organization_id:org,user_id:owner.id,role:'owner'},{organization_id:org,user_id:accountant.id,role:'accountant'},{organization_id:org,user_id:logistics.id,role:'logistics'},{organization_id:otherOrg,user_id:outsider.id,role:'owner'}]),'memberships')
const todayMonth=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Bogota',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date()).slice(0,7)+'-01'
// Two historical months allow actual budget comparison after the forecast fixture.
const current=new Date(Date.parse(todayMonth+'T00:00:00Z')-86400000).toISOString().slice(0,7)+'-01'
const previous=new Date(Date.parse(current+'T00:00:00Z')-86400000).toISOString().slice(0,7)+'-01'
const command=async(a,rpc,act,p,req=randomUUID())=>ok(await a.client.rpc(rpc,{org,req,act,p}),act)
const period=await command(owner,'ledger_command','ledger.period',{month_start:previous})
const cash=await command(owner,'ledger_command','ledger.account',{code:'1105',name:'Cash CI',account_class:'asset',normal_side:'debit',is_postable:true})
const capital=await command(owner,'ledger_command','ledger.account',{code:'3101',name:'Capital CI',account_class:'equity',normal_side:'credit',is_postable:true})
const voucher=await command(owner,'ledger_command','ledger.manual',{business_date:previous,description:'Synthetic opening',lines:[{account_id:cash.id,debit:'150.25'},{account_id:capital.id,credit:'150.25'}]})
await command(accountant,'ledger_command','ledger.post',{id:voucher.id})
await command(owner,'ledger_command','ledger.close',{id:period.id,reason:'Synthetic close'})
const classification=await command(owner,'fi_classification_command','fi.classification.create',{period_id:period.id,note:'Synthetic classification',mappings:[{account_id:cash.id,bucket:'cash'},{account_id:capital.id,bucket:'contributed_capital'}]})
const get=(path,a)=>fetch(app+path,{headers:a?{Cookie:a.cookie()}:undefined,redirect:'manual'})
const post=(path,p,a,origin=app)=>fetch(app+path,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json',...(a?{Cookie:a.cookie()}:{})},body:JSON.stringify(p),redirect:'manual'})
const route=(path,p)=>path+'?'+new URLSearchParams(p)
async function jsonResponse(r,status){assert.equal(r.status,status,await r.clone().text());assert.match(r.headers.get('cache-control')??'',/no-store/);return r.json()}
const statements=route('/api/financial-intelligence/statements',{org,period:period.id,version:classification.id})
await jsonResponse(await get(statements,owner),404)
await command(accountant,'fi_classification_command','fi.classification.review',{id:classification.id,decision:'approved',note:'Independent synthetic review'})
const baseline=await jsonResponse(await get(statements,owner),200)
assert.equal(baseline.balance_sheet.total_assets,'150.25')
assert.equal(baseline.projection.opening_balances.cash,'150.25')
assert.equal(baseline.projection.opening_month,current)
for(const a of [outsider,logistics])await jsonResponse(await get(statements,a),403)
const input={classification_version_id:classification.id,title:'Synthetic prospective scenario',note:'Explicit simulation only',months:12,events:[
 {id:randomUUID(),business_date:current,sequence:1,kind:'capital_contribution',description:'Projected capital',payload:{amount:'10.25'}},
 {id:randomUUID(),business_date:current,sequence:2,kind:'sale',description:'Projected sale',payload:{revenue_bucket:'agricultural_sales',payment_bucket:'trade_receivables',net_amount:'20.01',output_tax:'0'}},
 {id:randomUUID(),business_date:current,sequence:3,kind:'collection',description:'Projected collection',payload:{amount:'20.01'}}
]}
const preview='/api/financial-intelligence/projection/preview',previewInput={org,period:period.id,version:classification.id,scenario_id:randomUUID(),months:input.months,events:input.events}
await jsonResponse(await post(preview,previewInput,owner,'https://example.invalid'),403)
await jsonResponse(await post(preview,previewInput,logistics),403)
const projected=await jsonResponse(await post(preview,previewInput,owner),200)
assert.equal(projected.summary.cash_flow.closing_cash,'180.51')
assert.equal(projected.summary.total_net_profit,'20.01')
assert.equal(projected.summary.official_ledger_writes,0)
assert.equal(projected.months.length,12)
const req=randomUUID(),saved=await command(owner,'fi_scenario_command','fi.scenario.create',input,req)
assert.deepEqual(await command(owner,'fi_scenario_command','fi.scenario.create',input,req),saved)
const replayPath=route('/api/financial-intelligence/projection/replay',{org,scenario:saved.scenario_id,revision:saved.id})
const first=await jsonResponse(await get(replayPath,accountant),200)
assert.equal(first.revision.revision_id,saved.id)
assert.equal(first.projection.summary.cash_flow.closing_cash,'180.51')
assert.equal(first.projection.summary.total_net_profit,'20.01')
assert.deepEqual(first,await jsonResponse(await get(replayPath,owner),200))
for(const a of [outsider,logistics])await jsonResponse(await get(replayPath,a),403)
await jsonResponse(await get(replayPath),401)
await jsonResponse(await get(route('/api/financial-intelligence/projection/replay',{org,scenario:saved.scenario_id,revision:randomUUID()}),owner),404)
const revise={scenario_id:saved.scenario_id,expected_revision_id:saved.id,title:'Revised simulation',note:'Remove prospective movements',months:6,events:[]}
const second=await command(accountant,'fi_scenario_command','fi.scenario.revise',revise)
const stale=await owner.client.rpc('fi_scenario_command',{org,req:randomUUID(),act:'fi.scenario.revise',p:revise})
assert.equal(stale.error?.code,'40001')
const currentReplay=await jsonResponse(await get(route('/api/financial-intelligence/projection/replay',{org,scenario:saved.scenario_id}),owner),200)
assert.equal(currentReplay.revision.revision_id,second.id)
assert.equal(currentReplay.projection.summary.cash_flow.closing_cash,'150.25')
assert.deepEqual(first,await jsonResponse(await get(replayPath,owner),200))
const history=route('/finance/intelligence/scenarios',{org,scenario:saved.scenario_id,revision:saved.id})
let page=await get(history,owner)
assert.equal(page.status,200);assert.match(await page.text(),/Synthetic prospective scenario/)
// The App Router can stream an HTTP 200 before a server component redirects.
 // Use a deterministic denial surface and verify that no tenant data or editor is rendered.
 for(const a of [outsider,logistics]){
  page=await get(history,a);assert.equal(page.status,200)
  const denied=await page.text()
  assert.match(denied,/Acceso financiero restringido/)
  assert.doesNotMatch(denied,/Synthetic prospective scenario|Explicit simulation only|FI CI synthetic|Guardar nueva revisión|Preparar nueva revisión|Proyección integrada por mes/)
  assert.match(page.headers.get('cache-control')??'',/no-store/)
  const deniedHistory=await get(route('/finance/intelligence',{org,period:period.id,version:classification.id}),a)
  assert.equal(deniedHistory.status,200)
  const deniedText=await deniedHistory.text()
  assert.match(deniedText,/Acceso financiero restringido/)
  assert.doesNotMatch(deniedText,/Synthetic classification|Cash CI|Capital CI|FI CI synthetic|Preparar nueva clasificación/)
 }
// Generate and persist the original assumptions alongside the immutable event list.
const plan={id:randomUUID(),organization_id:org,classification_version_id:classification.id,months:1,
 sales:[{id:randomUUID(),label:'Synthetic planned sale',date:current,quantity:'2.500',unit_price:'100.01',unit_cost:'0',revenue_bucket:'agricultural_sales',output_tax_bps:0,collection_terms:[{lag_days:0,share_bps:4000},{lag_days:60,share_bps:6000}]}],
 purchases:[],expenses:[],opening_settlements:[]}
const operatingPath='/api/financial-intelligence/projection/operating-plan'
await jsonResponse(await post(operatingPath,{period:period.id,plan},outsider),403)
await jsonResponse(await post(operatingPath,{period:period.id,plan},logistics),403)
const generated=await jsonResponse(await post(operatingPath,{period:period.id,plan},owner),200)
assert.equal(generated.accruals[0].net_amount,'250.03')
assert.equal(generated.scheduled_after_horizon[0].amount,'150.02')
assert.equal(generated.projection.summary.cash_flow.closing_cash,'250.26')
const source={compiler_version:1,plan}
const linkedInput={classification_version_id:classification.id,title:'Synthetic operating assumptions',note:'Persist original quantities and maturities',months:plan.months,events:generated.scenario.events,operating_source:source}
const linked=await command(owner,'fi_scenario_command','fi.scenario.create',linkedInput)
const linkedPath=route('/api/financial-intelligence/projection/replay',{org,scenario:linked.scenario_id,revision:linked.id})
const linkedResult=await jsonResponse(await get(linkedPath,accountant),200)
assert.deepEqual(linkedResult.revision.operating_source,source)
assert.equal(linkedResult.operating_source.scope,'generated_events_only')
assert.equal(linkedResult.operating_source.scheduled_after_horizon[0].amount,'150.02')
assert.equal(linkedResult.operating_source.generated_event_ids.length,generated.scenario.events.length)
assert.equal(linkedResult.projection.summary.cash_flow.closing_cash,'250.26')
const linkedPage=await get(route('/finance/intelligence/scenarios',{org,scenario:linked.scenario_id,revision:linked.id}),owner)
assert.equal(linkedPage.status,200)
assert.match(await linkedPage.text(),/Hipótesis operativas reproducibles/)
const linkedRevision={scenario_id:linked.scenario_id,expected_revision_id:linked.id,title:'New operating revision',note:'Keep the original hypotheses',months:plan.months,events:generated.scenario.events}
const omitted=await owner.client.rpc('fi_scenario_command',{org,req:randomUUID(),act:'fi.scenario.revise',p:linkedRevision})
assert.equal(omitted.error?.code,'22023')
const detached=await command(owner,'fi_scenario_command','fi.scenario.revise',{...linkedRevision,operating_source:null})
const detachedResult=await jsonResponse(await get(route('/api/financial-intelligence/projection/replay',{org,scenario:linked.scenario_id,revision:detached.id}),owner),200)
assert.equal(detachedResult.operating_source,null)
assert.equal(detachedResult.projection.summary.cash_flow.closing_cash,'250.26')
assert.deepEqual(await jsonResponse(await get(linkedPath,owner),200),linkedResult)
// Direct RPC callers cannot obtain a verified replay by attaching unrelated assumptions.
const mismatched=await command(owner,'fi_scenario_command','fi.scenario.create',{...linkedInput,title:'Mismatched source fixture',events:[]})
const rejected=await jsonResponse(await get(route('/api/financial-intelligence/projection/replay',{org,scenario:mismatched.scenario_id,revision:mismatched.id}),owner),503)
assert.equal(rejected.error,'SCENARIO_REPLAY_UNAVAILABLE')
const official=ok(await owner.client.from('ledger_vouchers').select('id').eq('organization_id',org),'official ledger')
assert.deepEqual(official.map(x=>x.id),[voucher.id])
const visible=ok(await outsider.client.from('fi_scenario_heads').select('scenario_id').eq('organization_id',org),'foreign scenario visibility')
assert.deepEqual(visible,[])
console.log('PASS: real local auth, approved historical base, exact preview and pinned replay, revision fencing and tenant isolation; official ledger unchanged')

// Compare a pinned scenario with a later actual closed month. Before closure,
// absence of actual data must be distinguishable from actual zero.
const budgetPath=route('/api/financial-intelligence/budget/comparison',{org,scenario:saved.scenario_id,revision:saved.id})
const emptyActual=await jsonResponse(await get(budgetPath,owner),200)
assert.equal(emptyActual.months[0].status,'no_close_snapshot')
assert.equal(emptyActual.months[0].metrics.net_profit.actual,null)
assert.equal(emptyActual.cumulative_comparable_prefix,null)
for(const a of [outsider,logistics])await jsonResponse(await get(budgetPath,a),403)
await jsonResponse(await get(budgetPath),401)
const realPeriod=await command(owner,'ledger_command','ledger.period',{month_start:current})
const realIncome=await command(owner,'ledger_command','ledger.account',{code:'4105',name:'Actual sales CI',account_class:'income',normal_side:'credit',is_postable:true})
const realVoucher=await command(owner,'ledger_command','ledger.manual',{business_date:current,description:'Actual budget execution',lines:[{account_id:cash.id,debit:'25.01'},{account_id:realIncome.id,credit:'25.01'}]})
await command(accountant,'ledger_command','ledger.post',{id:realVoucher.id})
await command(owner,'ledger_command','ledger.close',{id:realPeriod.id,reason:'Close actual month'})
const closedUnapproved=await jsonResponse(await get(budgetPath,owner),200)
assert.equal(closedUnapproved.months[0].status,'no_approved_classification')
assert.equal(closedUnapproved.months[0].metrics.cash.actual,null)
const realClass=await command(owner,'fi_classification_command','fi.classification.create',{period_id:realPeriod.id,note:'Classify actual budget execution',mappings:[{account_id:cash.id,bucket:'cash'},{account_id:capital.id,bucket:'contributed_capital'},{account_id:realIncome.id,bucket:'agricultural_sales'}]})
await command(accountant,'fi_classification_command','fi.classification.review',{id:realClass.id,decision:'approved',note:'Independent actual review'})
const compared=await jsonResponse(await get(budgetPath,owner),200)
assert.equal(compared.months[0].status,'comparable')
assert.equal(compared.months[0].metrics.net_profit.actual,'25.01')
assert.equal(compared.months[0].metrics.net_profit.budget,'20.01')
assert.equal(compared.months[0].metrics.net_profit.variance,'5.00')
assert.equal(compared.months[0].metrics.cash.variance,'-5.25')
assert.equal(compared.cumulative_comparable_prefix.months,1)
assert.equal(compared.coverage.horizon_months,12)
const pinnedActual=await jsonResponse(await get(budgetPath+'&actual='+encodeURIComponent(current+':'+realClass.id),accountant),200)
assert.equal(pinnedActual.months[0].actual_version_selection,'pinned')
assert.deepEqual(pinnedActual.cumulative_comparable_prefix,compared.cumulative_comparable_prefix)
await jsonResponse(await get(budgetPath+'&actual='+encodeURIComponent(current+':'+randomUUID()),owner),404)
const budgetPage=await get(route('/finance/intelligence/scenarios',{org,scenario:saved.scenario_id,revision:saved.id,budget:'1'}),owner)
assert.equal(budgetPage.status,200)
assert.match(await budgetPage.text(),/Presupuesto de referencia y ejecución real/)
const budgetOfficial=ok(await owner.client.from('ledger_vouchers').select('id').eq('organization_id',org),'budget official ledger')
assert.deepEqual(new Set(budgetOfficial.map(v=>v.id)),new Set([voucher.id,realVoucher.id]))
