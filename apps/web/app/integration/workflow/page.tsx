import {filterChoice,filterText} from '../../../features/operations/query-filters'
import {RecordExplorer} from '../../../features/operations/record-explorer'
import {RecordSummary} from '../../../features/operations/nexus-operations'
import {OperationalPagination} from '../../../features/operations/operational-pagination'
import Link from 'next/link'
import {redirect} from 'next/navigation'
import {supabase} from '../../../lib/supabase'
import {WorkflowAssign,WorkflowProgress,WorkflowRead} from '../../../features/integration/workflow-forms'
import {EcosystemHero,ControlStatus,InspectionFacts} from '../../../features/design/nexus-ecosystem'
import {NexusDataTable} from '../../../features/design/nexus-data-table'
import '../../operations/operations.css'
export const dynamic='force-dynamic'
const states:Record<string,string>={open:'Abierta',in_progress:'En seguimiento',resolved:'Resuelta por origen'}
const eventLabels:Record<string,string>={opened:'Nueva tarea',assigned:'Asignación',started:'Inicio de seguimiento',noted:'Avance registrado',escalated:'Escalamiento',resolved:'Resolución automática'}
const rules:Record<string,string>={receivable_overdue:'Cartera',fiscal_due:'Obligaciones fiscales',dispatch_overdue:'Despachos',ocr_failed:'OCR',incident_overdue:'Incidencias'}
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const date=(v:string|null)=>v?new Intl.DateTimeFormat('es-CO',{dateStyle:'short',timeStyle:'short',timeZone:'America/Bogota'}).format(new Date(v)):'—'
type Task={id:string;alert_id:string;generation:number;status:string;priority:string;assigned_to:string|null;revision:number;escalation_level:number;due_at:string;resolved_at:string|null;source_label:string;source_id:string;alert_status:string;rule_kind:string;rule_enabled:boolean;overdue:boolean}
type Member={user_id:string;email:string|null;role:string;active:boolean}
const fields='id,alert_id,generation,status,priority,assigned_to,revision,escalation_level,due_at,resolved_at,source_label,source_id,alert_status,rule_kind,rule_enabled,overdue'
export default async function Workflow({searchParams}:{searchParams:Promise<{org?:string;tab?:string;filter?:string;id?:string;page?:string;q?:string;rule?:string;priority?:string}>}){
 const params=await searchParams,client=await supabase(),{data:{user}}=await client.auth.getUser()
 if(!user)redirect('/')
 const {data:members,error:memberError}=await client.from('memberships').select('organization_id,role').eq('user_id',user.id).eq('active',true).in('role',['owner','admin','accountant'])
 if(memberError)return <main className="workspace"><p role="alert">No se pudo verificar el acceso.</p></main>
 const member=members?.find(m=>m.organization_id===params.org)||(!params.org?members?.[0]:undefined)
 if(!member)redirect('/')
 const org=member.organization_id,admin=['owner','admin'].includes(member.role),tab=params.tab==='notifications'?'notifications':'tasks',filter=tab==='notifications'?(filterChoice(params.filter,['all','unread'] as const)||'unread'):(filterChoice(params.filter,['all','mine','unassigned','overdue','resolved','active'] as const)||'active'),id=params.id&&uuid.test(params.id)?params.id:''
 const n=Number(params.page),page=Number.isSafeInteger(n)&&n>0?Math.min(n,10000):1,size=25
 const q=filterText(params.q,120),rule=typeof params.rule==='string'&&Object.hasOwn(rules,params.rule)?params.rule:'',priority=filterChoice(params.priority,['high','normal'] as const)
 const href=(t:string,f:string,p=1,detail='')=>'/integration/workflow?'+new URLSearchParams({org,tab:t,filter:f,page:String(p),...(t==='tasks'&&t===tab?{q,rule,priority}:{}),...(detail?{id:detail}:{})})
 let tasks=client.from('workflow_task_status').select(fields,{count:'exact'}).eq('organization_id',org)
 if(filter==='mine')tasks=tasks.eq('assigned_to',user.id).neq('status','resolved')
 else if(filter==='unassigned')tasks=tasks.is('assigned_to',null).neq('status','resolved')
 else if(filter==='overdue')tasks=tasks.eq('overdue',true)
 else if(filter==='resolved')tasks=tasks.eq('status','resolved')
 else if(filter==='active')tasks=tasks.neq('status','resolved')
 if(q)tasks=tasks.ilike('source_label','%'+q+'%')
 if(rule)tasks=tasks.eq('rule_kind',rule)
 if(priority)tasks=tasks.eq('priority',priority)
 let notices=client.from('workflow_notifications').select('id,task_id,event_id,created_at,read_at',{count:'exact'}).eq('organization_id',org).eq('recipient_id',user.id)
 if(filter==='unread')notices=notices.is('read_at',null)
 const empty=Promise.resolve({data:[],error:null,count:0})
 const [rows,notifications,selected,team,unread]=await Promise.all([
 tab==='tasks'?tasks.order('escalation_level',{ascending:false}).order('due_at').order('id').range((page-1)*size,page*size-1):empty,
 tab==='notifications'?notices.order('created_at',{ascending:false}).order('id').range((page-1)*size,page*size-1):empty,
 id?client.from('workflow_task_status').select(fields).eq('organization_id',org).eq('id',id).maybeSingle():Promise.resolve({data:null,error:null}),
 admin&&id?client.rpc('admin_overview',{org}):Promise.resolve({data:null,error:null}),
 client.from('workflow_notifications').select('id',{count:'exact',head:true}).eq('organization_id',org).eq('recipient_id',user.id).is('read_at',null)
 ])
 const j=selected.data as Task|null,people=(team.data?.members??[]) as Member[]
 const choices=admin?people.filter(m=>m.active&&['owner','admin','accountant'].includes(m.role)).map(m=>({user_id:m.user_id,label:m.user_id===user.id?'Mi cuenta':m.email??m.user_id.slice(0,8)})):[{user_id:user.id,label:'Mi cuenta'}]
 const notificationRows=notifications.data??[]
 const [history,noticeEvents,alertHistory]=await Promise.all([
 j?client.from('workflow_task_events').select('id,event_kind,actor_id,assignee_id,note,escalation_level,occurred_at').eq('organization_id',org).eq('task_id',j.id).order('id',{ascending:false}).limit(100):empty,
 notificationRows.length?client.from('workflow_task_events').select('id,event_kind,task_id,escalation_level').eq('organization_id',org).in('id',notificationRows.map(r=>r.event_id)):empty,
 j?client.from('automation_alert_events').select('id,generation,event_kind,note,occurred_at').eq('organization_id',org).eq('alert_id',j.alert_id).eq('generation',j.generation).order('id',{ascending:false}).limit(100):empty
 ])
 const byEvent=new Map((noticeEvents.data??[]).map(r=>[String(r.id),r]))
 const failed=[rows,notifications,selected,team,unread,history,noticeEvents,alertHistory].some(r=>r.error),total=(tab==='tasks'?rows.count:notifications.count)
 return <div className="shell"><aside><span className="brand">AGRODESPACHO</span><small>FLUJOS DE TRABAJO</small><nav><Link href={'/integration?'+new URLSearchParams({org})}>Centro de operaciones</Link><Link href={'/integration/automation?'+new URLSearchParams({org})}>Reglas y alertas</Link><Link href={href('tasks','active')} aria-current={tab==='tasks'?'page':undefined}>Tareas</Link><Link href={href('notifications','unread')} aria-current={tab==='notifications'?'page':undefined}>Notificaciones ({unread.count??'—'})</Link><Link href={'/integration/processes?'+new URLSearchParams({org})}>Flujos y aprobaciones</Link></nav></aside><main className="workspace"><header><div><h1>Seguimiento empresarial</h1><p>Responsables, prioridades, historial y notificaciones internas.</p></div><Link href={href(tab,filter,page,id)}>Actualizar</Link></header>
 <section className="panel"><p>Las tareas se generan por cada ciclo de una alerta y se resuelven únicamente cuando desaparece su condición de origen. Plazos internos: 4 horas para prioridad alta y 24 para normal; segundo escalamiento 24 horas después del vencimiento. Las reglas pausadas no escalan.</p></section>
 {failed?<section className="panel"><p role="alert">No se pudo verificar la información. Operaciones deshabilitadas.</p></section>:<>
 <EcosystemHero area="integration" eyebrow="WORKFLOW CENTER" title="Seguimiento con responsables y plazos." description="Tareas internas y notificaciones. Una tarea se resuelve cuando desaparece su condición de origen, no por una confirmación visual." metrics={[{label:'Registros de la consulta',value:total},{label:'Mis notificaciones no leídas',value:unread.count},{label:'Tareas vencidas en página',value:tab==='tasks'?(rows.data??[]).filter(r=>r.overdue).length:null}]} action={{href:href('notifications','unread'),label:'Mis notificaciones'}}/>
 {tab==='tasks'?<section className="panel"><h2>Tareas</h2><nav className="op-buttons">{[['active','Activas'],['mine','Mis tareas'],['unassigned','Sin asignar'],['overdue','Vencidas'],['resolved','Resueltas'],['all','Todas']].map(([k,l])=><Link key={k} href={href('tasks',k)} aria-current={filter===k?'page':undefined}>{l}</Link>)}</nav><form method="get" action="/integration/workflow" className="op-grid"><input type="hidden" name="org" value={org}/><input type="hidden" name="tab" value="tasks"/><input type="hidden" name="filter" value={filter}/><label>Origen<input name="q" type="search" defaultValue={q} maxLength={120}/></label><label>Regla<select name="rule" defaultValue={rule}><option value="">Todas</option>{Object.entries(rules).map(([k,l])=><option key={k} value={k}>{l}</option>)}</select></label><label>Prioridad<select name="priority" defaultValue={priority}><option value="">Todas</option><option value="high">Alta</option><option value="normal">Normal</option></select></label><button>Consultar</button><Link href={'/integration/workflow?'+new URLSearchParams({org,tab:'tasks',filter})}>Limpiar filtros</Link></form><NexusDataTable label="Tareas empresariales" scope="Página actual de tareas autorizadas." columns={[{label:'Origen'},{label:'Prioridad'},{label:'Estado'},{label:'Vencimiento'},{label:'Escalamiento'},{label:'Responsable'},{label:'Detalle'}]} rows={((rows.data??[]) as Task[]).map(r=>({id:r.id,search:[r.source_label,r.generation,r.priority,states[r.status],r.due_at,r.overdue?'Vencida':'',r.assigned_to===user.id?'Mi cuenta':r.assigned_to?'Asignada':'Sin asignar'].join(' '),cells:[r.source_label+' · ciclo '+r.generation,<ControlStatus label={r.priority==='high'?'Alta':'Normal'} tone={r.priority==='high'?'warning':'neutral'}/>,(states[r.status]??r.status)+(!r.rule_enabled?' · Pausada':''),<>{date(r.due_at)}{r.overdue&&<p><ControlStatus label="Vencida" tone="warning"/></p>}</>,r.escalation_level+'/2',r.assigned_to===user.id?'Mi cuenta':r.assigned_to?'Asignada':'Sin asignar',<Link href={href('tasks',filter,page,r.id)}>Abrir</Link>]}))}/>{!rows.data?.length&&<p>No hay tareas en esta consulta.</p>}</section>:<section className="panel"><h2>Mis notificaciones</h2><nav className="op-buttons"><Link href={href('notifications','unread')} aria-current={filter==='unread'?'page':undefined}>No leídas</Link><Link href={href('notifications','all')} aria-current={filter==='all'?'page':undefined}>Todas</Link></nav><RecordExplorer key={[org,filter,page].join(':')} label="notificaciones" records={notificationRows.map(r=>{const e=byEvent.get(String(r.event_id)),title=e?eventLabels[e.event_kind]??e.event_kind:'Evento no disponible';return {id:r.id,search:[title,r.created_at,r.task_id].join(' '),status:r.read_at?'read':'unread',statusLabel:r.read_at?'Leída':'No leída',content:<details className="op-record nx-op-record"><RecordSummary area="integration" title={title} subtitle={date(r.created_at)} status={r.read_at?'closed':'open'} statusLabel={r.read_at?'Leída':'No leída'}/><div className="nx-op-record-body"><p><Link href={href('tasks','all',1,r.task_id)}>Consultar tarea</Link></p>{!r.read_at&&<WorkflowRead org={org} id={r.id}/>}</div></details>}})}/></section>}
 <section className="panel"><OperationalPagination page={page} size={size} count={tab==='tasks'?rows.count:notifications.count} loaded={(tab==='tasks'?rows.data:notifications.data)?.length??0} href={p=>href(tab,filter,p)}/></section>
 {j&&<section className="panel" key={j.id+':'+j.revision}><h2>{j.source_label} · ciclo {j.generation}</h2><Link href={href(tab,filter,page)}>Cerrar tarea</Link><p>{rules[j.rule_kind]??j.rule_kind} · {states[j.status]} · Escalamiento {j.escalation_level}/2</p><p>Responsable: {j.assigned_to===user.id?'Mi cuenta':people.find(m=>m.user_id===j.assigned_to)?.email??(j.assigned_to?'Asignado':'Sin asignar')}</p><p>Referencia de origen: <code>{j.source_id}</code> · <Link href={'/integration/automation?'+new URLSearchParams({org,tab:'alerts',state:'all'})}>Consultar alertas</Link></p>
 {j.status!=='resolved'&&(admin||!j.assigned_to)&&<WorkflowAssign org={org} id={j.id} revision={j.revision} assignee={j.assigned_to} choices={choices}/>}
 {j.status==='open'&&j.assigned_to===user.id&&<WorkflowProgress org={org} id={j.id} revision={j.revision} start/>}
 {j.status!=='resolved'&&(admin||j.assigned_to===user.id)&&<WorkflowProgress org={org} id={j.id} revision={j.revision}/>}
 <p><Link href={'/integration/processes?'+new URLSearchParams({org,task:j.id})}>Consultar o iniciar flujo de esta tarea</Link></p><h3>Historial de la tarea (últimos 100 eventos)</h3>{(history.data??[]).map(e=><div className="op-record" key={e.id}><strong>{eventLabels[e.event_kind]??e.event_kind}</strong><p>{date(e.occurred_at)} · {e.actor_id===user.id?'Mi cuenta':e.actor_id?people.find(m=>m.user_id===e.actor_id)?.email??'Usuario autorizado':'Sistema'}{e.assignee_id?' · Responsable: '+(e.assignee_id===user.id?'Mi cuenta':people.find(m=>m.user_id===e.assignee_id)?.email??e.assignee_id.slice(0,8)):''}</p>{e.note&&<p>{e.note}</p>}</div>)}
 <h3>Historial del ciclo de alerta</h3>{(alertHistory.data??[]).map(e=><div className="op-record" key={e.id}><strong>{({opened:'Detectada',reopened:'Reabierta',acknowledged:'En seguimiento',resolved:'Resuelta',baseline:'Estado inicial'} as Record<string,string>)[e.event_kind]??e.event_kind}</strong><p>{date(e.occurred_at)}</p>{e.note&&<p>{e.note}</p>}</div>)}</section>}
 </>}
 </main></div>
}
