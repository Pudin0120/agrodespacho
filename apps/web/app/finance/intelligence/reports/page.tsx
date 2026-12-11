import Link from 'next/link'
import {redirect} from 'next/navigation'
import {supabase} from '../../../../lib/supabase'
import {loadFinancialReport,parseReportScope,type FinancialReport,type ReportSection,type ReportRow,type ReportColumn} from '../../../../features/financial-intelligence/financial-report.mjs'
import {FinancialReportExport} from '../../../../features/financial-intelligence/financial-report-export'
import {FinancialHero} from '../../../../features/finance/nexus-finance'
import {formatFinancialAmount} from '../../../../features/finance/financial-model.mjs'
import {NexusDataTable} from '../../../../features/design/nexus-data-table'
import '../../../operations/operations.css'
import '../../../../features/financial-intelligence/financial-report.css'
export const dynamic='force-dynamic'
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const units:Record<string,string>={money:'Moneda',percent:'Porcentaje',multiple:'Veces',days:'Días',count:'Cantidad',date:'Fecha',text:'Texto'}
const blockerLabels:Record<string,string>={incomplete_months:'Faltan meses cerrados o clasificados',multiple_currencies:'Monedas distintas',classification_or_account_continuity_changed:'Cambios de clasificación o continuidad contable'}
type Base={period_id:string;version_id:string;revision:number;month_start:string;currency_code:string}
type Head={scenario_id:string;revision_id:string;revision:number;title:string}
type Budget={id:string;title:string;status:string;start_month:string}
const dateLabel=(v:string)=>v.slice(0,7)
function effectiveUnit(s:ReportSection,row:ReportRow,c:ReportColumn){
 return c.key==='value'&&['indicators','findings'].includes(s.id)?row.values.unit??'text':c.unit
}
function cell(s:ReportSection,row:ReportRow,c:ReportColumn,currency:string){
 const v=row.values[c.key],unit=effectiveUnit(s,row,c)
 if(v===null)return '—'
 if(c.key==='unit')return units[v]??v
 if(unit==='money'){
  const code=['history','capital_history'].includes(s.id)?row.values.currency:currency
  return code&&/^[A-Z]{3}$/.test(code)?formatFinancialAmount(v,code):v
 }
 if(unit==='percent')return v+' %'
 if(unit==='multiple')return v+' ×'
 if(unit==='days')return v+' días'
 return v
}
function ReportTables({report}:{report:FinancialReport}){
 return <>{report.sections.map(s=><section className="panel fi-report-section" id={'report-'+s.id} key={s.id}><h2>{s.title}</h2><p>{s.description}</p>
 <div className="fi-report-screen-table"><NexusDataTable label={s.title} columns={s.columns.map(c=>({label:c.label,numeric:c.unit!=='text'}))} rows={s.rows.map(r=>({id:r.id,search:Object.values(r.values).filter(v=>v!==null).join(' '),cells:s.columns.map(c=>cell(s,r,c,report.currency_code))}))}/></div>
 <table className="fi-report-print-table"><thead><tr>{s.columns.map(c=><th scope="col" key={c.key}>{c.label}</th>)}</tr></thead><tbody>{s.rows.map(r=><tr key={r.id}>{s.columns.map(c=><td key={c.key} data-numeric={['money','percent','multiple','days','count'].includes(effectiveUnit(s,r,c))}>{cell(s,r,c,report.currency_code)}</td>)}</tr>)}{!s.rows.length&&<tr><td colSpan={s.columns.length}>Sin registros disponibles.</td></tr>}</tbody></table>
 </section>)}</>
}
function Provenance({report}:{report:FinancialReport}){
 const s=report.sources,org=report.organization_id
 const history=s.history,budget=s.budget,scenario=s.scenario
 const rows=[...(history?.months??[]).map(m=>({id:'history:'+m.month_start,kind:'Histórico',month:m.month_start,status:m.status,period:m.period_id,version:m.classification_version_id})),...(budget?.actual_sources??[]).map(m=>({id:'budget:'+m.month_start,kind:'Ejecución presupuestaria',month:m.month_start,status:m.status,period:m.period_id,version:m.classification_version_id}))]
 const states:Record<string,string>={approved:'Aprobado',comparable:'Comparable',not_comparable:'No comparable',no_close_snapshot:'Sin cierre',no_approved_classification:'Sin aprobación'}
 return <section className="panel fi-report-provenance"><h2>Fuentes y controles</h2><dl className="nx-eco-facts"><div><dt>Clasificación del mes</dt><dd><Link href={'/finance/intelligence?'+new URLSearchParams({org,period:s.actual.period_id,version:s.actual.classification_version_id})}>v{s.actual.classification_revision} · {s.actual.classification_version_id}</Link></dd></div><div><dt>Comprobantes en cierre</dt><dd>{report.controls.voucher_count}</dd></div><div><dt>Cuentas clasificadas</dt><dd>{report.controls.account_count}</dd></div><div><dt>Apertura prospectiva</dt><dd>{report.controls.projection_ready?'Disponible':'Con bloqueos'}</dd></div><div><dt>Compensación de compras</dt><dd>{formatFinancialAmount(report.controls.clearing.purchase,report.currency_code)}</dd></div><div><dt>Compensación de consignaciones</dt><dd>{formatFinancialAmount(report.controls.clearing.consignment,report.currency_code)}</dd></div></dl>
 {report.controls.projection_blockers.length>0&&<p>Bloqueos: {report.controls.projection_blockers.join(' · ')}</p>}{report.controls.warnings.map((w,i)=><p key={i}>Control: {w.code} · {w.bucket} · {formatFinancialAmount(w.amount,report.currency_code)}</p>)}
 {history&&<><h3>Continuidad histórica</h3><p>{history.approved_months} de {history.month_count} meses aprobados. {history.blockers.length?history.blockers.map(k=>blockerLabels[k]??k).join(' · '):'Ventana comparable.'}</p></>}
 {scenario&&<><h3>Revisión prospectiva</h3><p><Link href={'/finance/intelligence/scenarios?'+new URLSearchParams({org,scenario:scenario.scenario_id,revision:scenario.revision_id})}>{scenario.title} · v{scenario.revision}</Link> · {scenario.start_month} a {scenario.end_month_exclusive} (fin exclusivo). Huella: <code>{scenario.input_sha256}</code></p></>}
 {budget&&<><h3>Presupuesto</h3><p><Link href={'/finance/intelligence/budgets?'+new URLSearchParams({org,budget:budget.id})}>{budget.title}</Link> · {budget.status==='superseded'?'Sustituido':'Aprobado'} · {budget.coverage.comparable_months} de {budget.coverage.horizon_months} meses comparables; prefijo continuo: {budget.coverage.continuous_prefix_months}.</p><p>Revisión: <code>{budget.scenario_revision_id}</code> · Huella: <code>{budget.input_sha256}</code></p></>}
 {rows.length>0&&<><div className="fi-report-screen-table"><NexusDataTable label="Trazabilidad por mes" columns={[{label:'Origen'},{label:'Mes'},{label:'Estado'},{label:'Fuente'}]} rows={rows.map(r=>({id:r.id,search:r.kind+' '+r.month,cells:[r.kind,dateLabel(r.month),states[r.status]??r.status,r.period&&r.version?<Link href={'/finance/intelligence?'+new URLSearchParams({org,period:r.period,version:r.version})}>Consultar versión</Link>:'—']}))}/></div><table className="fi-report-print-table"><thead><tr><th>Origen</th><th>Mes</th><th>Estado</th><th>Clasificación exacta</th></tr></thead><tbody>{rows.map(r=><tr key={r.id}><td>{r.kind}</td><td>{r.month}</td><td>{states[r.status]??r.status}</td><td>{r.version??'—'}</td></tr>)}</tbody></table></>}
 <p>Huella de contenido: <code>{report.fingerprint}</code></p><p>La huella identifica esta representación calculada; no es una firma digital ni una certificación de auditoría. Los archivos exportados conservan los valores y referencias de esta vista.</p></section>
}
export default async function ReportsPage({searchParams}:{searchParams:Promise<Record<string,string|string[]|undefined>>}){
 const raw=await searchParams,q=new URLSearchParams()
 for(const [k,v] of Object.entries(raw)){if(Array.isArray(v))for(const item of v)q.append(k,item);else if(typeof v==='string')q.append(k,v)}
 const client=await supabase(),{data:{user},error}=await client.auth.getUser()
 if(error||!user)redirect('/')
 const members=await client.from('memberships').select('organization_id').eq('user_id',user.id).eq('active',true).in('role',['owner','admin','accountant'])
 if(members.error)return <main className="workspace"><p role="alert">No se pudieron verificar los permisos.</p></main>
 const requested=q.get('org'),member=requested?members.data?.find(m=>m.organization_id===requested):members.data?.length===1?members.data[0]:undefined
 if(!member||q.getAll('org').length>1)return <main className="workspace"><h1>Selecciona una empresa autorizada</h1><Link href="/">Mis empresas</Link></main>
 const org=member.organization_id,href=(extra:Record<string,string>={})=>'/finance/intelligence/reports?'+new URLSearchParams({org,...extra})
 const [company,closes,versions]=await Promise.all([client.from('organizations').select('name,currency_code').eq('id',org).single(),client.from('ledger_close_snapshots').select('period_id,month_start,currency_code').eq('organization_id',org).order('month_start',{ascending:false}).limit(120),client.from('fi_classification_status').select('id,period_id,revision').eq('organization_id',org).eq('status','approved').order('created_at',{ascending:false}).order('id').limit(200)])
 const bases:Base[]=[],sourceError=!!(company.error||closes.error||versions.error)
 if(!sourceError)for(const c of closes.data??[])for(const v of (versions.data??[]).filter(v=>v.period_id===c.period_id).sort((a,b)=>b.revision-a.revision))bases.push({period_id:c.period_id,version_id:v.id,revision:v.revision,month_start:c.month_start,currency_code:c.currency_code})
 let period=q.get('period'),version=q.get('version'),scenario=q.get('scenario'),revision=q.get('revision'),selected:Base|undefined,report:FinancialReport|null=null,message:string|null=null
 let history=q.get('history')??'12',heads:Head[]=[],budgets:Budget[]=[],optionalError=false
 try{
  if(sourceError)throw Error('source unavailable')
  if(['period','version','base','scenario','revision','ref','budget','history','reserve'].some(k=>q.getAll(k).length>1))throw Error('ambiguous selection')
  const base=q.get('base')
  if(base!==null){if(period!==null||version!==null)throw Error('ambiguous base');const parts=base.split(':');if(parts.length!==2)throw Error('invalid base');[period,version]=parts}
  const ref=q.get('ref')
  if(ref!==null){if(scenario!==null||revision!==null)throw Error('ambiguous scenario');if(ref){const parts=ref.split(':');if(parts.length!==2)throw Error('invalid scenario');[scenario,revision]=parts}}
  if((period!==null&&!uuid.test(period))||(version!==null&&!uuid.test(version))||(version!==null&&!period)||!['0','3','6','12','24','36'].includes(history))throw Error('invalid scope')
  selected=period?bases.find(b=>b.period_id===period&&(!version||b.version_id===version)):bases[0]
  if(!selected&&period&&version){
   const [p,v]=await Promise.all([client.from('ledger_close_snapshots').select('period_id,month_start,currency_code').eq('organization_id',org).eq('period_id',period).maybeSingle(),client.from('fi_classification_status').select('id,period_id,revision').eq('organization_id',org).eq('id',version).eq('period_id',period).eq('status','approved').maybeSingle()])
   if(!p.error&&!v.error&&p.data&&v.data){selected={period_id:p.data.period_id,month_start:p.data.month_start,currency_code:p.data.currency_code,version_id:v.data.id,revision:v.data.revision};bases.unshift(selected)}
  }
  if(period&&!selected)throw Error('missing base')
  if(selected){
   const base=selected
   const [h,b]=await Promise.all([client.from('fi_scenario_heads').select('scenario_id,revision_id,revision,title').eq('organization_id',org).eq('period_id',base.period_id).eq('classification_version_id',base.version_id).order('created_at',{ascending:false}).order('scenario_id').limit(100),client.from('fi_budget_status').select('id,title,status,start_month').eq('organization_id',org).eq('currency_code',base.currency_code).in('status',['approved','superseded']).order('proposed_at',{ascending:false}).order('id').limit(100)])
   heads=h.error?[]:(h.data??[]) as Head[];budgets=b.error?[]:(b.data??[]) as Budget[];optionalError=!!(h.error||b.error)
   const scopeParams=new URLSearchParams({org,period:base.period_id,version:base.version_id,scenario:scenario??'',revision:revision??'',budget:q.get('budget')??'',reserve:q.get('reserve')??'0.00',history})
   for(const pin of q.getAll('actual_pin'))scopeParams.append('actual_pin',pin)
   report=await loadFinancialReport(client,parseReportScope(scopeParams))
   if(!report)throw Error('report unavailable')
  }
 }catch{message='No se pudo generar un informe conciliado para las fuentes seleccionadas. Verifica los cierres, revisiones y permisos.'}
 const r=report?.sources.scenario,b=report?.sources.budget
 if(r&&!heads.some(h=>h.revision_id===r.revision_id))heads.unshift({scenario_id:r.scenario_id,revision_id:r.revision_id,revision:r.revision,title:r.title})
 if(b&&!budgets.some(x=>x.id===b.id))budgets.unshift({id:b.id,title:b.title,status:b.status,start_month:b.start_month})
 return <div className="shell fi-report-shell"><aside><span className="brand">AGRODESPACHO</span><small>FINANCIAL INTELLIGENCE 360</small><nav><Link href={'/finance/intelligence?org='+org}>Estados históricos</Link><Link href={'/finance/intelligence/brief?org='+org}>Asistente financiero</Link><Link href={'/finance/intelligence/budgets?org='+org}>Presupuestos</Link><Link aria-current="page" href={href()}>Informes gerenciales</Link><Link href={'/?org='+org}>Centro de operaciones</Link></nav></aside><main className="workspace"><header><div><small>{company.data?.name}</small><h1>Informes financieros gerenciales</h1><p>Estados, historia, escenarios, ejecución y evidencias en una sola vista.</p></div></header>
 <div className="fi-report-no-print"><FinancialHero eyebrow="NEXUS / MANAGEMENT REPORTING" title="Una visión financiera, con fuentes verificables." description="Consolida información aprobada y prospectiva manteniendo el alcance de cada fuente. Exporta el informe observado sin volver a calcular sus cifras." stats={[{label:'Secciones',value:report?.sections.length??null},{label:'Mes histórico',value:selected?dateLabel(selected.month_start):null},{label:'Estado',value:report?'Conciliado':message?'No disponible':'Sin base'}]}/></div>
 <section className="panel fi-report-no-print"><h2>1 · Elegir cierre contable</h2>{bases.length?<form method="get"><input type="hidden" name="org" value={org}/><label>Mes y versión aprobada<select name="base" required defaultValue={selected?selected.period_id+':'+selected.version_id:''}><option value="">Seleccionar</option>{bases.map(x=><option key={x.version_id} value={x.period_id+':'+x.version_id}>{dateLabel(x.month_start)} · v{x.revision} · {x.currency_code}</option>)}</select></label><button>Seleccionar cierre</button></form>:<p>{sourceError?'No se pudieron consultar las fuentes.':'No hay clasificaciones aprobadas.'} <Link href={'/finance/intelligence?org='+org}>Consultar estados históricos.</Link></p>}</section>
 {selected&&<section className="panel fi-report-no-print"><h2>2 · Alcance del informe</h2><form method="get"><input type="hidden" name="org" value={org}/><input type="hidden" name="period" value={selected.period_id}/><input type="hidden" name="version" value={selected.version_id}/><div className="op-grid"><label>Historia mensual<select name="history" defaultValue={history}>{[0,3,6,12,24,36].map(n=><option key={n} value={n}>{n===0?'Sin serie histórica':n+' meses'}</option>)}</select></label><label>Revisión prospectiva<select name="ref" defaultValue={scenario&&revision?scenario+':'+revision:''}><option value="">Sin escenario</option>{heads.map(h=><option key={h.revision_id} value={h.scenario_id+':'+h.revision_id}>{h.title} · v{h.revision}</option>)}</select></label><label>Presupuesto<select name="budget" defaultValue={q.get('budget')??''}><option value="">Sin presupuesto</option>{budgets.map(b=><option key={b.id} value={b.id}>{b.title} · {dateLabel(b.start_month)} · {b.status==='superseded'?'Sustituido':'Aprobado'}</option>)}</select></label><label>Reserva prospectiva ({selected.currency_code})<input name="reserve" required inputMode="decimal" pattern="[0-9]{1,22}([.][0-9]{1,2})?" maxLength={25} defaultValue={q.get('reserve')??'0.00'}/></label></div><button>Generar informe</button></form>{q.getAll('actual_pin').length>0&&<p>La consulta actual contiene versiones de ejecución fijadas. Al aplicar filtros se utilizarán las últimas versiones aprobadas disponibles.</p>}{optionalError&&<p role="status">Algunos catálogos complementarios no están disponibles. El cierre aprobado puede consultarse independientemente.</p>}</section>}
 {message&&<section className="panel fi-report-no-print"><p role="alert">{message}</p><Link href={href()}>Restablecer selección</Link></section>}
 {report&&<><FinancialReportExport report={report}/><div className="fi-report-document"><section className="panel fi-report-cover"><span>AGRO / NEXUS · FINANCIAL INTELLIGENCE 360</span><h2>{company.data?.name??'Empresa autorizada'} — Informe financiero gerencial</h2><p>Mes aprobado: {dateLabel(report.sources.actual.month_start)} · Clasificación v{report.sources.actual.classification_revision} · Moneda del cierre: {report.currency_code}.</p><p>Información gerencial interna. Los resultados históricos, prospectivos y presupuestarios mantienen alcances independientes. No constituye un estado financiero estatutario, certificación ni auditoría.</p><p>Huella: <code>{report.fingerprint}</code></p><nav className="fi-report-index fi-report-no-print" aria-label="Índice del informe">{report.sections.map(s=><a href={'#report-'+s.id} key={s.id}>{s.title}</a>)}</nav></section><ReportTables report={report}/><Provenance report={report}/></div></>}
 </main></div>
}
