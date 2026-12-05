import Link from 'next/link'
import {redirect} from 'next/navigation'
import {supabase} from '../../../../lib/supabase'
import {SimulationCreate,SimulationRun,SimulationReview,SimulationCancel} from '../../../../features/documents/simulation/forms'
import '../../../operations/operations.css'
export const dynamic='force-dynamic'
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const labels:Record<string,string>={ready:'Listo para ensayo',retry_wait:'Espera de reintento',needs_reconciliation:'Resultado incierto',simulated_accepted:'Aceptación simulada',simulated_rejected:'Rechazo simulado',exhausted:'Reintentos agotados',cancelled:'Ensayo cancelado',source_cancelled:'Cola original cancelada',accept:'Aceptación',reject:'Rechazo',retry_then_accept:'Fallo temporal',uncertain:'Respuesta incierta',retry_exhausted:'Agotamiento'}
export default async function Simulation({searchParams}:{searchParams:Promise<{org?:string;queue?:string;id?:string;page?:string}>}){
 const params=await searchParams,client=await supabase(),{data:{user}}=await client.auth.getUser()
 if(!user)redirect('/')
 const {data:members,error:membershipError}=await client.from('memberships').select('organization_id,role').eq('user_id',user.id).eq('active',true).in('role',['owner','admin','accountant'])
 if(membershipError)return <main className="workspace"><p role="alert">No se pudo comprobar el acceso.</p></main>
 const member=members?.find(m=>m.organization_id===params.org)||(!params.org?members?.[0]:undefined)
 if(!member)redirect('/')
 const org=member.organization_id,queue=params.queue&&uuid.test(params.queue)?params.queue:'',id=params.id&&uuid.test(params.id)?params.id:'',page=Math.max(1,Math.min(10000,Number.isSafeInteger(Number(params.page))?Number(params.page):1)),size=25
 const href=(p=1,key='')=>'/finance/documents/simulation?'+new URLSearchParams({org,page:String(p),...(key?{id:key}:{})})
 const empty=Promise.resolve({data:null,error:null})
 const [jobsQ,queueQ,existingQ,selectedQ]=await Promise.all([
 client.from('fiscal_simulation_status').select('id,queue_id,internal_reference,document_kind,scenario,status,effective_status,attempt_count,created_at,next_attempt_at',{count:'exact'}).eq('organization_id',org).order('created_at',{ascending:false}).order('id').range((page-1)*size,page*size-1),
 queue?client.from('document_queue_status').select('id,internal_reference,status,environment,payload_sha256').eq('organization_id',org).eq('id',queue).maybeSingle():empty,
 queue?client.from('fiscal_simulation_status').select('id').eq('organization_id',org).eq('queue_id',queue).maybeSingle():empty,
 id?client.from('fiscal_simulation_status').select('id,queue_id,internal_reference,document_kind,scenario,status,effective_status,attempt_count,next_attempt_at,payload_sha256,source_status').eq('organization_id',org).eq('id',id).maybeSingle():empty
 ])
 const selected=selectedQ.data
 const eventsQ=selected?await client.from('fiscal_simulation_events').select('id,event_kind,attempt_no,outcome,code,actor_id,reason,occurred_at').eq('organization_id',org).eq('job_id',selected.id).order('id').limit(10):{data:[],error:null}
 const error=[jobsQ,queueQ,existingQ,selectedQ,eventsQ].some(q=>q.error)
 const runnable=selected&&['ready','retry_wait'].includes(selected.effective_status),notDue=selected?.status==='retry_wait'&&Date.parse(selected.next_attempt_at)>Date.now(),canReview=selected?.effective_status==='needs_reconciliation'&&!(eventsQ.data??[]).some(e=>e.event_kind==='attempt'&&e.actor_id===user.id)
 return <div className="shell"><aside><span className="brand">AGRODESPACHO</span><small>ENSAYOS FISCALES</small><nav><Link href={'/finance/documents?org='+org+'&tab=queue'}>Cola de documentos</Link><Link href={href()}>Historial de ensayos</Link><Link href={'/finance/documents/simulation/worklist?'+new URLSearchParams({org})}>Bandeja de control fiscal</Link><Link href={'/?org='+org}>Inicio</Link></nav></aside><main className="workspace"><header><div><h1>Adaptador fiscal simulado</h1><p>Entorno local de contrato · Sin transmisión externa</p></div></header><section className="panel"><h2>Sin validez fiscal</h2><p>El resultado de un ensayo es generado internamente. No contiene CUFE, CUDE, firma electrónica ni respuesta oficial DIAN; no altera la preparación documental, cartera o contabilidad. No uses este módulo para certificar una factura.</p></section>
 {error?<section className="panel"><p role="alert">No se pudo confirmar la consulta. Operaciones deshabilitadas.</p></section>:<>
 {queue&&<section className="panel"><h2>Preparación del ensayo</h2>{existingQ.data?<p><Link href={href(1,existingQ.data.id)}>Consultar ensayo existente</Link></p>:queueQ.data?.status==='awaiting_adapter'&&queueQ.data.environment==='sandbox'?<><p>{queueQ.data.internal_reference}</p><SimulationCreate org={org} queueId={queue}/></>:<p>Cola no disponible o cancelada.</p>}</section>}
 <section className="panel"><h2>Historial de ensayos</h2><div className="table-wrap"><table><thead><tr>{['Documento','Escenario','Estado','Intentos','Detalle'].map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{(jobsQ.data??[]).map(j=><tr key={j.id}><td>{j.internal_reference}</td><td>{labels[j.scenario]}</td><td>{labels[j.effective_status]}</td><td>{j.attempt_count}/3</td><td><Link href={href(page,j.id)}>Consultar</Link></td></tr>)}</tbody></table></div>{!jobsQ.data?.length&&<p>No hay ensayos registrados. Selecciona una cola sandbox desde Documentos.</p>}<div className="op-buttons">{page>1&&<Link href={href(page-1)}>Anterior</Link>}<span>Página {page} · {jobsQ.count??0}</span>{page*size<(jobsQ.count??0)&&<Link href={href(page+1)}>Siguiente</Link>}</div></section>
 {selected&&<section className="panel"><h2>{selected.internal_reference} · {labels[selected.effective_status]}</h2><p>Adaptador local · {labels[selected.scenario]} · {selected.attempt_count}/3 intentos</p><p>Huella de la instantánea: <code>{selected.payload_sha256}</code></p>{selected.status==='retry_wait'&&<p>Próximo intento permitido: {selected.next_attempt_at}. Actualiza la página después de esa hora.</p>}{runnable&&<><SimulationRun key={selected.attempt_count+selected.status} org={org} id={selected.id} disabled={!!notDue}/><SimulationCancel org={org} id={selected.id}/></>}{canReview&&<SimulationReview org={org} id={selected.id}/>}{selected.effective_status==='needs_reconciliation'&&!canReview&&<p>Otro usuario financiero debe conciliar el resultado.</p>}<h3>Historial inalterable para usuarios</h3><div className="table-wrap"><table><thead><tr>{['Fecha','Evento','Intento','Código local','Resultado','Motivo'].map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{(eventsQ.data??[]).map(e=><tr key={e.id}><td>{e.occurred_at}</td><td>{e.event_kind}</td><td>{e.attempt_no}</td><td>{e.code}</td><td>{labels[e.outcome]}</td><td>{e.reason??'—'}</td></tr>)}</tbody></table></div></section>}
 </>}</main></div>
}
