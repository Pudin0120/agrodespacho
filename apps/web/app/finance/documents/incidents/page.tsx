import Link from 'next/link'
import {redirect} from 'next/navigation'
import {supabase} from '../../../../lib/supabase'
import {IncidentOpen,IncidentAssign,IncidentNote,IncidentPropose,IncidentReview} from '../../../../features/documents/providers/incident-forms'
import {EcosystemHero,ControlStatus,InspectionFacts,ComplianceBoundary} from '../../../../features/design/nexus-ecosystem'
import {NexusDataTable} from '../../../../features/design/nexus-data-table'
import '../../../operations/operations.css'
export const dynamic='force-dynamic'
const states:Record<string,string>={open:'Abierta',investigating:'En investigación',review_pending:'Por revisar',closed:'Cerrada'}
const categories:Record<string,string>={unknown:'Resultado incierto',rejected:'Rechazo simulado',exhausted:'Intentos agotados',route_invalidated:'Vinculación invalidada',source_cancelled:'Origen cancelado'}
const events:Record<string,string>={opened:'Apertura',assigned:'Asignación',noted:'Seguimiento',proposed:'Propuesta',review_rejected:'Devuelta a investigación',closed:'Cierre'}
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const date=(v:string)=>new Intl.DateTimeFormat('es-CO',{dateStyle:'short',timeStyle:'short',timeZone:'America/Bogota'}).format(new Date(v))
type Incident={id:string;simulation_id:string;internal_reference:string;category:string;severity:string;status:string;revision:number;assigned_to:string|null;proposed_by:string|null;resolution_note:string|null;resolution_kind:string|null;due_at:string;overdue:boolean;assignee_unavailable:boolean;simulation_status:string}
export default async function Incidents({searchParams}:{searchParams:Promise<{org?:string;state?:string;id?:string;page?:string}>}){
 const params=await searchParams,client=await supabase(),{data:{user}}=await client.auth.getUser()
 if(!user)redirect('/')
 const {data:members,error:memberError}=await client.from('memberships').select('organization_id,role').eq('user_id',user.id).eq('active',true).in('role',['owner','admin','accountant'])
 if(memberError)return <main className="workspace"><p role="alert">No se pudo verificar el acceso.</p></main>
 const member=members?.find(m=>m.organization_id===params.org)||(!params.org?members?.[0]:undefined)
 if(!member)redirect('/')
 const org=member.organization_id,admin=['owner','admin'].includes(member.role),state=params.state==='overdue'||params.state==='candidates'||Object.prototype.hasOwnProperty.call(states,params.state??'')?params.state!:'all',id=params.id&&uuid.test(params.id)?params.id:''
 const n=Number(params.page),page=Number.isSafeInteger(n)&&n>0?Math.min(n,10000):1,size=25
 const href=(s:string,p=1,detail='')=>'/finance/documents/incidents?'+new URLSearchParams({org,state:s,page:String(p),...(detail?{id:detail}:{})})
 let query=client.from('fiscal_incident_status').select('id,simulation_id,internal_reference,category,severity,status,revision,assigned_to,proposed_by,resolution_note,resolution_kind,due_at,overdue,assignee_unavailable,simulation_status',{count:'exact'}).eq('organization_id',org)
 if(state==='overdue')query=query.eq('overdue',true)
 else if(state!=='all'&&state!=='candidates')query=query.eq('status',state)
 const empty=Promise.resolve({data:[],error:null,count:0})
 const [rows,candidates,selected]=await Promise.all([
 state==='candidates'?empty:query.order('due_at').order('id').range((page-1)*size,page*size-1),
 state==='candidates'?client.from('fiscal_incident_candidates').select('simulation_id,internal_reference,category,effective_status,updated_at',{count:'exact'}).eq('organization_id',org).order('updated_at').order('simulation_id').range((page-1)*size,page*size-1):empty,
 id?client.from('fiscal_incident_status').select('id,simulation_id,internal_reference,category,severity,status,revision,assigned_to,proposed_by,resolution_note,resolution_kind,due_at,overdue,assignee_unavailable,simulation_status').eq('organization_id',org).eq('id',id).maybeSingle():Promise.resolve({data:null,error:null})
 ])
 const j=selected.data as Incident|null
 const history=j?await client.from('fiscal_incident_events').select('id,event_kind,actor_id,note,occurred_at').eq('organization_id',org).eq('incident_id',j.id).order('id',{ascending:false}).limit(100):{data:[],error:null}
 const failed=[rows,candidates,selected,history].some(r=>r.error),count=(state==='candidates'?candidates.count:rows.count)??0
 return <div className="shell"><aside><span className="brand">AGRODESPACHO</span><small>GESTIÓN DE INCIDENCIAS</small><nav><Link href={'/finance/documents/simulation/worklist?'+new URLSearchParams({org})}>Bandeja fiscal</Link><Link href={'/finance/documents/responses?'+new URLSearchParams({org})}>Respuestas</Link><Link href={href('all')} aria-current="page">Incidencias</Link></nav></aside><main className="workspace"><header><div><h1>Supervisión de incidencias fiscales</h1><p>Investigación, responsables, vencimientos y revisión independiente.</p></div><Link href={href(state,page,id)}>Actualizar</Link></header>
 <section className="panel"><p>Plazo interno: 4 horas para casos de prioridad alta y 24 horas para los demás. No corresponde a un plazo legal. El cierre no altera el documento ni constituye validación DIAN.</p><nav className="op-buttons">{Object.entries({all:'Todas',candidates:'Por registrar',overdue:'Vencidas',...states}).map(([k,l])=><Link key={k} href={href(k)} aria-current={k===state?'page':undefined}>{l}</Link>)}</nav></section>
 {failed?<section className="panel"><p role="alert">No se pudo verificar la información. Operaciones deshabilitadas.</p></section>:<>
 <EcosystemHero area="fiscal" eyebrow="INCIDENT CONTROL" title="Investiga antes de cerrar." description="Responsables, plazos internos y revisión de la resolución. No equivale a aprobación fiscal." metrics={[{label:'Registros de la consulta',value:count},{label:'Vencidos en página',value:state==='candidates'?null:(rows.data??[]).filter(r=>r.overdue).length},{label:'Página',value:page}]} action={{href:'/finance/documents/responses?org='+org,label:'Consultar resultados'}}/><ComplianceBoundary mode="internal"/>
 {state==='candidates'?<section className="panel"><h2>Resultados que requieren seguimiento</h2>{(candidates.data??[]).map(r=><details className="op-record" key={r.simulation_id}><summary>{r.internal_reference} · {categories[r.category]??r.category}</summary><p><Link href={'/finance/documents/simulation?'+new URLSearchParams({org,id:r.simulation_id})}>Consultar ensayo</Link></p><IncidentOpen org={org} simulationId={r.simulation_id}/></details>)}{!candidates.data?.length&&<p>No hay resultados pendientes de registrar.</p>}</section>:<section className="panel"><h2>Expedientes</h2><NexusDataTable label="Expedientes de incidencias" scope="Página actual; los vencimientos corresponden a plazos internos." columns={[{label:'Documento'},{label:'Categoría'},{label:'Prioridad'},{label:'Estado'},{label:'Vencimiento'},{label:'Responsable'},{label:'Detalle'}]} rows={((rows.data??[]) as Incident[]).map(r=>({id:r.id,search:[r.internal_reference,categories[r.category],states[r.status],r.severity==='high'?'Alta':'Media',r.overdue?'Vencida':'',r.assigned_to===user.id?'Mi asignación':r.assigned_to?'Asignado':'Sin asignar'].join(' '),cells:[r.internal_reference,categories[r.category],<ControlStatus label={r.severity==='high'?'Alta':'Media'} tone={r.severity==='high'?'warning':'neutral'}/>,states[r.status],<>{date(r.due_at)}{r.overdue&&<p><ControlStatus label="Vencida" tone="warning"/></p>}</>,r.assigned_to===user.id?'Mi asignación':r.assigned_to?'Asignado':'Sin asignar',<Link href={href(state,page,r.id)}>Consultar</Link>]}))}/>{!rows.data?.length&&<p>No hay incidencias en esta consulta.</p>}</section>}
 <section className="panel"><div className="op-buttons">{page>1&&<Link href={href(state,page-1)}>Anterior</Link>}<span>Página {page} · {count} registros</span>{page*size<count&&<Link href={href(state,page+1)}>Siguiente</Link>}</div></section>
 {j&&<section className="panel" key={j.id+':'+j.revision}><h2>{j.internal_reference} · {states[j.status]}</h2><p>{categories[j.category]} · {j.overdue?'Vencida':'Plazo interno: '+date(j.due_at)}</p><p>Estado actual del ensayo: {j.simulation_status}. <Link href={'/finance/documents/simulation?'+new URLSearchParams({org,id:j.simulation_id})}>Consultar y gestionar origen</Link></p><p>Responsable: {j.assigned_to??'Sin asignar'}.</p>{j.resolution_note&&<p>Propuesta: {j.resolution_kind} · {j.resolution_note}</p>}
 {['open','investigating'].includes(j.status)&&(admin||!j.assigned_to||j.assigned_to===user.id)&&<IncidentAssign org={org} id={j.id} revision={j.revision} user={user.id} admin={admin}/>}
 {j.status!=='closed'&&<IncidentNote org={org} id={j.id} revision={j.revision}/>}
 {j.status==='investigating'&&j.assigned_to===user.id&&<IncidentPropose org={org} id={j.id} revision={j.revision}/>}
 {j.status==='review_pending'&&admin&&j.proposed_by!==user.id&&<IncidentReview org={org} id={j.id} revision={j.revision}/>}
 {j.status==='review_pending'&&(!admin||j.proposed_by===user.id)&&<p>Se requiere otro administrador para decidir el cierre.</p>}
 <h3>Últimos 100 eventos</h3><div className="table-wrap"><table><thead><tr><th>Fecha</th><th>Acción</th><th>Responsable</th><th>Registro</th></tr></thead><tbody>{(history.data??[]).map(e=><tr key={e.id}><td>{date(e.occurred_at)}</td><td>{events[e.event_kind]??e.event_kind}</td><td>{e.actor_id===user.id?'Mi usuario':e.actor_id}</td><td>{e.note}</td></tr>)}</tbody></table></div></section>}
 </>}
 </main></div>
}
