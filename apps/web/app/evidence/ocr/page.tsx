import {OperationalPagination} from '../../../features/operations/operational-pagination'
import Link from 'next/link'
import {redirect} from 'next/navigation'
import {supabase} from '../../../lib/supabase'
import {FinanceTransition} from '../../../features/finance/forms'
import {ReviewExtraction,RejectExtraction,EnqueueExtraction,EnqueueBatch,RecoverQueue,type Proposals} from '../../../features/ocr/forms'
import {categoryLabel} from '../../../features/evidence/catalog'
import {EcosystemHero,ControlStatus,InspectionFacts} from '../../../features/design/nexus-ecosystem'
import {NexusDataTable} from '../../../features/design/nexus-data-table'
import '../../operations/operations.css'
export const dynamic='force-dynamic'
const states:Record<string,string>={queued:'En cola',running:'Procesando',review:'Por revisar',approved:'Aprobado',rejected:'Rechazado',failed:'Fallido',cancelled:'Cancelado'}
type Job={id:string;evidence_id:string;category:string;status:string;attempt_count:number;created_by:string;worker_id:string|null;original_name:string;mean_word_confidence:number|null;page_count:number|null;failure_code:string|null}
type Evidence={id:string;category:string;original_name:string;captured_on:string}
const categories=['dispatch_photo','delivery_proof','invoice_original','payment_proof','unloading_proof','lot_receipt']
export default async function OCRPage({searchParams}:{searchParams:Promise<{org?:string;id?:string;tab?:string;page?:string;state?:string;q?:string;category?:string}>}){
 const params=await searchParams,client=await supabase(),{data:{user}}=await client.auth.getUser()
 if(!user)redirect('/')
 const userId=user.id
 const {data:members,error:memberError}=await client.from('memberships').select('organization_id,role').eq('user_id',userId).eq('active',true).in('role',['owner','admin','logistics','accountant'])
 if(memberError)return <main className="workspace"><p role="alert">No se pudieron verificar permisos.</p><Link href="/">Volver</Link></main>
 const member=members?.find(m=>m.organization_id===params.org)||(!params.org?members?.[0]:undefined)
 if(!member)redirect('/')
 const org=member.organization_id,tab=params.tab==='sources'?'sources':'jobs',page=Math.max(1,Math.min(10000,Number.isSafeInteger(Number(params.page))?Number(params.page):1)),size=25
 const state=typeof params.state==='string'&&Object.hasOwn(states,params.state)?params.state:'all',category=typeof params.category==='string'&&categories.includes(params.category)?params.category:'all',q=(typeof params.q==='string'?params.q:'').replace(/[%_\\*]/g,'').trim().slice(0,120)
 const href=(t:string,p=1,id?:string)=>'/evidence/ocr?'+new URLSearchParams({org,tab:t,page:String(p),...(t===tab?{state,q,category}:{}),...(id?{id}:{})})
 let jobList=client.from('ocr_review_queue').select('*',{count:'exact'}).eq('organization_id',org),sourceList=client.from('evidence_current').select('id,category,original_name,captured_on',{count:'exact'}).eq('organization_id',org).in('category',categories)
 if(state!=='all')jobList=jobList.eq('status',state)
 if(category!=='all'){jobList=jobList.eq('category',category);sourceList=sourceList.eq('category',category)}
 if(q){jobList=jobList.ilike('original_name','%'+q+'%');sourceList=sourceList.ilike('original_name','%'+q+'%')}
 const empty=Promise.resolve({data:[],error:null,count:null})
 const [jobsQ,sourcesQ]=await Promise.all([
 tab==='jobs'?jobList.order('created_at',{ascending:false}).order('id').range((page-1)*size,page*size-1):empty,
 tab==='sources'?sourceList.order('created_at',{ascending:false}).order('id').range((page-1)*size,page*size-1):empty])
 const jobs=(jobsQ.data??[]) as Job[],sources=(sourcesQ.data??[]) as Evidence[],requestedId=typeof params.id==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(params.id)?params.id:'',selectedQ=requestedId?await client.from('ocr_review_queue').select('*').eq('organization_id',org).eq('id',requestedId).maybeSingle():{data:null,error:null},selected=selectedQ.data as Job|null
 const [resultQ,reviewQ,existingQ]=await Promise.all([
 selected?client.from('ocr_results').select('engine_version,raw_text,proposals,warnings,page_count,mean_word_confidence').eq('organization_id',org).eq('job_id',selected.id).maybeSingle():Promise.resolve({data:null,error:null}),
 selected?client.from('ocr_reviews').select('decision,corrected_fields,reason,reviewed_at').eq('organization_id',org).eq('job_id',selected.id).maybeSingle():Promise.resolve({data:null,error:null}),
 sources.length?client.from('ocr_review_queue').select('evidence_id,status').eq('organization_id',org).in('evidence_id',sources.map(s=>s.id)).in('status',['queued','running','review','approved']):empty])
 const [health,attempts]=await Promise.all([
 client.from('ocr_queue_health').select('id,queue_state,available_at,lease_until').eq('organization_id',org).in('status',['queued','running']).limit(100),
 selected?client.from('ocr_attempts').select('attempt_no,worker_id,started_at,lease_deadline,finished_at,outcome,failure_code').eq('organization_id',org).eq('job_id',selected.id).order('attempt_no'):empty
 ])
 const error=[jobsQ,sourcesQ,selectedQ,resultQ,reviewQ,existingQ,health,attempts].some(q=>q.error),result=resultQ.data,review=reviewQ.data,total=tab==='jobs'?jobsQ.count:sourcesQ.count
 return <div className="shell"><aside><span className="brand">AGRODESPACHO</span><small>EXTRACCIÓN DOCUMENTAL</small><nav><Link href={'/evidence?org='+org}>Expedientes privados</Link><Link href={href('sources')}>Solicitar OCR</Link><Link href={href('jobs')}>Cola y revisiones</Link>{['owner','admin'].includes(member.role)&&<Link href={'/evidence/identity?org='+org}>Verificación protegida de conductores</Link>}</nav></aside><main className="workspace"><header><div><small>OCR local</small><h1>{tab==='sources'?'Archivos elegibles':'Trabajos y revisión humana'}</h1><p className="muted">Extracciones propuestas, nunca asientos ni modificaciones automáticas</p></div></header>
 {error?<section className="panel"><p role="alert">No se pudieron consultar los trabajos. Operaciones deshabilitadas.</p></section>:<>
 <EcosystemHero area="fiscal" eyebrow="DOCUMENT EXTRACTION" title="Del documento a la propuesta verificable." description="Extracción óptica local con revisión independiente. No crea asientos ni modifica datos automáticamente." metrics={[{label:'Registros de la consulta',value:total},{label:'Trabajos listos visibles',value:(health.data??[]).filter(x=>x.queue_state==='ready').length,detail:'Hasta 100 trabajos consultados'},{label:'Concesiones vencidas visibles',value:(health.data??[]).filter(x=>x.queue_state==='expired').length}]} action={{href:'/evidence?org='+org,label:'Expedientes privados'}}/>
 <section className="panel"><p className="muted">Perfiles para facturas, básculas y comprobantes de transporte. Solo archivos aprobados. Este flujo excluye cédulas, licencias y documentos vehiculares sensibles. Los documentos de conductores tienen una cola protegida independiente. La cola necesita un trabajador local autorizado. Puede procesar varios archivos por sesión, con reintentos controlados; no hay procesamiento automático en la nube.</p>
 <div className="op-record"><strong>Estado de la cola visible</strong><p>Listos: {(health.data??[]).filter(x=>x.queue_state==='ready').length} · En espera de reintento: {(health.data??[]).filter(x=>x.queue_state==='backoff').length} · Procesando: {(health.data??[]).filter(x=>x.queue_state==='processing').length} · Permisos vencidos: {(health.data??[]).filter(x=>x.queue_state==='expired').length}</p>{['owner','admin'].includes(member.role)&&<RecoverQueue org={org}/>}</div>
 <form method="get" action="/evidence/ocr" className="op-grid"><input type="hidden" name="org" value={org}/><input type="hidden" name="tab" value={tab}/><label>Nombre de archivo<input name="q" type="search" defaultValue={q} maxLength={120}/></label><label>Categoría<select name="category" defaultValue={category}><option value="all">Todas</option>{categories.map(k=><option key={k} value={k}>{categoryLabel(k)}</option>)}</select></label>{tab==='jobs'&&<label>Estado<select name="state" defaultValue={state}><option value="all">Todos</option>{Object.entries(states).map(([k,l])=><option key={k} value={k}>{l}</option>)}</select></label>}<button>Consultar</button><Link href={'/evidence/ocr?'+new URLSearchParams({org,tab})}>Limpiar filtros</Link></form>
 {tab==='sources'&&<details><summary>Solicitar extracción en lote</summary><EnqueueBatch org={org} files={sources.filter(s=>!(existingQ.data??[]).some(j=>j.evidence_id===s.id))}/></details>}
 {tab==='sources'&&sources.map(s=><details className="op-record" key={s.id}><summary>{s.original_name} · {categoryLabel(s.category)} · {s.captured_on}</summary><p><a href={'/api/evidence?id='+s.id} download>Descargar original</a></p>{(existingQ.data??[]).some(j=>j.evidence_id===s.id)?<p>Ya existe una extracción activa o aprobada.</p>:<EnqueueExtraction org={org} id={s.id}/>}</details>)}
 {tab==='jobs'&&<div className="nx-eco-card-grid">{jobs.map(j=><article className="nx-eco-card" key={j.id}><div className="nx-eco-head"><ControlStatus label={states[j.status]??j.status} tone={j.status==='approved'?'success':j.status==='failed'||j.status==='rejected'?'danger':j.status==='review'?'warning':'neutral'}/><small>Intentos {j.attempt_count}/3</small></div><h3>{j.original_name}</h3><p>{categoryLabel(j.category)}{j.failure_code?' · '+j.failure_code:''}{j.mean_word_confidence!=null?' · Confianza media '+j.mean_word_confidence+'%':''}</p><Link href={href('jobs',page,j.id)}>Consultar trabajo →</Link></article>)}</div>}
 {!(tab==='sources'?sources.length:jobs.length)&&<p>No hay registros disponibles.</p>}</section>
 {requestedId&&!selected&&<section className="panel"><p role="status">Trabajo no disponible en esta empresa.</p></section>}{selected&&<section className="panel" key={selected.id+':'+selected.status}><h2>{selected.original_name}</h2><Link href={href(tab,page)}>Cerrar expediente</Link><p>{states[selected.status]} · <a href={'/api/evidence?id='+selected.evidence_id} download>Descargar archivo original</a></p>
 {selected.status==='queued'&&(selected.created_by===userId||['owner','admin'].includes(member.role))&&<FinanceTransition org={org} id={selected.id} action="ocr.cancel" label="Cancelar trabajo"/>}
 <h3>Intentos de procesamiento registrados</h3>{(attempts.data??[]).map(a=><div className="op-record" key={a.attempt_no}><strong>Intento {a.attempt_no} · {a.outcome??'En ejecución'}</strong><p>Inicio: {a.started_at} · Vencimiento: {a.lease_deadline}</p>{a.finished_at&&<p>Fin: {a.finished_at} · {a.failure_code??'Sin error registrado'}</p>}</div>)}{!(attempts.data??[]).length&&<p>Sin historial de intentos disponible.</p>}
 {result&&<><p>Motor {result.engine_version} · {result.page_count} páginas · Confianza media {result.mean_word_confidence??'—'}%</p><p className="muted">La confianza corresponde a lectura óptica, no a exactitud comercial ni fiscal.</p><details><summary>Texto reconocido (sin verificar)</summary><pre style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere',maxHeight:'28rem',overflow:'auto'}}>{result.raw_text}</pre></details>{(result.warnings as string[]).map((w,i)=><p key={i}>{w}</p>)}
 {selected.status==='review'&&<><ReviewExtraction org={org} id={selected.id} category={selected.category} proposals={result.proposals as Proposals} disabled={selected.created_by===userId||selected.worker_id===userId||(attempts.data??[]).some(a=>a.worker_id===userId)}/><RejectExtraction org={org} id={selected.id} disabled={selected.created_by===userId||selected.worker_id===userId||(attempts.data??[]).some(a=>a.worker_id===userId)}/></>}
 {review&&<><h3>Revisión conservada</h3><p>{review.decision} · {review.reason}</p><dl>{Object.entries(review.corrected_fields as Record<string,string>).map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl></>}</>}
 </section>}
 <section className="panel"><OperationalPagination page={page} size={size} count={total} loaded={(tab==='jobs'?jobsQ.data:sourcesQ.data)?.length??0} href={p=>href(tab,p)}/></section></>}</main></div>
}
