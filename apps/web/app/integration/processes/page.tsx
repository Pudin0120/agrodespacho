import Link from 'next/link'
import {filterText} from '../../../features/operations/query-filters'
import {RecordSummary} from '../../../features/operations/nexus-operations'
import {OperationalPagination} from '../../../features/operations/operational-pagination'
import {redirect} from 'next/navigation'
import {supabase} from '../../../lib/supabase'
import {ProcessTemplateForm,ProcessRetire,ProcessAttach,ProcessAssign,ProcessSubmit,ProcessReview,ProcessCancel,type StepDefinition} from '../../../features/integration/process-forms'
import {EcosystemHero,ControlStatus,InspectionFacts,ProcessCoverage} from '../../../features/design/nexus-ecosystem'
import {ProcessStepOverview} from '../../../features/integration/process-step-overview'
import {NexusDataTable} from '../../../features/design/nexus-data-table'
import '../../operations/operations.css'
export const dynamic='force-dynamic'
const rules:Record<string,string>={receivable_overdue:'Cartera vencida',fiscal_due:'Obligaciones fiscales',dispatch_overdue:'Despachos atrasados',ocr_failed:'Extracción OCR fallida',incident_overdue:'Incidencias vencidas'}
const states:Record<string,string>={active:'Activo',completed:'Completado',cancelled:'Cancelado',pending:'Pendiente',in_progress:'En ejecución',review_pending:'Por aprobar'}
const events:Record<string,string>={created:'Creado',assigned:'Asignado',submitted:'Enviado a revisión',approved:'Aprobado',rejected:'Devuelto',completed:'Completado',cancelled:'Cancelado'}
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const date=(v:string|null)=>v?new Intl.DateTimeFormat('es-CO',{dateStyle:'short',timeStyle:'short',timeZone:'America/Bogota'}).format(new Date(v)):'—'
type Template={id:string;title:string;rule_kind:string;version:number;definition:StepDefinition[];active:boolean;created_at:string}
type Process={id:string;task_id:string;status:string;revision:number;title:string;version:number;rule_kind:string;source_task_status:string;source_label:string;total_steps:number;completed_steps:number;pending_reviews:number;created_at:string;cancel_reason:string|null}
type Step={position:number;title:string;depends_on:number[];requires_review:boolean;status:string;revision:number;assignee_id:string|null;submitted_by:string|null;dependencies_ready:boolean}
type Member={user_id:string;email:string|null;role:string;active:boolean}
const processFields='id,task_id,status,revision,title,version,rule_kind,source_task_status,source_label,total_steps,completed_steps,pending_reviews,created_at,cancel_reason'
export default async function Processes({searchParams}:{searchParams:Promise<{org?:string;tab?:string;filter?:string;id?:string;task?:string;page?:string;q?:string;rule?:string}>}){
 const params=await searchParams,client=await supabase(),{data:{user}}=await client.auth.getUser()
 if(!user)redirect('/')
 const {data:members,error:memberError}=await client.from('memberships').select('organization_id,role').eq('user_id',user.id).eq('active',true).in('role',['owner','admin','accountant'])
 if(memberError)return <main className="workspace"><p role="alert">No se pudo verificar el acceso.</p></main>
 const member=members?.find(m=>m.organization_id===params.org)||(!params.org?members?.[0]:undefined)
 if(!member)redirect('/')
 const org=member.organization_id,admin=['owner','admin'].includes(member.role),tab=params.tab==='templates'?'templates':'processes',filter=['all','active','completed','cancelled','reviews'].includes(params.filter??'')?params.filter!:'active',id=params.id&&uuid.test(params.id)?params.id:'',task=params.task&&uuid.test(params.task)?params.task:''
 const n=Number(params.page),page=Number.isSafeInteger(n)&&n>0?Math.min(n,10000):1,size=25
 const q=filterText(params.q),rule=typeof params.rule==='string'&&Object.hasOwn(rules,params.rule)?params.rule:''
 const href=(t:string,f='active',p=1,detail='')=>'/integration/processes?'+new URLSearchParams({org,tab:t,filter:f,page:String(p),...(t===tab?{q,rule}:{}),...(detail?{id:detail}:{})})
 let query=client.from('workflow_process_summary').select(processFields,{count:'exact'}).eq('organization_id',org)
 if(filter==='reviews')query=query.eq('status','active').gt('pending_reviews',0)
 else if(filter!=='all')query=query.eq('status',filter)
 if(q)query=query.ilike('title','%'+q+'%')
 if(rule)query=query.eq('rule_kind',rule)
 const empty=Promise.resolve({data:[],error:null,count:0})
 const [rows,templates,selected,source,attached,team]=await Promise.all([
 tab==='processes'?query.order('created_at',{ascending:false}).order('id').range((page-1)*size,page*size-1):empty,
 tab==='templates'?client.from('workflow_templates').select('id,title,rule_kind,version,definition,active,created_at').eq('organization_id',org).order('version',{ascending:false}).limit(500):empty,
 id?client.from('workflow_process_summary').select(processFields).eq('organization_id',org).eq('id',id).maybeSingle():Promise.resolve({data:null,error:null}),
 task?client.from('workflow_task_status').select('id,status,assigned_to,rule_kind,source_label').eq('organization_id',org).eq('id',task).maybeSingle():Promise.resolve({data:null,error:null}),
 task?client.from('workflow_process_summary').select('id').eq('organization_id',org).eq('task_id',task).maybeSingle():Promise.resolve({data:null,error:null}),
 admin&&id?client.rpc('admin_overview',{org}):Promise.resolve({data:null,error:null})
 ])
 const j=selected.data as Process|null,people=(team.data?.members??[]) as Member[]
 const [steps,history,activeTemplate]=await Promise.all([
 j?client.from('workflow_process_step_status').select('position,title,depends_on,requires_review,status,revision,assignee_id,submitted_by,dependencies_ready').eq('organization_id',org).eq('process_id',j.id).order('position'):empty,
 j?client.from('workflow_process_events').select('id,position,event_kind,actor_id,note,occurred_at').eq('organization_id',org).eq('process_id',j.id).order('id',{ascending:false}).limit(150):empty,
 source.data&&!attached.data?client.from('workflow_templates').select('id,title,version').eq('organization_id',org).eq('rule_kind',source.data.rule_kind).eq('active',true).maybeSingle():Promise.resolve({data:null,error:null})
 ])
 const failed=[rows,templates,selected,source,attached,team,steps,history,activeTemplate].some(r=>r.error)
 const templateRows=(templates.data??[]) as Template[],total=rows.count
 const choices=admin?people.filter(m=>m.active&&['owner','admin','accountant'].includes(m.role)).map(m=>({user_id:m.user_id,label:m.user_id===user.id?'Mi cuenta':m.email??m.user_id.slice(0,8)})):[{user_id:user.id,label:'Mi cuenta'}]
 const actor=(v:string|null)=>v===user.id?'Mi cuenta':v?people.find(m=>m.user_id===v)?.email??v.slice(0,8):'Sistema'
 return <div className="shell"><aside><span className="brand">AGRODESPACHO</span><small>PROCESOS CONFIGURABLES</small><nav><Link href={'/integration/workflow?'+new URLSearchParams({org})}>Tareas y notificaciones</Link><Link href={'/integration/automation?'+new URLSearchParams({org})}>Reglas</Link><Link href={href('processes')} aria-current={tab==='processes'?'page':undefined}>Procesos</Link><Link href={href('processes','reviews')}>Aprobaciones pendientes</Link><Link href={href('templates')} aria-current={tab==='templates'?'page':undefined}>Plantillas</Link></nav></aside><main className="workspace"><header><div><h1>Flujos empresariales</h1><p>Procedimientos versionados, dependencias y revisión independiente.</p></div><Link href={href(tab,filter,page,id)+(task?'&task='+encodeURIComponent(task):'')}>Actualizar</Link></header>
 <section className="panel"><p>La finalización de un proceso acredita el seguimiento interno, no modifica ni autoriza transacciones del módulo de origen. Las nuevas tareas utilizan la versión activa en el momento de su creación.</p></section>
 {failed?<section className="panel"><p role="alert">No se pudo comprobar la información. Operaciones deshabilitadas.</p></section>:<>
 <EcosystemHero area="integration" eyebrow="BUSINESS PROCESSES" title="Procesos versionados y responsabilidades claras." description="Dependencias entre pasos, revisión independiente y seguimiento interno sin alterar las transacciones de origen." metrics={[{label:'Procesos de la consulta',value:tab==='templates'?null:total},{label:'Versiones visibles',value:templateRows.length,detail:'Hasta 500'},{label:'Página',value:page}]} action={{href:href('processes','reviews'),label:'Aprobaciones pendientes'}}/>
 {task&&<section className="panel"><h2>Vincular tarea existente</h2>{!source.data?<p>Tarea no disponible.</p>:attached.data?<p><Link href={href('processes','all',1,attached.data.id)}>Abrir proceso existente</Link></p>:source.data.status==='resolved'?<p>La condición de origen ya fue resuelta.</p>:!activeTemplate.data?<p>No hay plantilla activa para esta regla. <Link href={href('templates')}>Consultar plantillas</Link></p>:admin||source.data.assigned_to===user.id?<><p>{source.data.source_label} · {activeTemplate.data.title} v{activeTemplate.data.version}</p><ProcessAttach org={org} taskId={task}/></>:<p>Solo el responsable o un administrador puede iniciar el flujo.</p>}</section>}
 {tab==='templates'?<section className="panel"><h2>Plantillas por clase de alerta</h2>{Object.entries(rules).map(([kind,label])=>{const versions=templateRows.filter(t=>t.rule_kind===kind),latest=versions[0],active=versions.find(t=>t.active);return <details className="op-record" key={kind+':'+(latest?.version??0)}><summary>{label} · {active?'Activa v'+active.version:'Sin plantilla activa'}</summary>{active&&<><h3>{active.title}</h3><ol>{active.definition.map((s,i)=><li key={i}>{s.title} · {s.depends_on.length?'Requiere '+s.depends_on.join(', '):'Sin dependencia'}{s.requires_review?' · Revisión independiente':''}</li>)}</ol>{admin&&<ProcessRetire org={org} id={active.id}/>}</>}{admin&&<details><summary>Configurar nueva versión</summary><ProcessTemplateForm org={org} kind={kind} version={latest?.version??0} initial={latest?.definition} title={latest?.title}/></details>}<p>Versiones visibles: {versions.map(v=>'v'+v.version+(v.active?' activa':' retirada')).join(' · ')||'Ninguna'}</p></details>})}<p>Se muestran hasta 500 versiones recientes. Los procesos conservan su versión original.</p></section>:<>
 <section className="panel"><h2>Procesos registrados</h2><nav className="op-buttons">{[['active','Activos'],['reviews','Por aprobar'],['completed','Completados'],['cancelled','Cancelados'],['all','Todos']].map(([k,l])=><Link key={k} href={href('processes',k)} aria-current={filter===k?'page':undefined}>{l}</Link>)}</nav><form method="get" action="/integration/processes" className="op-grid"><input type="hidden" name="org" value={org}/><input type="hidden" name="tab" value="processes"/><input type="hidden" name="filter" value={filter}/><label>Nombre del proceso<input name="q" type="search" defaultValue={q} maxLength={120}/></label><label>Regla de origen<select name="rule" defaultValue={rule}><option value="">Todas</option>{Object.entries(rules).map(([k,l])=><option key={k} value={k}>{l}</option>)}</select></label><button>Consultar</button><Link href={'/integration/processes?'+new URLSearchParams({org,tab,filter})}>Limpiar filtros</Link></form><NexusDataTable label="Procesos registrados" scope="Página actual de procesos; completar pasos no autoriza el origen." columns={[{label:'Proceso'},{label:'Origen'},{label:'Estado'},{label:'Pasos'},{label:'Revisiones',numeric:true},{label:'Detalle'}]} rows={((rows.data??[]) as Process[]).map(r=>({id:r.id,search:[r.title,r.version,r.source_label,states[r.status],r.source_task_status==='resolved'?'Origen resuelto':'Origen abierto'].join(' '),cells:[r.title+' v'+r.version,r.source_label+' · '+(r.source_task_status==='resolved'?'Origen resuelto':'Origen abierto'),states[r.status]??r.status,<ProcessCoverage completed={r.completed_steps} total={r.total_steps}/>,r.pending_reviews,<Link href={href('processes',filter,page,r.id)}>Abrir</Link>]}))}/>{!rows.data?.length&&<p>No hay procesos en esta consulta.</p>}<OperationalPagination page={page} size={size} count={total} loaded={rows.data?.length??0} href={p=>href(tab,filter,p)}/></section>
 {j&&<section className="panel" key={j.id+':'+j.revision}><h2>{j.title} v{j.version}</h2><Link href={href(tab,filter,page)}>Cerrar expediente</Link><ControlStatus label={states[j.status]??j.status}/><p>{j.source_label}</p><ProcessCoverage completed={j.completed_steps} total={j.total_steps}/><p><Link href={'/integration/workflow?'+new URLSearchParams({org,tab:'tasks',filter:'all',id:j.task_id})}>Consultar tarea de origen</Link></p>{j.cancel_reason&&<p>Cancelación: {j.cancel_reason}</p>}
 <ProcessStepOverview steps={(steps.data??[]) as Step[]} total={j.total_steps} currentUser={user.id}/>
 {((steps.data??[]) as Step[]).map(s=><details className="op-record nx-op-record" id={'process-step-'+s.position} open={j.status==='active'&&(s.status==='review_pending'&&admin||s.dependencies_ready&&s.assignee_id===user.id&&s.status==='in_progress')} key={s.position+':'+s.revision}><RecordSummary area="integration" title={s.position+'. '+s.title} subtitle={s.requires_review?'Revisión independiente requerida':undefined} status={s.status==='completed'?'closed':s.dependencies_ready?'open':'reserved'} statusLabel={!s.dependencies_ready&&s.status==='pending'?'Bloqueado por dependencia':states[s.status]??s.status}/><div className="nx-op-record-body"><p>Dependencias: {s.depends_on.join(', ')||'Ninguna'} · Responsable: {s.assignee_id?actor(s.assignee_id):'Sin asignar'}</p>
 {j.status==='active'&&s.dependencies_ready&&['pending','in_progress'].includes(s.status)&&(admin||!s.assignee_id)&&<ProcessAssign org={org} id={j.id} position={s.position} revision={s.revision} assigned={s.assignee_id} choices={choices}/>}
 {j.status==='active'&&s.dependencies_ready&&s.status==='in_progress'&&s.assignee_id===user.id&&<ProcessSubmit org={org} id={j.id} position={s.position} revision={s.revision} review={s.requires_review}/>}
 {j.status==='active'&&s.status==='review_pending'&&(admin&&s.submitted_by!==user.id?<ProcessReview org={org} id={j.id} position={s.position} revision={s.revision}/>:<p>En espera de otro administrador autorizado.</p>)}
 </div></details>)}
 {admin&&j.status==='active'&&<details><summary>Cancelar proceso</summary><ProcessCancel org={org} id={j.id} revision={j.revision}/></details>}
 <h3>Historial (últimos 150 eventos)</h3>{(history.data??[]).map(e=><div className="op-record" key={e.id}><strong>{events[e.event_kind]??e.event_kind}{e.position?' · Paso '+e.position:''}</strong><p>{date(e.occurred_at)} · {actor(e.actor_id)}</p>{e.note&&<p>{e.note}</p>}</div>)}</section>}
 </>}
 </>}
 </main></div>
}
