import Link from 'next/link'
import {redirect} from 'next/navigation'
import {supabase} from '../../../../lib/supabase'
import {normalizeMarketReference,type MarketReference} from '../../../../features/financial-intelligence/market-reference-plan.mjs'
import {loadPositionExposure} from '../../../../features/financial-intelligence/position-exposure.mjs'
import {prepareOpeningSchedule,type OpeningScheduleSource} from '../../../../features/financial-intelligence/opening-schedule-template.mjs'
import {ScenarioEditor} from '../../../../features/financial-intelligence/scenario-editor'
import {AgriculturalPlanBridgePanel} from '../../../../features/financial-intelligence/agricultural-plan-bridge-panel'
import {ScenarioOperatingSourcePanel} from '../../../../features/financial-intelligence/scenario-operating-source-panel'
import {IndicatorPanel} from '../../../../features/financial-intelligence/indicator-panel'
import {ScenarioLiquidityPanel} from '../../../../features/financial-intelligence/scenario-liquidity-panel'
import {ScenarioBudgetPanel} from '../../../../features/financial-intelligence/scenario-budget-panel'
import {loadBudgetComparison,parseActualPins,type BudgetComparison} from '../../../../features/financial-intelligence/budget-comparison.mjs'
import {replayScenarioRevision,type ScenarioReplay} from '../../../../features/financial-intelligence/scenario-replay.mjs'
import {loadApprovedStatements,type ApprovedStatements} from '../../../../features/financial-intelligence/historical-statements.mjs'
import {FinancialHero,FinancialStatus,MoneyCards} from '../../../../features/finance/nexus-finance'
import {formatFinancialAmount} from '../../../../features/finance/financial-model.mjs'
import {NexusDataTable} from '../../../../features/design/nexus-data-table'
import {bucketLabels} from '../../../../features/financial-intelligence/labels'
import '../../../operations/operations.css'
export const dynamic='force-dynamic'
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
type Head={scenario_id:string;revision_id:string;classification_version_id:string;period_id:string;revision:number;title:string;months:number;event_count:number;created_at:string}
type RevisionLink={id:string;revision:number;title:string;created_at:string}
type Base={id:string;period_id:string;revision:number;month_start?:string}
export default async function Scenarios({searchParams}:{searchParams:Promise<{org?:string;scenario?:string;revision?:string;period?:string;version?:string;page?:string;reserve?:string;cashMonth?:string;budget?:string;budgetMonth?:string;actual?:string|string[];marketReference?:string;openingSchedule?:string;bridgeMonth?:string}>}){
 const p=await searchParams,client=await supabase(),{data:{user},error:authError}=await client.auth.getUser()
 if(authError||!user)redirect('/')
 const {data:members,error:membersError}=await client.from('memberships').select('organization_id,role').eq('user_id',user.id).eq('active',true).in('role',['owner','admin','accountant'])
 if(membersError)return <main className="workspace"><p role="alert">No se pudieron verificar los permisos.</p></main>
 const member=members?.find(m=>m.organization_id===p.org)||(!p.org?members?.[0]:undefined)
 if(!member)return <main className="workspace"><section className="panel" aria-label="Acceso financiero restringido"><h1>Acceso financiero restringido</h1><p role="alert">No tienes autorización para consultar esta empresa o módulo.</p><Link href="/">Volver al inicio</Link></section></main>
 const org=member.organization_id,baseHref='/finance/intelligence/scenarios?'+new URLSearchParams({org})
 const referenceId=typeof p.marketReference==='string'&&uuid.test(p.marketReference)?p.marketReference:null
 const href=(query:Record<string,string>)=>baseHref+'&'+new URLSearchParams(query)
 const pageNumber=Number(p.page),pg=Number.isSafeInteger(pageNumber)&&pageNumber>0?Math.min(pageNumber,1000):1,size=25
 const [company,heads,bases,periods]=await Promise.all([
  client.from('organizations').select('name,timezone,currency_code').eq('id',org).single(),
  client.from('fi_scenario_heads').select('scenario_id,revision_id,classification_version_id,period_id,revision,title,months,event_count,created_at',{count:'exact'}).eq('organization_id',org).order('created_at',{ascending:false}).order('scenario_id').range((pg-1)*size,pg*size-1),
  client.from('fi_classification_status').select('id,period_id,revision',{count:'exact'}).eq('organization_id',org).eq('status','approved').order('created_at',{ascending:false}).limit(200),
  client.from('ledger_close_snapshots').select('period_id,month_start').eq('organization_id',org).order('month_start',{ascending:false}).limit(200)
 ])
 if(company.error||!company.data)return <main className="workspace"><p role="alert">No se pudo consultar la empresa.</p></main>
 let failed=!!(heads.error||bases.error||periods.error)||bases.count!==bases.data?.length
 const allHeads=(heads.data??[]) as Head[],periodMap=new Map((periods.data??[]).map(x=>[x.period_id,x.month_start]))
 const available=(bases.data??[]).map((x:Base)=>({...x,month_start:periodMap.get(x.period_id)}))
 let replay:ScenarioReplay|null=null,statement:ApprovedStatements|null=null,history:RevisionLink[]=[],latest=false,selectedScenario=p.scenario
 const baseQuery=p.period&&p.version&&uuid.test(p.period)&&uuid.test(p.version)?available.find(x=>x.id===p.version&&x.period_id===p.period):undefined
 const editing=!!(p.scenario||p.revision)
 if(!failed)try{
  if(p.revision&&!uuid.test(p.revision)||p.scenario&&!uuid.test(p.scenario))throw Error('invalid scope')
  if(p.revision&&!selectedScenario){
   const q=await client.from('fi_scenario_revisions').select('scenario_id').eq('organization_id',org).eq('id',p.revision).maybeSingle()
   if(q.error||!q.data)throw Error('revision missing')
   selectedScenario=q.data.scenario_id
  }
  if(editing&&selectedScenario){
   replay=await replayScenarioRevision(client,org,selectedScenario,p.revision??null)
   if(!replay)throw Error('scenario missing')
   const q=await client.from('fi_scenario_revisions').select('id,revision,title,created_at').eq('organization_id',org).eq('scenario_id',selectedScenario).order('revision',{ascending:false}).limit(100)
   if(q.error||!q.data||!q.data.length)throw Error('revision history unavailable')
   history=q.data as RevisionLink[]
   latest=history[0].id===replay.revision.revision_id
  }else if(p.period||p.version){
   if(!baseQuery)throw Error('base missing')
   statement=await loadApprovedStatements(client,org,baseQuery.period_id,baseQuery.id)
   if(!statement)throw Error('base missing')
  }
 }catch{failed=true}
 let marketReference:MarketReference|null=null,marketFailed=!!p.marketReference&&!referenceId
 if(referenceId){
  try{
   const source=await client.from('sipsa_latest').select('organization_id,id,source_scope,product_code,product_name,market_code,market_name,price_date,avg_cop_kg::text').eq('organization_id',org).eq('id',referenceId).maybeSingle()
   if(source.error||!source.data)throw Error('reference unavailable')
   marketReference=normalizeMarketReference(source.data,org)
  }catch{marketFailed=true}
 }
 let budget:BudgetComparison|null=null,budgetFailed=false
 const actualPins=Array.isArray(p.actual)?p.actual:p.actual?[p.actual]:[]
 if(!failed&&replay&&p.budget==='1'){
  try{budget=await loadBudgetComparison(client,org,replay.revision.scenario_id,replay.revision.revision_id,parseActualPins(actualPins));if(!budget)budgetFailed=true}catch{budgetFailed=true}
 }
 const result=replay?.projection,currency=result?.currency_code??statement?.currency_code??'COP',fmt=(v:unknown)=>formatFinancialAmount(v,currency)
 let openingSchedule:OpeningScheduleSource|null=null,openingScheduleFailed=false
 const scheduleScope=statement?.projection.ready&&statement.projection.opening_balances?{opening:statement.projection.opening_month,balances:statement.projection.opening_balances,period:statement.period_id,version:statement.classification.id}:latest&&replay&&result?{opening:result.start_month,balances:result.summary.opening_balance_sheet.buckets,scenario:replay.revision.scenario_id,revision:replay.revision.revision_id}:null
 if(!failed&&scheduleScope&&p.openingSchedule==='1')try{
  if(company.data.currency_code!==currency)throw Error('currency mismatch')
  const parts=new Intl.DateTimeFormat('en-CA',{timeZone:company.data.timezone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()),today=['year','month','day'].map(k=>parts.find(v=>v.type===k)?.value).join('-')
  const exposure=await loadPositionExposure(client,org,{kind:'all',horizon:90},currency,today)
  openingSchedule=prepareOpeningSchedule(exposure,org,currency,scheduleScope.opening,scheduleScope.balances)
 }catch{openingScheduleFailed=true}
 const scheduleHref=scheduleScope?href({...('scenario' in scheduleScope&&scheduleScope.scenario&&scheduleScope.revision?{scenario:scheduleScope.scenario,revision:scheduleScope.revision}:{period:scheduleScope.period!,version:scheduleScope.version!}),openingSchedule:'1',...(marketReference?{marketReference:marketReference.id}:{})}):null
 const count=heads.count??0,canNext=pg*size<count
 return <div className="shell"><aside><span className="brand">AGRODESPACHO</span><small>FINANCIAL INTELLIGENCE 360</small><nav><Link href={'/finance/intelligence?org='+org}>Estados históricos</Link><Link aria-current="page" href={baseHref}>Escenarios prospectivos</Link><Link href={'/finance/intelligence/budgets?org='+org}>Presupuestos</Link><Link href={'/finance/ledger/closing?org='+org}>Cierres contables</Link></nav></aside><main className="workspace"><header><div><small>{company.data.name}</small><h1>Escenarios financieros</h1><p>Simulación separada del libro oficial, con hipótesis versionadas.</p></div><Link href={baseHref}>Nuevo escenario</Link></header>
 <FinancialHero eyebrow="PROSPECTIVE INTELLIGENCE" title="Simula antes de comprometer capital." description="Cada escenario conserva su base contable, los movimientos proyectados y todas sus revisiones. La ejecución no registra operaciones reales." stats={[{label:'Escenarios guardados',value:heads.error?null:count},{label:'Revisión consultada',value:replay?.revision.revision??null},{label:'Horizonte',value:replay?replay.revision.months+' meses':null}]}/>
 {failed?<section className="panel"><p role="alert">No se pudo verificar el módulo, el escenario o su base contable. No se habilitan operaciones.</p><Link href={baseHref}>Volver a escenarios</Link></section>:<>
 {marketReference&&<section className="panel"><h2>Referencia de mercado para planificación</h2><p>{marketReference.product_name} · {marketReference.market_name} · {marketReference.price_date} · {marketReference.avg_cop_kg} COP/kg. Selecciona una base aprobada o una revisión editable para usarla como hipótesis.</p><Link href={'/operations/intelligence?'+new URLSearchParams({org,id:marketReference.id})}>Volver a la observación revisada</Link> · <Link href={baseHref}>Continuar sin referencia</Link></section>}
 {marketFailed&&<section className="panel"><p role="alert">La referencia de mercado solicitada no está disponible en la última revisión aprobada de esta empresa. Puedes continuar con hipótesis manuales.</p></section>}
 <section className="panel"><h2>Escenarios guardados</h2><NexusDataTable label="Escenarios prospectivos" scope="Última revisión de cada escenario en la página consultada." columns={[{label:'Escenario'},{label:'Revisión'},{label:'Horizonte'},{label:'Movimientos',numeric:true},{label:'Acción'}]} rows={allHeads.map(h=>({id:h.scenario_id,search:h.title,cells:[h.title,h.revision,h.months+' meses',h.event_count,<Link key={h.scenario_id} href={href({scenario:h.scenario_id,revision:h.revision_id,...(marketReference?{marketReference:marketReference.id}:{})})}>Abrir</Link>]}))}/><div className="op-buttons">{pg>1&&<Link href={href({page:String(pg-1)})}>Anterior</Link>}<span>Página {pg}</span>{canNext&&<Link href={href({page:String(pg+1)})}>Siguiente</Link>}</div></section>
 {!replay&&!statement&&<section className="panel"><h2>Seleccionar base contable aprobada</h2>{available.length?<ul>{available.map(b=><li key={b.id}><Link href={href({period:b.period_id,version:b.id,...(marketReference?{marketReference:marketReference.id}:{})})}>{b.month_start?.slice(0,7)??b.period_id} · versión {b.revision}</Link></li>)}</ul>:<p>No hay clasificaciones aprobadas. <Link href={'/finance/intelligence?org='+org}>Preparar base histórica</Link>.</p>}</section>}
 {scheduleHref&&<section className="panel"><h2>Vencimientos de apertura desde cartera y proveedores</h2><p>Opcional: consulta obligaciones actuales para preparar hipótesis de liquidación contra la base contable fija. La consulta no reconstruye auxiliares históricos. Realízala antes de introducir cambios en el editor.</p>{openingSchedule?<p role="status">Candidatos disponibles en el generador de hipótesis operativas.</p>:<Link href={scheduleHref}>Consultar obligaciones vigentes para esta base</Link>}{openingScheduleFailed&&<p role="alert">No se pudieron preparar candidatos con la fecha, moneda y cobertura requeridas. Puedes continuar con liquidaciones manuales.</p>}</section>}
 {statement&&<section className="panel"><h2>Nueva simulación · {statement.month_start.slice(0,7)} · versión {statement.classification.revision}</h2>{statement.projection.ready?<ScenarioEditor key={statement.classification.id} org={org} period={statement.period_id} classificationVersion={statement.classification.id} openingMonth={statement.projection.opening_month} currency={statement.currency_code} marketReference={marketReference} openingSchedule={openingSchedule}/>:<><p role="alert">Esta clasificación tiene impedimentos para iniciar la proyección.</p><Link href={'/finance/intelligence?'+new URLSearchParams({org,period:statement.period_id,version:statement.classification.id})}>Revisar base contable</Link></>}</section>}
 {replay&&result&&<><section className="panel"><h2>{replay.revision.title} · revisión {replay.revision.revision}</h2><p>{replay.revision.note}</p><p>Base contable fija: <Link href={'/finance/intelligence?'+new URLSearchParams({org,period:replay.revision.period_id,version:replay.revision.classification_version_id})}>Consultar clasificación aprobada</Link>.</p><FinancialStatus status={result.status==='balanced'?'approved':'pending'} label={result.status==='balanced'?'Simulación aritméticamente conciliada':result.status==='cash_shortfall'?'Déficit de efectivo':'Requiere revisión de saldos'}/><p>Estado simulado, no aprobación de inversión ni certificación contable. Motor v{replay.engine_version}.</p><MoneyCards currency={currency} items={[{label:'Efectivo final',value:result.summary.cash_flow.closing_cash,tone:'primary'},{label:'Resultado neto acumulado',value:result.summary.total_net_profit},{label:'Máximo déficit de efectivo',value:result.summary.cash_flow.maximum_funding_gap,tone:'warning'},{label:'Capital de trabajo final',value:result.summary.closing_balance_sheet.working_capital}]}/></section>
 <section className="panel"><h2>Proyección integrada por mes</h2><NexusDataTable label="Estados prospectivos mensuales" columns={[{label:'Mes'},{label:'Ingresos',numeric:true},{label:'Resultado neto',numeric:true},{label:'Activos',numeric:true},{label:'Pasivos',numeric:true},{label:'Patrimonio',numeric:true},{label:'Flujo operativo',numeric:true},{label:'Flujo inversión',numeric:true},{label:'Flujo financiación',numeric:true},{label:'Efectivo final',numeric:true},{label:'Déficit máximo',numeric:true}]} rows={result.months.map(m=>({id:m.month_start,search:m.month_start,cells:[m.month_start.slice(0,7),fmt(m.income_statement.operating_revenue),fmt(m.income_statement.net_profit),fmt(m.balance_sheet.total_assets),fmt(m.balance_sheet.total_liabilities),fmt(m.balance_sheet.total_equity),fmt(m.cash_flow.operating),fmt(m.cash_flow.investing),fmt(m.cash_flow.financing),fmt(m.cash_flow.closing_cash),fmt(m.cash_flow.funding_gap)]}))}/></section>
 {replay.revision.operating_source&&replay.operating_source&&<ScenarioOperatingSourcePanel source={replay.revision.operating_source} verified={replay.operating_source} currency={currency}/>}
 {replay.operating_source&&<AgriculturalPlanBridgePanel replay={replay} selectedMonth={p.bridgeMonth}/>}
 {budget?<ScenarioBudgetPanel comparison={budget} selectedMonth={p.budgetMonth} requestedPins={actualPins}/>:<section className="panel"><h2>Seguimiento presupuestal</h2><p><Link href={'/finance/intelligence/budgets?'+new URLSearchParams({org,scenario:replay.revision.scenario_id,revision:replay.revision.revision_id})}>Presentar esta revisión como presupuesto formal</Link></p>{budgetFailed&&<p role="alert">No se pudo verificar la comparación o las versiones reales seleccionadas. No se presentan desviaciones sin fuente verificable.</p>}<Link href={href({scenario:replay.revision.scenario_id,revision:replay.revision.revision_id,budget:'1'})}>Comparar esta revisión con la ejecución real</Link></section>}
 <IndicatorPanel projection={result}/>
 <section className="panel"><h2>Análisis de decisiones</h2><Link href={'/finance/intelligence/analysis?'+new URLSearchParams({org,scenario:replay.revision.scenario_id,revision:replay.revision.revision_id})}>Comparar esta revisión y analizar sensibilidad</Link><div className="op-buttons"><Link href={'/finance/intelligence/brief?'+new URLSearchParams({org,period:replay.revision.period_id,version:replay.revision.classification_version_id,scenario:replay.revision.scenario_id,revision:replay.revision.revision_id})}>Abrir asistente de esta revisión</Link><Link href={'/finance/intelligence/reports?'+new URLSearchParams({org,period:replay.revision.period_id,version:replay.revision.classification_version_id,scenario:replay.revision.scenario_id,revision:replay.revision.revision_id,history:'0'})}>Generar informe de esta revisión y su base</Link></div></section>
 <ScenarioLiquidityPanel org={org} scenario={replay.revision.scenario_id} revision={replay.revision.revision_id} result={result} reserve={p.reserve} cashMonth={p.cashMonth}/>
 <section className="panel"><h2>Controles de simulación</h2><p>Débitos: {fmt(result.summary.total_debit)} · Créditos: {fmt(result.summary.total_credit)}. Escrituras en el libro oficial: {result.summary.official_ledger_writes}.</p>{result.months.flatMap(m=>m.control.violations.map(v=><p role="alert" key={m.month_start+':'+v.bucket}>{v.business_date} · {bucketLabels[v.bucket]??v.bucket} · {fmt(v.balance)}{v.first_event_id?' · '+v.first_event_id:''}</p>))}<p><Link href={'/api/financial-intelligence/projection/replay?'+new URLSearchParams({org,scenario:replay.revision.scenario_id,revision:replay.revision.revision_id})}>Consultar ejecución exacta y comprobantes (JSON)</Link></p></section>
 <section className="panel"><h2>Historial de revisiones</h2><ul>{history.map(h=><li key={h.id}><Link href={href({scenario:replay.revision.scenario_id,revision:h.id})} aria-current={h.id===replay.revision.revision_id?'page':undefined}>Revisión {h.revision} · {h.title}</Link></li>)}</ul>{history.length===100&&<p>Se muestran las últimas 100 revisiones. Se conserva el historial anterior.</p>}</section>
 {latest?<section className="panel"><h2>Preparar nueva revisión</h2><ScenarioEditor key={replay.revision.revision_id} org={org} period={replay.revision.period_id} classificationVersion={replay.revision.classification_version_id} openingMonth={result.start_month} revision={replay.revision} generatedEventIds={replay.operating_source?.generated_event_ids??[]} currency={result.currency_code} marketReference={marketReference} openingSchedule={openingSchedule}/></section>:<section className="panel"><p>Esta revisión es histórica. Abre la última revisión para modificar hipótesis.</p><Link href={href({scenario:replay.revision.scenario_id})}>Abrir última revisión</Link></section>}</>}
 </>}
 </main></div>
}
