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
const owner=await actor('owner'),accountant=await actor('accountant'),logistics=await actor('logistics'),outsider=await actor('outsider'),manager=await actor('manager')
ok(await service.from('organizations').insert([{id:org,name:'FI CI synthetic'},{id:otherOrg,name:'FI CI other'}]),'organizations')
ok(await service.from('memberships').insert([{organization_id:org,user_id:owner.id,role:'owner'},{organization_id:org,user_id:accountant.id,role:'accountant'},{organization_id:org,user_id:logistics.id,role:'logistics'},{organization_id:otherOrg,user_id:outsider.id,role:'owner'},{organization_id:org,user_id:manager.id,role:'admin'}]),'memberships')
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
// Direct RPC callers cannot persist unrelated assumptions and movements.
const mismatchRequest=randomUUID()
const mismatched=await owner.client.rpc('fi_scenario_command',{org,req:mismatchRequest,act:'fi.scenario.create',p:{...linkedInput,title:'Mismatched source fixture',events:[]}})
assert.equal(mismatched.error?.code,'22023')
assert.equal((await owner.client.rpc('command_receipt',{org,req:mismatchRequest})).data?.status,'not_confirmed')

 // Differential test across both compilers: all driver kinds, half-cent
 // rounding, remainder ties, tax, several maturities and manual supplements.
 const rowId=n=>'30000000-0000-4000-8000-'+String(n).padStart(12,'0')
 const differentialPlan={id:'f0000000-0000-4000-8000-abcdef123456',organization_id:org,classification_version_id:classification.id,months:2,
 purchases:[{id:rowId(1),label:'  Compra de papa  ',date:current,quantity:'4',unit_cost:'50.01',recoverable_tax_bps:1900,payable_bucket:'producer_payables',payment_terms:[{lag_days:30,share_bps:6000},{lag_days:0,share_bps:4000}]}],
 sales:[{id:rowId(2),label:'Venta agrícola',date:current,quantity:'2.500',unit_price:'100.01',unit_cost:'50.01',revenue_bucket:'agricultural_sales',output_tax_bps:1900,collection_terms:[{lag_days:60,share_bps:6000},{lag_days:0,share_bps:4000}]},{id:rowId(3),label:'Comisión mínima',date:current,quantity:'1',unit_price:'0.01',unit_cost:'0',revenue_bucket:'commission_revenue',output_tax_bps:0,collection_terms:[{lag_days:30,share_bps:5000},{lag_days:0,share_bps:5000}]}],
 expenses:[{id:rowId(4),label:'Gasto administrativo',date:current,amount:'20.01',expense_bucket:'administrative_expense',payable_bucket:'trade_payables',recoverable_tax_bps:0,payment_terms:[{lag_days:0,share_bps:10000}]}],opening_settlements:[]}
 const difference=await jsonResponse(await post(operatingPath,{period:period.id,plan:differentialPlan},owner),200)
 assert.equal(difference.accruals.find(a=>a.source_id===rowId(2)).net_amount,'250.03')
 assert.equal(difference.accruals.find(a=>a.source_id===rowId(2)).tax,'47.51')
 const lastSequence=Math.max(...difference.scenario.events.filter(e=>e.business_date===current).map(e=>e.sequence))
 const independent={id:randomUUID(),business_date:current,sequence:lastSequence+1,kind:'capital_contribution',description:'Independent funding',payload:{amount:'10.00'}}
 const fullInput={classification_version_id:classification.id,title:'Differential compiler test',note:'Compare database and JS compiler',months:2,events:[...difference.scenario.events,independent],operating_source:{compiler_version:1,plan:differentialPlan}}
 const full=await command(owner,'fi_scenario_command','fi.scenario.create',fullInput)
 const fullReplay=await jsonResponse(await get(route('/api/financial-intelligence/projection/replay',{org,scenario:full.scenario_id,revision:full.id}),owner),200)
 assert.equal(fullReplay.operating_source.generated_event_ids.length,difference.scenario.events.length)
 assert.deepEqual(fullReplay.operating_source.manual_event_ids,[independent.id])
 for(const events of [
  fullInput.events.slice(1),
  fullInput.events.map((e,i)=>i===0?{...e,description:'Different source'}:e),
  fullInput.events.map((e,i)=>i===0?{...e,id:randomUUID()}:e),
  fullInput.events.map((e,i)=>i===0?{...e,payload:{...e.payload,net_amount:'201.00'}}:e)
 ]){
  const bad=await owner.client.rpc('fi_scenario_command',{org,req:randomUUID(),act:'fi.scenario.create',p:{...fullInput,events}})
  assert.equal(bad.error?.code,'22023')
 }
 const invalidOpening={...differentialPlan,opening_settlements:[{id:rowId(8),label:'Cartera inexistente',date:current,bucket:'trade_receivables',amount:'0.01'}]}
 const badOpening=await owner.client.rpc('fi_scenario_command',{org,req:randomUUID(),act:'fi.scenario.create',p:{...fullInput,operating_source:{compiler_version:1,plan:invalidOpening}}})
 assert.equal(badOpening.error?.code,'22023')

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

