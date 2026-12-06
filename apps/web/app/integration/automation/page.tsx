import Link from 'next/link'
import {redirect} from 'next/navigation'
import {supabase} from '../../../lib/supabase'
import {RuleConfiguration,RuleRun,AlertAcknowledge,type Rule} from '../../../features/integration/automation-forms'
import '../../operations/operations.css'
export const dynamic='force-dynamic'
const definitions=[['receivable_overdue','Cartera vencida','/finance/treasury'],['fiscal_due','Obligaciones fiscales próximas o vencidas','/finance/tax/obligations'],['dispatch_overdue','Despachos atrasados','/operations'],['ocr_failed','Extracciones OCR fallidas','/evidence/ocr'],['incident_overdue','Incidencias fiscales vencidas','/finance/documents/incidents']] as const
const statuses:Record<string,string>={open:'Abierta',acknowledged:'En seguimiento',resolved:'Resuelta'}
const results:Record<string,string>={success:'Completada',partial:'Parcial: quedan candidatos',failed:'Fallida'}
const date=(v:string|null)=>v?new Intl.DateTimeFormat('es-CO',{dateStyle:'short',timeStyle:'short',timeZone:'America/Bogota'}).format(new Date(v)):'—'
type Alert={id:string;rule_id:string;source_id:string;source_label:string;source_due_at:string|null;status:string;revision:number;generation:number;first_seen_at:string;acknowledgement:string|null;resolved_at:string|null}
export default async function Automation({searchParams}:{searchParams:Promise<{org?:string;tab?:string;state?:string;page?:string}>}){
 const params=await searchParams,client=await supabase(),{data:{user}}=await client.auth.getUser()
 if(!user)redirect('/')
 const {data:members,error:memberError}=await client.from('memberships').select('organization_id,role').eq('user_id',user.id).eq('active',true).in('role',['owner','admin','accountant'])
 if(memberError)return <main className="workspace"><p role="alert">No se pudo verificar el acceso.</p></main>
 const member=members?.find(m=>m.organization_id===params.org)||(!params.org?members?.[0]:undefined)
 if(!member)redirect('/')
 const org=member.organization_id,admin=['owner','admin'].includes(member.role),tab=params.tab==='rules'||params.tab==='runs'?params.tab:'alerts',state=params.state==='all'||Object.prototype.hasOwnProperty.call(statuses,params.state??'')?params.state!:'open'
 const n=Number(params.page),page=Number.isSafeInteger(n)&&n>0?Math.min(n,10000):1,size=25
 const href=(t:string,s=state,p=1)=>'/integration/automation?'+new URLSearchParams({org,tab:t,state:s,page:String(p)})
 let alerts=client.from('automation_alerts').select('id,rule_id,source_id,source_label,source_due_at,status,revision,generation,first_seen_at,acknowledgement,resolved_at',{count:'exact'}).eq('organization_id',org)
 if(state!=='all')alerts=alerts.eq('status',state)
 const empty=Promise.resolve({data:[],error:null,count:0})
 const [rules,rows,runs]=await Promise.all([client.from('automation_rules').select('id,kind,enabled,interval_minutes,threshold_days,revision,next_run_at,last_run_at,last_result').eq('organization_id',org),tab==='alerts'?alerts.order('first_seen_at',{ascending:false}).order('id').range((page-1)*size,page*size-1):empty,tab==='runs'?client.from('automation_runs').select('id,rule_id,started_at,finished_at,status,opened_count,resolved_count,trigger_kind',{count:'exact'}).eq('organization_id',org).order('started_at',{ascending:false}).order('id',{ascending:false}).range((page-1)*size,page*size-1):empty])
 const ruleRows=(rules.data??[]) as Rule[],byId=new Map(ruleRows.map(r=>[r.id,r])),byKind=new Map(ruleRows.map(r=>[r.kind,r]))
 const label=(ruleId:string)=>definitions.find(([k])=>k===byId.get(ruleId)?.kind)?.[1]??'Regla'
 const total=(tab==='runs'?runs.count:rows.count)??0
 const failed=[rules,rows,runs].some(r=>r.error)
 return <div className="shell"><aside><span className="brand">AGRODESPACHO</span><small>AUTOMATIZACIÓN EMPRESARIAL</small><nav><Link href={'/integration?'+new URLSearchParams({org})}>Centro de operaciones</Link><Link href={href('alerts','open')} aria-current={tab==='alerts'?'page':undefined}>Alertas</Link><Link href={href('rules')} aria-current={tab==='rules'?'page':undefined}>Reglas recurrentes</Link><Link href={href('runs')} aria-current={tab==='runs'?'page':undefined}>Historial de ejecución</Link></nav></aside><main className="workspace"><header><div><h1>Automatización de procesos</h1><p>Seguimiento de condiciones operativas y obligaciones pendientes.</p></div><Link href={href(tab,state,page)}>Actualizar</Link></header><section className="panel"><p>Las reglas deben ser habilitadas por un administrador. El programador revisa las reglas disponibles cada cinco minutos. Las alertas no autorizan acciones financieras ni modifican los documentos de origen.</p><p>{ruleRows.filter(r=>r.enabled).length} de {definitions.length} reglas habilitadas.</p></section>
 {failed?<section className="panel"><p role="alert">No se pudo comprobar la información. Operaciones deshabilitadas.</p></section>:<>
 {tab==='rules'&&<section className="panel"><h2>Configuración</h2>{definitions.map(([kind,name])=>{const r=byKind.get(kind);return <details className="op-record" key={kind+':'+(r?.revision??0)}><summary>{name} · {r?.enabled?'Habilitada':'Deshabilitada'}</summary>{r&&<p>Última ejecución: {date(r.last_run_at)} · {r.last_result?results[r.last_result]:'Sin ejecución'} · Próxima: {r.enabled?date(r.next_run_at):'—'}</p>}{admin?<><RuleConfiguration org={org} kind={kind} rule={r}/>{r?.enabled&&<RuleRun org={org} rule={r}/>}</>:<p>Solo los administradores pueden modificar esta regla.</p>}</details>})}</section>}
 {tab==='alerts'&&<section className="panel"><h2>Bandeja de alertas</h2><nav className="op-buttons">{Object.entries({all:'Todas',...statuses}).map(([k,l])=><Link href={href('alerts',k)} key={k} aria-current={k===state?'page':undefined}>{l}</Link>)}</nav>{((rows.data??[]) as Alert[]).map(a=>{const rule=byId.get(a.rule_id),target=definitions.find(([k])=>k===rule?.kind)?.[2]??'/integration';return <details className="op-record" key={a.id+':'+a.revision}><summary>{a.source_label} · {statuses[a.status]}{rule&&!rule.enabled?' · Regla pausada':''}</summary><p>{label(a.rule_id)} · Ciclo {a.generation} · Fecha de origen: {date(a.source_due_at)}</p><p>Detectada: {date(a.first_seen_at)} · Referencia: <code>{a.source_id}</code></p>{a.acknowledgement&&<p>Seguimiento: {a.acknowledgement}</p>}{a.resolved_at&&<p>Resuelta automáticamente: {date(a.resolved_at)}</p>}<p><Link href={target+'?'+new URLSearchParams({org})}>Abrir módulo de origen</Link></p>{a.status==='open'&&<AlertAcknowledge org={org} id={a.id} revision={a.revision}/>}</details>})}{!rows.data?.length&&<p>No hay alertas en este estado. Habilita las reglas para iniciar la evaluación.</p>}</section>}
 {tab==='runs'&&<section className="panel"><h2>Ejecuciones registradas</h2><div className="table-wrap"><table><thead><tr>{['Regla','Inicio','Fin','Origen','Resultado','Abiertas','Resueltas'].map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{(runs.data??[]).map(r=><tr key={r.id}><td>{label(r.rule_id)}</td><td>{date(r.started_at)}</td><td>{date(r.finished_at)}</td><td>{r.trigger_kind==='manual'?'Manual':'Programada'}</td><td>{results[r.status]??r.status}</td><td>{r.opened_count}</td><td>{r.resolved_count}</td></tr>)}</tbody></table></div>{!runs.data?.length&&<p>Aún no hay ejecuciones.</p>}</section>}
 {tab!=='rules'&&<section className="panel"><div className="op-buttons">{page>1&&<Link href={href(tab,state,page-1)}>Anterior</Link>}<span>Página {page} · {total} registros</span>{page*size<total&&<Link href={href(tab,state,page+1)}>Siguiente</Link>}</div></section>}
 </>}
 </main></div>
}
