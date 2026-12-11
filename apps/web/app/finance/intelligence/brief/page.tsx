import Link from 'next/link'
import {redirect} from 'next/navigation'
import {supabase} from '../../../../lib/supabase'
import {loadFinancialBrief,parseBriefScope,type FinancialBrief,type BriefFinding,type BriefFact} from '../../../../features/financial-intelligence/financial-brief.mjs'
import {FinancialHero} from '../../../../features/finance/nexus-finance'
import {formatFinancialAmount} from '../../../../features/finance/financial-model.mjs'
import {NexusDataTable} from '../../../../features/design/nexus-data-table'
import '../../../operations/operations.css'
export const dynamic='force-dynamic'
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const scopeLabels={actual:'Mes contable aprobado',scenario:'Escenario prospectivo',budget:'Presupuesto y ejecución'}
const statusLabels={attention:'Requiere atención',unavailable:'Información no disponible',observed:'Observación'}
const tones={attention:'warning',unavailable:'neutral',observed:'info'}
type Base={period_id:string;version_id:string;revision:number;month_start:string;currency_code:string}
type Head={scenario_id:string;revision_id:string;revision:number;title:string;months:number}
type Budget={id:string;title:string;status:string;start_month:string;end_month_exclusive:string}
function Findings({brief}:{brief:FinancialBrief}){
 const org=brief.organization_id,a=brief.actual,r=brief.projected,b=brief.budgeted
 const link=(path:string,query:Record<string,string>={})=>path+'?'+new URLSearchParams({org,...query})
 const actual=link('/finance/intelligence',{period:a.period_id,version:a.classification_version_id})
 const scenario=r?link('/finance/intelligence/scenarios',{scenario:r.scenario_id,revision:r.revision_id}):link('/finance/intelligence/scenarios')
 const analysis=r?link('/finance/intelligence/analysis',{scenario:r.scenario_id,revision:r.revision_id}):link('/finance/intelligence/analysis')
 const actions:Record<BriefFinding['action'],{href:string;label:string}>={treasury:{href:link('/finance/treasury'),label:'Consultar tesorería'},liquidity:{href:link('/finance/liquidity'),label:'Consultar liquidez'},statements:{href:actual,label:'Consultar estado aprobado y controles'},scenarios:{href:scenario,label:'Consultar escenarios y sus hipótesis'},scenario_liquidity:{href:analysis,label:'Analizar liquidez prospectiva'},seasonal_financing:{href:r?link('/finance/intelligence/seasonal-financing',{scenario:r.scenario_id,revision:r.revision_id}):link('/finance/intelligence/seasonal-financing'),label:'Consultar financiación y servicio de deuda'}, budgets:{href:b?link('/finance/intelligence/budgets',{budget:b.id}):link('/finance/intelligence/budgets'),label:'Consultar presupuesto y ejecución'}}
 const fmt=(v:BriefFact)=>v.value===null?'—':v.unit==='money'?formatFinancialAmount(v.value,brief.currency_code):v.unit==='count'?new Intl.NumberFormat('es-CO').format(Number(v.value)):v.value
 return <>{(['actual','scenario','budget'] as const).map(scope=>{
  const items=brief.findings.filter(f=>f.scope===scope)
  if(!items.length)return null
  return <section className="panel" key={scope}><h2>{scopeLabels[scope]}</h2>{scope==='actual'?<p>Mes {a.month_start.slice(0,7)} · clasificación v{a.classification_revision}. <Link href={actual}>Fuente aprobada exacta.</Link></p>:scope==='scenario'&&r?<p>{r.title} · v{r.revision} · {r.start_month} a {r.end_month_exclusive} (fin exclusivo). <Link href={scenario}>Consultar revisión.</Link></p>:b?<p>{b.title} · {b.start_month} a {b.end_month_exclusive} (fin exclusivo). {b.status==='superseded'?'Presupuesto sustituido; comparación histórica.':'Presupuesto aprobado.'}</p>:null}
  <div className="nx-eco-card-grid">{items.map(f=><article className="nx-eco-card" key={f.key}><span className="nx-op-record-status" data-tone={tones[f.status]}><span className="nx-op-status-dot" aria-hidden="true"/>{statusLabels[f.status]}</span><h3>{f.title}</h3><p>{f.detail}</p>{f.facts.length>0&&<dl className="nx-eco-facts">{f.facts.map((v,i)=><div key={i}><dt>{v.label}</dt><dd>{fmt(v)}</dd></div>)}</dl>}<Link href={r&&f.key.startsWith('scenario_agricultural_')&&f.key!=='scenario_agricultural_bridge'?scenario+'#agricultural-bridge':actions[f.action].href}>{r&&f.key.startsWith('scenario_agricultural_')&&f.key!=='scenario_agricultural_bridge'?'Consultar puente agrícola de la revisión':actions[f.action].label} →</Link></article>)}</div></section>
 })}{r&&<section className="panel"><h2>Trayectoria de caja simulada</h2><NexusDataTable label="Caja y reserva mensual" columns={[{label:'Mes'},{label:'Caja mínima',numeric:true},{label:'Caja de cierre',numeric:true},{label:'Déficit frente a cero',numeric:true},{label:'Brecha de reserva',numeric:true}]} rows={r.months.map(m=>({id:m.month_start,search:m.month_start,cells:[m.month_start.slice(0,7),formatFinancialAmount(m.minimum_cash,brief.currency_code),formatFinancialAmount(m.closing_cash,brief.currency_code),formatFinancialAmount(m.funding_gap,brief.currency_code),formatFinancialAmount(m.reserve_gap,brief.currency_code)]}))}/></section>}
 {b&&<section className="panel"><h2>Versiones reales utilizadas para el presupuesto</h2><NexusDataTable label="Fuentes de ejecución" columns={[{label:'Mes'},{label:'Estado de comparabilidad'},{label:'Fuente aprobada'}]} rows={b.actual_sources.map(s=>({id:s.month_start,search:s.month_start+' '+s.status,cells:[s.month_start.slice(0,7),({comparable:'Comparable',not_comparable:'No comparable',no_close_snapshot:'Sin cierre',no_approved_classification:'Sin aprobación'} as Record<string,string>)[s.status]??s.status,s.period_id&&s.classification_version_id?<Link href={link('/finance/intelligence',{period:s.period_id,version:s.classification_version_id})}>Consultar</Link>:'—']}))}/></section>}
 <section className="panel"><h2>Reproducibilidad</h2><p><Link href={link('/finance/intelligence/reports',{period:a.period_id,version:a.classification_version_id,...(r?{scenario:r.scenario_id,revision:r.revision_id,reserve:r.reserve}:{}),...(b?{budget:b.id}:{})})}>Generar informe gerencial completo de estas fuentes →</Link></p><p>Huella del contenido calculado: <code>{brief.fingerprint}</code></p><Link href={link('/api/financial-intelligence/brief',{period:a.period_id,version:a.classification_version_id,...(r?{scenario:r.scenario_id,revision:r.revision_id,reserve:r.reserve}:{}),...(b?{budget:b.id}:{})})}>Consultar síntesis y evidencias exactas (JSON)</Link><p>Las clasificaciones del mes y los escenarios quedan fijados en el enlace. La ejecución presupuestaria puede incorporar nuevas revisiones aprobadas; la huella identifica el cálculo observado.</p></section>
 </>
}
export default async function BriefPage({searchParams}:{searchParams:Promise<Record<string,string|string[]|undefined>>}){
 const raw=await searchParams,q=new URLSearchParams()
 for(const [k,v] of Object.entries(raw)){if(Array.isArray(v))for(const value of v)q.append(k,value);else if(typeof v==='string')q.append(k,v)}
 const client=await supabase(),{data:{user},error}=await client.auth.getUser()
 if(error||!user)redirect('/')
 const members=await client.from('memberships').select('organization_id').eq('user_id',user.id).eq('active',true).in('role',['owner','admin','accountant'])
 if(members.error)return <main className="workspace"><p role="alert">No se pudieron verificar los permisos.</p></main>
 const requested=q.get('org'),member=requested?members.data?.find(m=>m.organization_id===requested):members.data?.length===1?members.data[0]:undefined
 if(!member||q.getAll('org').length>1)return <main className="workspace"><h1>Selecciona una empresa autorizada</h1><Link href="/">Mis empresas</Link></main>
 const org=member.organization_id,href=(extra:Record<string,string>={})=>'/finance/intelligence/brief?'+new URLSearchParams({org,...extra})
 const [company,closed,versions]=await Promise.all([client.from('organizations').select('name,currency_code').eq('id',org).single(),client.from('ledger_close_snapshots').select('period_id,month_start,currency_code').eq('organization_id',org).order('month_start',{ascending:false}).limit(120),client.from('fi_classification_status').select('id,period_id,revision',{count:'exact'}).eq('organization_id',org).eq('status','approved').order('created_at',{ascending:false}).order('id').limit(200)])
 const failed=!!(company.error||closed.error||versions.error),bases:Base[]=[]
 if(!failed)for(const m of closed.data??[])for(const v of (versions.data??[]).filter(v=>v.period_id===m.period_id).sort((a,b)=>b.revision-a.revision))bases.push({period_id:m.period_id,version_id:v.id,revision:v.revision,month_start:m.month_start,currency_code:m.currency_code})
 let period=q.get('period'),version=q.get('version'),selected:Base|undefined,message:string|null=null
 let scenario=q.get('scenario'),revision=q.get('revision')
 try{
  if(failed)throw Error('source unavailable')
  if(['period','version','base','ref','scenario','revision','budget','reserve'].some(k=>q.getAll(k).length>1))throw Error('ambiguous scope')
  const base=q.get('base')
  if(base!==null){if(period!==null||version!==null)throw Error('ambiguous base');const parts=base.split(':');if(parts.length!==2)throw Error('invalid base');[period,version]=parts}
  const ref=q.get('ref')
  if(ref!==null){if(scenario!==null||revision!==null)throw Error('ambiguous scenario');if(ref){const parts=ref.split(':');if(parts.length!==2)throw Error('invalid scenario');[scenario,revision]=parts}}
  if(period!==null&&!uuid.test(period)||version!==null&&!uuid.test(version)||version!==null&&!period)throw Error('invalid source')
  selected=period?bases.find(b=>b.period_id===period&&(!version||b.version_id===version)):bases[0]
  if((period||version)&&!selected)throw Error('source not found')
 }catch{message='No se pudo identificar una fuente contable aprobada válida.'}
 let heads:Head[]=[],budgets:Budget[]=[],optionalError=false,brief:FinancialBrief|null=null
 if(selected&&!message){
  const base=selected
  const [h,b]=await Promise.all([client.from('fi_scenario_heads').select('scenario_id,revision_id,revision,title,months').eq('organization_id',org).eq('period_id',base.period_id).eq('classification_version_id',base.version_id).order('created_at',{ascending:false}).order('scenario_id').limit(100),client.from('fi_budget_status').select('id,title,status,start_month,end_month_exclusive').eq('organization_id',org).eq('currency_code',base.currency_code).in('status',['approved','superseded']).order('proposed_at',{ascending:false}).order('id').limit(100)])
  heads=h.error?[]:(h.data??[]) as Head[];budgets=b.error?[]:(b.data??[]) as Budget[];optionalError=!!(h.error||b.error)
  try{
   const scope=parseBriefScope(new URLSearchParams({org,period:base.period_id,version:base.version_id,scenario:scenario??'',revision:revision??'',budget:q.get('budget')??'',reserve:q.get('reserve')??'0.00'}))
   brief=await loadFinancialBrief(client,scope)
   if(!brief)throw Error('missing source')
  }catch{message='No se pudo conciliar la síntesis con las fuentes seleccionadas. Comprueba las revisiones y los permisos.'}
 }
 const selectedRef=scenario&&revision?scenario+':'+revision:''
 const options=brief?.projected&&!heads.some(h=>h.revision_id===brief?.projected?.revision_id)?[{scenario_id:brief.projected.scenario_id,revision_id:brief.projected.revision_id,revision:brief.projected.revision,title:brief.projected.title,months:brief.projected.months.length},...heads]:heads
 const budgetOptions=brief?.budgeted&&!budgets.some(b=>b.id===brief?.budgeted?.id)?[{id:brief.budgeted.id,title:brief.budgeted.title,status:brief.budgeted.status,start_month:brief.budgeted.start_month,end_month_exclusive:brief.budgeted.end_month_exclusive},...budgets]:budgets
 return <div className="shell"><aside><span className="brand">AGRODESPACHO</span><small>FINANCIAL INTELLIGENCE 360</small><nav><Link href={'/finance/intelligence?org='+org}>Estados históricos</Link><Link href={'/finance/intelligence/analysis?org='+org}>Decisiones</Link><Link href={'/finance/intelligence/budgets?org='+org}>Presupuestos</Link><Link aria-current="page" href={href()}>Asistente financiero</Link><Link href={'/?org='+org}>Centro de operaciones</Link></nav></aside><main className="workspace"><header><div><small>{company.data?.name}</small><h1>Asistente financiero</h1><p>Síntesis explicable de resultados, liquidez y control presupuestal.</p></div></header>
 <FinancialHero eyebrow="NEXUS / DECISION INTELLIGENCE" title="Convierte información en decisiones verificables." description="Observaciones derivadas de reglas deterministas, con evidencia y enlaces a sus fuentes. Sin conclusiones automáticas de solvencia, puntuaciones inventadas ni acciones sobre los libros." stats={[{label:'Requiere atención',value:brief?.counts.attention??null},{label:'Datos no disponibles',value:brief?.counts.unavailable??null},{label:'Observaciones',value:brief?.counts.observed??null}]}/>
 <section className="panel"><h2>1 · Base aprobada</h2>{bases.length?<form method="get"><input type="hidden" name="org" value={org}/><label>Mes y clasificación<select name="base" required defaultValue={selected?selected.period_id+':'+selected.version_id:''}><option value="">Seleccionar</option>{bases.map(b=><option key={b.version_id} value={b.period_id+':'+b.version_id}>{b.month_start.slice(0,7)} · v{b.revision} · {b.currency_code}</option>)}</select></label><button>Consultar base</button></form>:<p>{failed?'No se pudo consultar la base financiera.':'No hay cierres con clasificación aprobada disponibles.'} <Link href={'/finance/intelligence?org='+org}>Abrir estados históricos.</Link></p>}<p>El selector muestra hasta 120 cierres y 200 clasificaciones recientes. Se elige una revisión exacta, no una mezcla de meses.</p></section>
 {selected&&<section className="panel"><h2>2 · Fuentes complementarias opcionales</h2><form method="get"><input type="hidden" name="org" value={org}/><input type="hidden" name="period" value={selected.period_id}/><input type="hidden" name="version" value={selected.version_id}/><div className="op-grid"><label>Escenario con la misma base<select name="ref" defaultValue={selectedRef}><option value="">Sin escenario</option>{options.map(h=><option key={h.revision_id} value={h.scenario_id+':'+h.revision_id}>{h.title} · v{h.revision} · {h.months} meses</option>)}</select></label><label>Presupuesto aprobado o sustituido<select name="budget" defaultValue={q.get('budget')??''}><option value="">Sin presupuesto</option>{budgetOptions.map(b=><option key={b.id} value={b.id}>{b.title} · {b.start_month.slice(0,7)} · {b.status==='superseded'?'Sustituido':'Aprobado'}</option>)}</select></label><label>Reserva mínima del escenario ({selected.currency_code})<input name="reserve" inputMode="decimal" pattern="[0-9]{1,22}([.][0-9]{1,2})?" maxLength={25} defaultValue={q.get('reserve')??'0.00'} required/></label></div><button>Preparar síntesis</button></form><p>Los dos registros son opcionales. El presupuesto conserva su propio horizonte y no se mezcla con el mes contable. La reserva se utiliza únicamente cuando se selecciona un escenario.</p>{optionalError&&<p role="status">Algún catálogo complementario no está disponible; puedes consultar la base sin esas fuentes.</p>}</section>}
 {message&&<p role="alert">{message} <Link href={href()}>Restablecer selección.</Link></p>}
 {brief&&<Findings brief={brief}/>}
 <section className="panel"><p>El asistente utiliza exclusivamente reglas financieras explícitas y no consulta servicios de inteligencia artificial externos. Sus observaciones no constituyen auditoría, certificación de solvencia, autorización de gasto ni asesoría financiera personalizada.</p></section>
 </main></div>
}