const formalInput={scenario_id:saved.scenario_id,scenario_revision_id:saved.id,replaces_budget_id:null,title:'Approved annual CI budget',note:'Independent management review required'}
const formalReq=randomUUID()
const formal=await command(owner,'fi_budget_command','fi.budget.propose',formalInput,formalReq)
assert.deepEqual(await command(owner,'fi_budget_command','fi.budget.propose',formalInput,formalReq),formal)
assert.equal(formal.status,'pending')
const formalPath=route('/api/financial-intelligence/budget/official',{org,budget:formal.id})
await jsonResponse(await get(formalPath,owner),409)
for(const a of [outsider,logistics])await jsonResponse(await get(formalPath,a),403)
await jsonResponse(await get(formalPath),401)
const decide={id:formal.id,decision:'approved',note:'Approved by independent administrator'}
for(const a of [owner,accountant,outsider,logistics]){
 const rejected=await a.client.rpc('fi_budget_command',{org,req:randomUUID(),act:'fi.budget.decide',p:decide})
 assert.equal(rejected.error?.code,'42501')
}
const approvalReq=randomUUID()
const approval=await command(manager,'fi_budget_command','fi.budget.decide',decide,approvalReq)
assert.equal(approval.status,'approved')
assert.deepEqual(await command(manager,'fi_budget_command','fi.budget.decide',decide,approvalReq),approval)
const formalResult=await jsonResponse(await get(formalPath,accountant),200)
assert.equal(formalResult.budget.status,'approved')
assert.equal(formalResult.budget.scenario_revision_id,saved.id)
assert.equal(formalResult.comparison.policies.budget_status,'formally_approved')
assert.deepEqual(formalResult.comparison.cumulative_comparable_prefix,compared.cumulative_comparable_prefix)
const formalPage=await get(route('/finance/intelligence/budgets',{org,budget:formal.id,track:'1'}),manager)
assert.equal(formalPage.status,200)
const formalText=await formalPage.text()
assert.match(formalText,/Presupuesto aprobado y ejecución real/)
assert.match(formalText,/Approved annual CI budget/)
for(const a of [outsider,logistics]){
 const response=await get(route('/finance/intelligence/budgets',{org,budget:formal.id,track:'1'}),a)
 assert.equal(response.status,200)
 const denied=await response.text()
 assert.match(denied,/Acceso financiero restringido/)
 assert.doesNotMatch(denied,/Approved annual CI budget|Presupuesto aprobado y ejecución real/)
}
const revision3=await command(owner,'fi_scenario_command','fi.scenario.revise',{scenario_id:saved.scenario_id,expected_revision_id:second.id,title:'Revised annual scenario',note:'New approved horizon assumptions',months:12,events:[]})
const replacementInput={...formalInput,scenario_revision_id:revision3.id,replaces_budget_id:formal.id,title:'Replacement CI budget'}
const replacement=await command(owner,'fi_budget_command','fi.budget.propose',replacementInput)
assert.equal((await jsonResponse(await get(formalPath,owner),200)).budget.status,'approved')
await command(manager,'fi_budget_command','fi.budget.decide',{id:replacement.id,decision:'approved',note:'Approve replacement after review'})
const superseded=await jsonResponse(await get(formalPath,owner),200)
assert.equal(superseded.budget.status,'superseded')
assert.equal(superseded.budget.replaced_by_budget_id,replacement.id)
assert.equal(superseded.comparison.policies.budget_status,'historical_superseded')
assert.deepEqual(superseded.comparison.cumulative_comparable_prefix,formalResult.comparison.cumulative_comparable_prefix)
const newFormal=await jsonResponse(await get(route('/api/financial-intelligence/budget/official',{org,budget:replacement.id}),owner),200)
assert.equal(newFormal.budget.status,'approved')
assert.equal(newFormal.comparison.months[0].metrics.net_profit.budget,'0.00')
const registry=ok(await owner.client.from('fi_budget_status').select('id,status').eq('organization_id',org),'budget registry')
assert.equal(registry.filter(b=>b.status==='approved').length,1)
const afterBudget=ok(await owner.client.from('ledger_vouchers').select('id').eq('organization_id',org),'ledger after budget governance')
assert.deepEqual(new Set(afterBudget.map(v=>v.id)),new Set([voucher.id,realVoucher.id]))
console.log('PASS: immutable budget approval and substitution, exact historical execution, tenant isolation, no official ledger writes')

