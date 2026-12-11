import Link from 'next/link'
import {redirect} from 'next/navigation'
import {supabase} from '../../../../lib/supabase'
import {BUDGET_SELECT,validateBudgetRecord,readBudget,verifyBudgetReplay,loadFormalBudgetComparison,type BudgetRecord,type FormalBudgetComparison} from '../../../../features/financial-intelligence/budget-governance.mjs'
import {replayScenarioRevision,type ScenarioReplay} from '../../../../features/financial-intelligence/scenario-replay.mjs'
import {parseActualPins} from '../../../../features/financial-intelligence/budget-comparison.mjs'
import {BudgetDecisionContextPanel} from '../../../../features/financial-intelligence/budget-decision-context-panel'
import {buildBudgetDecisionContext,compareBudgetReplacement,type BudgetDecisionContext,type BudgetReplacementComparison} from '../../../../features/financial-intelligence/budget-decision-context.mjs'
import {BudgetProposalForm,BudgetDecisionForm} from '../../../../features/financial-intelligence/budget-forms'
import {BudgetOperationalContextPanel} from '../../../../features/financial-intelligence/budget-operational-context-panel'
import {loadBudgetOperationalContext,type BudgetOperationalContext} from '../../../../features/financial-intelligence/budget-operational-context.mjs'
import {BudgetOutlookPanel} from '../../../../features/financial-intelligence/budget-outlook-panel'
import {ScenarioBudgetPanel} from '../../../../features/financial-intelligence/scenario-budget-panel'
import {FinancialHero,MoneyCards} from '../../../../features/finance/nexus-finance'
import {NexusDataTable} from '../../../../features/design/nexus-data-table'
import '../../../operations/operations.css'
export const dynamic='force-dynamic'
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const labels:Record<string,string>={pending:'Pendiente',approved:'Vigente',superseded:'Sustituido',rejected:'Rechazado',withdrawn:'Retirado'}
const filters=['all','pending','approved','superseded','rejected','withdrawn']
export default async function Budgets({searchParams}:{searchParams:Promise<{org?:string;budget?:string;scenario?:string;revision?:string;page?:string;status?:string;track?:string;budgetMonth?:string;actual?:string|string[];outlook?:string;through_month?:string;revenue_bps?:string;direct_cost_bps?:string;cash_eligible_opex_bps?:string;operational?:string;opStart?:string;opMonths?:string}>}){
 const p=await searchParams,client=await supabase(),{data:{user},error:authError}=await client.auth.getUser()
 if(authError||!user)redirect('/')
 const m=await client.from('memberships').select('organization_id,role').eq('user_id',user.id).eq('active',true).in('role',['owner','admin','accountant'])
 if(m.error)return <main className="workspace"><p role="alert">No se pudieron verificar los permisos.</p></main>
 const member=m.data?.find(x=>x.organization_id===p.org)||(!p.org?m.data?.[0]:undefined)
 if(!member)return <main className="workspace"><h1>Acceso financiero restringido</h1><p role="alert">No tienes autorización para consultar esta empresa o módulo.</p></main>
 const org=member.organization_id,href=(q:Record<string,string>={})=>'/finance/intelligence/budgets?'+new URLSearchParams({org,...q}),scenarioHref=(scenario:string,revision:string)=>'/finance/intelligence/scenarios?'+new URLSearchParams({org,scenario,revision})
 const pageNumber=Number(p.page),pg=Number.isSafeInteger(pageNumber)&&pageNumber>0?Math.min(pageNumber,1000):1,size=25,status=filters.includes(p.status??'')?p.status!:'all'
 let query=client.from('fi_budget_status').select(BUDGET_SELECT,{count:'exact'}).eq('organization_id',org)
 if(status!=='all')query=query.eq('status',status)
 const list=await query.order('proposed_at',{ascending:false}).order('id').range((pg-1)*size,pg*size-1)
 let rows:BudgetRecord[]=[],failed=!!list.error,selected:BudgetRecord|null=null,replay:ScenarioReplay|null=null,existing:BudgetRecord|null=null,overlap:BudgetRecord[]=[],comparison:FormalBudgetComparison|null=null,comparisonFailed=false
 const outlookParams=new URLSearchParams()
 for(const [key,value] of Object.entries(p)){if(Array.isArray(value))for(const item of value)outlookParams.append(key,item);else if(typeof value==='string')outlookParams.append(key,value)}
 const pins=Array.isArray(p.actual)?p.actual:p.actual?[p.actual]:[]
 try{
  if(!failed)rows=(list.data??[]).map(b=>validateBudgetRecord(b,org,b.id))
  if(p.budget){
   if(!uuid.test(p.budget))throw Error('invalid budget')
   selected=await readBudget(client,org,p.budget)
   if(!selected)throw Error('missing budget')
   try{replay=verifyBudgetReplay(selected,await replayScenarioRevision(client,org,selected.scenario_id,selected.scenario_revision_id))}catch{replay=null}
   if(p.track==='1'&&['approved','superseded'].includes(selected.status))try{comparison=await loadFormalBudgetComparison(client,org,selected.id,parseActualPins(pins));if(!comparison)comparisonFailed=true}catch{comparisonFailed=true}
  }else if(p.scenario||p.revision){
   if(!p.scenario||!p.revision||!uuid.test(p.scenario)||!uuid.test(p.revision))throw Error('invalid source')
   replay=await replayScenarioRevision(client,org,p.scenario,p.revision)
   if(!replay)throw Error('missing source')
   const [same,active]=await Promise.all([
    client.from('fi_budget_status').select(BUDGET_SELECT).eq('organization_id',org).eq('scenario_revision_id',p.revision).maybeSingle(),
    client.from('fi_budget_status').select(BUDGET_SELECT,{count:'exact'}).eq('organization_id',org).eq('status','approved').lt('start_month',replay.projection.end_month_exclusive).gt('end_month_exclusive',replay.projection.start_month).limit(37)
   ])
   if(same.error||active.error||active.count!==active.data?.length)throw Error('budget source unavailable')
   existing=same.data?validateBudgetRecord(same.data,org,same.data.id):null
   overlap=(active.data??[]).map(b=>validateBudgetRecord(b,org,b.id))
  }
 }catch{failed=true}
 let operating:BudgetOperationalContext|null=null,operatingFailed=false
 if(comparison&&p.operational==='1')try{
  if(['operational','opStart','opMonths'].some(k=>outlookParams.getAll(k).length>1))throw Error('scope')
  const company=await client.from('organizations').select('timezone,currency_code').eq('id',org).single()
  if(company.error||!company.data||company.data.currency_code!==comparison.budget.currency_code)throw Error('company')
  const parts=new Intl.DateTimeFormat('en-CA',{timeZone:company.data.timezone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()),today=['year','month','day'].map(k=>parts.find(v=>v.type===k)?.value).join('-')
  operating=await loadBudgetOperationalContext(client,comparison,today,p.opStart??comparison.budget.start_month,Number(p.opMonths??'3'))
 }catch{operatingFailed=true}
 const result=replay?.projection,replace=overlap.length===1&&result&&overlap[0].start_month===result.start_month&&overlap[0].end_month_exclusive===result.end_month_exclusive&&overlap[0].currency_code===result.currency_code?overlap[0]:null
 let decisionContext:BudgetDecisionContext|null=null,decisionContextFailed=false,replacement:BudgetReplacementComparison|null=null,replacementUnavailable=false
 if(!failed&&replay){
  try{decisionContext=buildBudgetDecisionContext(replay)}catch{decisionContextFailed=true}
  const predecessor=selected?.replaces_budget_id??(!selected?(existing?.replaces_budget_id??replace?.id??null):null)
  if(predecessor)try{
   const record=await readBudget(client,org,predecessor)
   if(!record||!['approved','superseded'].includes(record.status))throw Error('predecessor unavailable')
   const old=verifyBudgetReplay(record,await replayScenarioRevision(client,org,record.scenario_id,record.scenario_revision_id))
   replacement=compareBudgetReplacement(old,replay)
  }catch{replacementUnavailable=true}
 }
 const decisionPanel=decisionContext?<BudgetDecisionContextPanel key={decisionContext.input_sha256} context={decisionContext} replacement={replacement} replacementUnavailable={replacementUnavailable}/>:decisionContextFailed?<section className="panel"><p role="alert">No se pudo preparar el contexto complementario de evaluación. Consulta la revisión exacta antes de decidir.</p></section>:null
 return <div className="shell"><aside><span className="brand">AGRODESPACHO</span><small>FINANCIAL INTELLIGENCE 360</small><nav><Link href={'/finance/intelligence?org='+org}>Estados históricos</Link><Link href={'/finance/intelligence/scenarios?org='+org}>Escenarios prospectivos</Link><Link href={href()} aria-current="page">Presupuestos</Link></nav></aside><main className="workspace"><header><div><h1>Gobierno presupuestal</h1><p>Propuestas, decisiones independientes y versiones vigentes.</p></div><Link href={'/finance/intelligence/scenarios?org='+org}>Seleccionar escenario</Link></header>
 <FinancialHero eyebrow="BUDGET GOVERNANCE" title="Una referencia vigente, un historial íntegro." description="Una decisión fija la revisión exacta del escenario. Las sustituciones conservan el alcance original y no alteran presupuestos históricos ni el libro oficial." stats={[{label:'Registros en el filtro',value:failed?null:list.count},{label:'Estado consultado',value:selected?labels[selected.status]:null},{label:'Revisión de origen',value:replay?.revision.revision??null}]}/>
 {failed?<section className="panel"><p role="alert">No se pudo verificar el registro presupuestal. No se habilitan operaciones.</p><Link href={href()}>Volver al registro</Link></section>:<>
 <section className="panel"><h2>Registro de presupuestos</h2><form method="get"><input type="hidden" name="org" value={org}/><label>Estado<select name="status" defaultValue={status}>{filters.map(f=><option key={f} value={f}>{f==='all'?'Todos':labels[f]}</option>)}</select></label><button type="submit">Filtrar</button></form><NexusDataTable label="Historial presupuestal" columns={[{label:'Nombre'},{label:'Inicio'},{label:'Fin exclusivo'},{label:'Revisión'},{label:'Estado'},{label:'Detalle'}]} rows={rows.map(b=>({id:b.id,search:b.title,cells:[b.title,b.start_month,b.end_month_exclusive,b.scenario_revision,labels[b.status],<Link key={b.id} href={href({budget:b.id,status})}>Abrir</Link>]}))}/><div className="op-buttons">{pg>1&&<Link href={href({page:String(pg-1),status})}>Anterior</Link>}<span>Página {pg}</span>{pg*size<(list.count??0)&&<Link href={href({page:String(pg+1),status})}>Siguiente</Link>}</div></section>
 {!selected&&replay&&result&&decisionPanel}
 {replay&&result&&!selected&&<section className="panel"><h2>Presentar revisión {replay.revision.revision}</h2><p>{replay.revision.title} · {result.start_month} a {result.end_month_exclusive} (fin exclusivo) · {result.currency_code}.</p><Link href={scenarioHref(replay.revision.scenario_id,replay.revision.revision_id)}>Revisar simulación original</Link>
 {existing?<p>Esta revisión ya tiene un registro. <Link href={href({budget:existing.id})}>Consultar {labels[existing.status]}</Link>. Para presentar otra propuesta prepara una nueva revisión.</p>:overlap.length&&!replace?<p role="alert">El horizonte se superpone con un presupuesto vigente de alcance distinto. No se puede presentar una sustitución parcial.</p>:<>{replace&&<p role="status">Si se aprueba, sustituirá el presupuesto <Link href={href({budget:replace.id})}>{replace.title}</Link>. El anterior permanecerá vigente hasta la decisión.</p>}<BudgetProposalForm org={org} scenario={replay.revision.scenario_id} revision={replay.revision.revision_id} title={replay.revision.title} predecessor={replace?.id??null}/></>}
 </section>}
 {selected&&decisionPanel}
 {selected&&<section className="panel"><h2>{selected.title} · {labels[selected.status]}</h2><p>{selected.note}</p><p>Horizonte: {selected.start_month} a {selected.end_month_exclusive} (fin exclusivo). Moneda: {selected.currency_code}. Revisión de origen: {selected.scenario_revision}.</p><p>Propuesta: {selected.proposed_at} · {selected.proposed_by}.</p>{selected.decided_at&&<p>Decisión: {selected.decided_at} · {selected.decided_by}. {selected.decision_note}</p>}{selected.replaces_budget_id&&<p><Link href={href({budget:selected.replaces_budget_id})}>Consultar presupuesto anterior</Link></p>}{selected.replaced_by_budget_id&&<p><Link href={href({budget:selected.replaced_by_budget_id})}>Consultar presupuesto sustituto</Link></p>}
 <p><Link href={scenarioHref(selected.scenario_id,selected.scenario_revision_id)}>Consultar revisión fijada</Link></p>
 {result?<MoneyCards currency={result.currency_code} items={[{label:'Resultado proyectado',value:result.summary.total_net_profit},{label:'Efectivo final',value:result.summary.cash_flow.closing_cash},{label:'Déficit máximo',value:result.summary.cash_flow.maximum_funding_gap,tone:'warning'},{label:'Capital de trabajo',value:result.summary.closing_balance_sheet.working_capital}]}/>:<p role="alert">No fue posible reproducir la revisión fijada. No se habilita su aprobación ni seguimiento hasta verificarla.</p>}
 {selected.status==='pending'&&<BudgetDecisionForm org={org} id={selected.id} canReview={['owner','admin'].includes(member.role)&&user.id!==selected.proposed_by&&user.id!==selected.scenario_created_by} canApprove={!!result} canWithdraw={user.id===selected.proposed_by}/>}
 {['approved','superseded'].includes(selected.status)&&replay&&result&&<div className="op-buttons"><Link href={href({budget:selected.id,track:'1'})}>Consultar ejecución del presupuesto {selected.status==='superseded'?'histórico':'aprobado'}</Link><Link href={'/finance/intelligence/brief?'+new URLSearchParams({org,period:replay.revision.period_id,version:replay.revision.classification_version_id,scenario:selected.scenario_id,revision:selected.scenario_revision_id,budget:selected.id})}>Asistente del presupuesto y su revisión</Link><Link href={'/finance/intelligence/reports?'+new URLSearchParams({org,period:replay.revision.period_id,version:replay.revision.classification_version_id,scenario:selected.scenario_id,revision:selected.scenario_revision_id,budget:selected.id,history:'0'})}>Informe de presupuesto y revisión fijada</Link></div>}
 {comparisonFailed&&<p role="alert">No se pudo verificar la ejecución presupuestal.</p>}
 </section>}
 {comparison&&<><ScenarioBudgetPanel comparison={comparison.comparison} selectedMonth={p.budgetMonth} requestedPins={pins} formalBudget={comparison.budget}/><BudgetOutlookPanel formal={comparison} params={outlookParams} requestedPins={pins}/><section className="panel"><h2>Seguimiento operativo complementario</h2><p>Consulta los indicadores de despachos de los meses del presupuesto sin sustituir los valores contables aprobados.</p><form method="get"><input type="hidden" name="org" value={org}/><input type="hidden" name="budget" value={comparison.budget.id}/><input type="hidden" name="track" value="1"/><input type="hidden" name="operational" value="1"/>{pins.map(pin=><input key={pin} type="hidden" name="actual" value={pin}/>)}<div className="op-grid"><label>Mes inicial<select name="opStart" defaultValue={p.opStart??comparison.budget.start_month}>{comparison.comparison.months.map(m=><option key={m.month_start} value={m.month_start}>{m.month_start.slice(0,7)}</option>)}</select></label><label>Meses máximos<select name="opMonths" defaultValue={p.opMonths??'3'}>{[1,3,6,12].map(n=><option key={n} value={n}>{n}</option>)}</select></label></div><button>Consultar contexto operativo</button></form>{operatingFailed&&<p role="alert">No se pudo consultar el contexto operativo. Comprueba la ventana y la moneda de la empresa.</p>}</section>{operating&&<BudgetOperationalContextPanel context={operating}/>}</>}
 </>}
 </main></div>
}