const compareParams=new URLSearchParams({org})
compareParams.append('ref',saved.scenario_id+':'+saved.id)
compareParams.append('ref',revision3.scenario_id+':'+revision3.id)
const compareEndpoint='/api/financial-intelligence/compare?'+compareParams
const decisionComparison=await jsonResponse(await get(compareEndpoint,accountant),200)
assert.equal(decisionComparison.reference_revision_id,saved.id)
assert.equal(decisionComparison.variants[1].horizon.net_profit.delta,'-20.01')
assert.equal(decisionComparison.variants[1].horizon.closing_cash.delta,'-30.26')
assert.equal(decisionComparison.variants[1].months.length,12)
for(const a of [outsider,logistics])await jsonResponse(await get(compareEndpoint,a),403)
await jsonResponse(await get(compareEndpoint),401)
const incompatible=new URLSearchParams({org})
incompatible.append('ref',saved.scenario_id+':'+saved.id)
incompatible.append('ref',second.scenario_id+':'+second.id)
await jsonResponse(await get('/api/financial-intelligence/compare?'+incompatible,owner),422)
const lab=new URLSearchParams(compareParams)
lab.set('mode','compare');lab.set('scenario',saved.scenario_id);lab.set('revision',saved.id)
const labPage=await get('/finance/intelligence/analysis?'+lab,owner)
assert.equal(labPage.status,200)
assert.match(await labPage.text(),/Comparación de escenarios/)
const stressQuery=new URLSearchParams({org,scenario:linked.scenario_id,revision:linked.id,sales_price_bps:'-1000',sales_quantity_bps:'0',sales_unit_cost_bps:'0',purchase_unit_cost_bps:'0',expense_bps:'0',collection_delay_days:'60'})
const stressEndpoint='/api/financial-intelligence/sensitivity?'+stressQuery
const sensitivity=await jsonResponse(await get(stressEndpoint,owner),200)
assert.equal(sensitivity.base.net_profit,'250.03')
assert.equal(sensitivity.variants[0].result.net_profit,'225.03')
assert.equal(sensitivity.variants[0].result.closing_cash,'150.25')
assert.equal(sensitivity.variants[0].result.collections_after_horizon,'225.03')
assert.equal(sensitivity.variants.length,3)
for(const a of [outsider,logistics])await jsonResponse(await get(stressEndpoint,a),403)
const stressPageQuery=new URLSearchParams(stressQuery);stressPageQuery.set('mode','stress')
const stressPage=await get('/finance/intelligence/analysis?'+stressPageQuery,owner)
assert.equal(stressPage.status,200)
assert.match(await stressPage.text(),/Impactos de sensibilidad/)
const afterAnalysis=ok(await owner.client.from('ledger_vouchers').select('id').eq('organization_id',org),'ledger after decision analysis')
assert.deepEqual(new Set(afterAnalysis.map(v=>v.id)),new Set([voucher.id,realVoucher.id]))
console.log('PASS: pinned scenario comparison and deterministic sensitivity through authenticated APIs and UI; no official ledger writes')

const facilityQuery=new URLSearchParams({org,scenario:saved.scenario_id,revision:saved.id,reserve:'200.00',credit_limit:'100.00',annual_rate_bps:'0',repay_surplus:'true'})
const facilityEndpoint='/api/financial-intelligence/facility?'+facilityQuery
const facility=await jsonResponse(await get(facilityEndpoint,accountant),200)
assert.equal(facility.revision_id,saved.id)
assert.equal(facility.input_sha256,first.revision.input_sha256)
assert.equal(facility.baseline.maximum_reserve_gap,'49.75')
assert.equal(facility.summary.status,'reserve_maintained')
assert.equal(facility.summary.total_draws,'49.75')
assert.equal(facility.summary.total_repayments,'30.26')
assert.equal(facility.summary.closing_principal,'19.49')
assert.equal(facility.summary.closing_cash,'200.00')
assert.equal(facility.summary.total_interest,'0.00')
for(const a of [outsider,logistics])await jsonResponse(await get(facilityEndpoint,a),403)
await jsonResponse(await get(facilityEndpoint),401)
await jsonResponse(await get(facilityEndpoint+'&reserve=0',owner),400)
const facilityPageQuery=new URLSearchParams(facilityQuery);facilityPageQuery.set('mode','facility')
const facilityPage=await get('/finance/intelligence/analysis?'+facilityPageQuery,owner)
assert.equal(facilityPage.status,200)
assert.match(await facilityPage.text(),/Trayectoria mensual de financiación/)
const riskQuery=new URLSearchParams({org,scenario:saved.scenario_id,revision:saved.id,minimum_cash:'200',funding_gap:'0',net_margin:'0'})
const riskEndpoint='/api/financial-intelligence/risk?'+riskQuery
const risk=await jsonResponse(await get(riskEndpoint,owner),200)
assert.equal(risk.revision_id,saved.id)
assert.equal(risk.summary.minimum_cash.breach_months,12)
assert.equal(risk.summary.minimum_cash.worst.distance,'-49.75')
assert.equal(risk.summary.funding_gap.pass_months,12)
assert.equal(risk.summary.net_margin.unknown_months,11)
assert.equal(risk.coverage.status,'breach')
for(const a of [outsider,logistics])await jsonResponse(await get(riskEndpoint,a),403)
await jsonResponse(await get(riskEndpoint),401)
await jsonResponse(await get(riskEndpoint+'&minimum_cash=1',owner),400)
const riskPageQuery=new URLSearchParams(riskQuery);riskPageQuery.set('mode','risk')
const riskPage=await get('/finance/intelligence/analysis?'+riskPageQuery,owner)
assert.equal(riskPage.status,200)
assert.match(await riskPage.text(),/Exposición por límite financiero/)
assert.deepEqual(first,await jsonResponse(await get(replayPath,owner),200))
const finalLedger=ok(await owner.client.from('ledger_vouchers').select('id').eq('organization_id',org),'ledger after risk and facility')
assert.deepEqual(new Set(finalLedger.map(v=>v.id)),new Set([voucher.id,realVoucher.id]))
console.log('PASS: incremental liquidity facility and explicit financial risk thresholds through real authenticated APIs; no official ledger writes')

const sized=await jsonResponse(await get(facilityEndpoint+'&size=1',owner),200)
assert.equal(sized.status,'minimum_verified')
assert.equal(sized.minimum_limit,'49.75')
assert.equal(sized.predecessor.credit_limit,'49.74')
assert.equal(sized.predecessor.maximum_reserve_gap,'0.01')
assert.equal(sized.minimum_result.summary.closing_principal,'19.49')
await jsonResponse(await get(facilityEndpoint+'&size=1',outsider),403)
await jsonResponse(await get(facilityEndpoint+'&size=2',owner),400)
const sizePageQuery=new URLSearchParams(facilityQuery);sizePageQuery.set('mode','facility-size')
const sizePage=await get('/finance/intelligence/analysis?'+sizePageQuery,owner)
assert.equal(sizePage.status,200)
assert.match(await sizePage.text(),/Límite mínimo verificado/)
