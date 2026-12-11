import {filterUUID,filterRange,filterChoice,bogotaDateBounds} from '../../../features/operations/query-filters'
import {OperationalPagination} from '../../../features/operations/operational-pagination'
import Link from 'next/link'
import {redirect} from 'next/navigation'
import {supabase} from '../../../lib/supabase'
import {IdentityEnqueue,IdentityReview,IdentityCancel} from '../../../features/ocr/identity-forms'
import {EcosystemHero,ControlStatus,InspectionFacts,ProcessCoverage} from '../../../features/design/nexus-ecosystem'
import '../../operations/operations.css'
export const dynamic='force-dynamic'
const states:Record<string,string>={queued:'En cola',running:'Procesando',review:'Pendiente de revisión',approved:'Comprobación aprobada',rejected:'Rechazado',failed:'Fallido',cancelled:'Cancelado'}
const matches:Record<string,string>={match:'Coincidencia',mismatch:'Discrepancia',uncertain:'Incierto',not_applicable:'No aplica'}
const kinds:Record<string,string>={identity:'Identificación',license:'Licencia',uncertain:'Incierto',conflict:'Contradictorio'}
const category=(s:string)=>s==='driver_identity'?'Identificación del conductor':'Licencia de conducción'
export default async function Identity({searchParams}:{searchParams:Promise<{org?:string;tab?:string;id?:string;page?:string;state?:string;category?:string;evidence?:string;driver?:string;current?:string;from?:string;to?:string}>}){
 const params=await searchParams,client=await supabase(),{data:{user}}=await client.auth.getUser()
 if(!user)redirect('/')
 const {data:members,error}=await client.from('memberships').select('organization_id,role').eq('user_id',user.id).eq('active',true).in('role',['owner','admin'])
 if(error)return <main className="workspace"><p role="alert">No se pudieron verificar los permisos.</p></main>
 const member=members?.find(m=>m.organization_id===params.org)||(!params.org?members?.[0]:undefined)
 if(!member)redirect('/')
 const org=member.organization_id,tab=params.tab==='sources'?'sources':'jobs',id=filterUUID(params.id)
 const n=Number(params.page),page=Number.isSafeInteger(n)&&n>0?Math.min(n,10000):1,size=25
 const state=typeof params.state==='string'&&Object.hasOwn(states,params.state)?params.state:'all',categoryFilter=params.category==='driver_identity'||params.category==='driver_license'?params.category:'all'
 const evidenceId=filterUUID(params.evidence),driverId=filterUUID(params.driver),current=filterChoice(params.current,['current','changed'] as const),period=filterRange(params.from,params.to),bounds=bogotaDateBounds(period)
 const href=(t=tab,p=1,j='')=>'/evidence/identity?'+new URLSearchParams({org,tab:t,page:String(p),...(t===tab?{state,category:categoryFilter,current,from:period.start,to:period.end}:{}),...(evidenceId?{evidence:evidenceId}:{}),...(driverId?{driver:driverId}:{}),...(j?{id:j}:{})})
 let jobList=client.from('driver_document_check_status').select('*',{count:'exact'}).eq('organization_id',org),sourceList=client.from('evidence_current').select('id,driver_id,category,captured_on',{count:'exact'}).eq('organization_id',org).in('category',['driver_identity','driver_license'])
 if(state!=='all')jobList=jobList.eq('status',state)
 if(categoryFilter!=='all'){jobList=jobList.eq('category',categoryFilter);sourceList=sourceList.eq('category',categoryFilter)}
 if(evidenceId){jobList=jobList.eq('evidence_id',evidenceId);sourceList=sourceList.eq('id',evidenceId)}
 if(driverId){jobList=jobList.eq('driver_id',driverId);sourceList=sourceList.eq('driver_id',driverId)}
 if(current)jobList=jobList.eq('source_current',current==='current')
 if(bounds.start){jobList=jobList.gte('created_at',bounds.start);sourceList=sourceList.gte('created_at',bounds.start)}
 if(bounds.end){jobList=jobList.lte('created_at',bounds.end);sourceList=sourceList.lte('created_at',bounds.end)}
 const empty=Promise.resolve({data:[],error:null,count:0})
 const [jobs,sources,selected]=await Promise.all([
 tab==='jobs'&&period.valid?jobList.order('created_at',{ascending:false}).order('id').range((page-1)*size,page*size-1):empty,
 tab==='sources'&&period.valid?sourceList.order('created_at',{ascending:false}).order('id').range((page-1)*size,page*size-1):empty,
 id?client.from('driver_document_check_status').select('*').eq('organization_id',org).eq('id',id).maybeSingle():Promise.resolve({data:null,error:null})
 ])
 const sourceIds=(sources.data??[]).map(s=>s.id)
 const checks=sourceIds.length?await client.from('driver_document_check_status').select('id,evidence_id,status,source_current',{count:'exact'}).eq('organization_id',org).in('evidence_id',sourceIds).in('status',['queued','running','review','approved']):await empty
 const failed=[jobs,sources,selected,checks].some(r=>r.error)||checks.count!==checks.data?.length,j=selected.data,count=period.valid?(tab==='jobs'?jobs.count:sources.count):null
 const independent=j&&j.created_by!==user.id&&j.worker_id!==user.id
 return <div className="shell"><aside><span className="brand">AGRODESPACHO</span><small>VERIFICACIÓN PROTEGIDA</small><nav><Link href={href('sources')}>Documentos elegibles</Link><Link href={href('jobs')}>Comprobaciones</Link><Link href={'/evidence/ocr?'+new URLSearchParams({org})}>OCR comercial</Link><Link href={'/evidence?'+new URLSearchParams({org})}>Expedientes privados</Link></nav></aside><main className="workspace"><header><div><h1>Verificación de documentos de conductores</h1><p>Acceso administrativo · comparación local · revisión independiente</p></div><Link href={href(tab,page,id)}>Actualizar</Link></header>
 <section className="panel"><p>La cola protegida conserva únicamente indicadores de comparación y referencias al expediente. El texto reconocido y los números completos no se almacenan en los resultados. La clasificación es orientativa; no verifica autenticidad, biometría ni validez ante autoridades. La aprobación no cambia el catálogo ni autoriza por sí misma un despacho.</p><p>Ejecuta el trabajador local autorizado con la opción <code>--identity</code>. Las solicitudes interrumpidas quedan fallidas cuando se vuelve a consultar la cola mediante el trabajador; pueden solicitarse de nuevo.</p></section>
 {failed?<section className="panel"><p role="alert">No se pudo comprobar el expediente. Operaciones deshabilitadas.</p></section>:<>
 <EcosystemHero area="fiscal" eyebrow="PROTECTED IDENTITY CHECK" title="Comparación protegida de expedientes." description="Verificación documental interna, acceso administrativo y revisión independiente. No verifica autenticidad ni identidad biométrica." metrics={[{label:'Registros de la consulta',value:count},{label:'Por revisar en página',value:tab==='jobs'?(jobs.data??[]).filter(r=>r.status==='review').length:null},{label:'Modo',value:tab==='sources'?'Expedientes':'Comprobaciones'}]}/>
 <section className="panel"><h2>{tab==='sources'?'Documentos vigentes en expediente':'Comprobaciones registradas'} ({count??'—'})</h2><form method="get" action="/evidence/identity" className="op-grid"><input type="hidden" name="org" value={org}/><input type="hidden" name="tab" value={tab}/><label>Documento<select name="category" defaultValue={categoryFilter}><option value="all">Todos</option>{['driver_identity','driver_license'].map(k=><option key={k} value={k}>{category(k)}</option>)}</select></label>{tab==='jobs'&&<label>Estado<select name="state" defaultValue={state}><option value="all">Todos</option>{Object.entries(states).map(([k,l])=><option key={k} value={k}>{l}</option>)}</select></label>}{evidenceId&&<input type="hidden" name="evidence" value={evidenceId}/>} {driverId&&<input type="hidden" name="driver" value={driverId}/>} {tab==='jobs'&&<label>Estado del expediente<select name="current" defaultValue={current}><option value="">Todos</option><option value="current">Sin cambios</option><option value="changed">Modificado o sustituido</option></select></label>}<label>Registro desde (Colombia)<input type="date" name="from" defaultValue={period.start}/></label><label>Registro hasta (Colombia)<input type="date" name="to" defaultValue={period.end}/></label><button>Consultar</button><Link href={'/evidence/identity?'+new URLSearchParams({org,tab})}>Limpiar filtros</Link></form>
 {(evidenceId||driverId)&&<p role="status">Consulta limitada al expediente seleccionado. No se muestran números completos.</p>}{!period.valid&&<p role="alert">Corrige el rango de fechas.</p>}{tab==='sources'&&(sources.data??[]).map(s=>{const existing=(checks.data??[]).find(c=>c.evidence_id===s.id&&(c.status!=='approved'||c.source_current));return <details className="op-record" key={s.id}><summary>{category(s.category)} · {s.captured_on}</summary><p><Link href={'/evidence?'+new URLSearchParams({org,category:s.category,id:s.id})+'#evidence-detail'}>Expediente privado y versiones</Link></p><p><a href={'/api/evidence?id='+s.id} download>Consultar original privado</a></p>{existing?<Link href={href('jobs',1,existing.id)}>Consultar comprobación</Link>:<IdentityEnqueue org={org} id={s.id}/>}</details>})}
 {tab==='jobs'&&(jobs.data??[]).map(r=><div className="op-record" key={r.id}><strong>{r.display_name} · {r.masked_number}</strong><p>{category(r.category)} · {states[r.status]} · {r.source_current?'Expediente sin cambios':'Expediente modificado o sustituido'}</p><Link href={href('jobs',page,r.id)}>Consultar</Link></div>)}
 {count===0&&<p>No hay registros.</p>}{period.valid&&<OperationalPagination page={page} size={size} count={tab==='jobs'?jobs.count:sources.count} loaded={(tab==='jobs'?jobs.data:sources.data)?.length??0} href={p=>href(tab,p)}/>}</section>
 {id&&!j&&<section className="panel"><p>Comprobación no disponible.</p></section>}
 {j&&<section className="panel" key={j.id+':'+j.status}><h2>{j.display_name} · {j.masked_number}</h2><nav className="op-buttons"><Link href={href(tab,page)}>Cerrar comprobación</Link><Link href={'/evidence?'+new URLSearchParams({org,category:j.category,id:j.evidence_id})+'#evidence-detail'}>Archivo y versiones</Link><Link href={'/evidence/identity?'+new URLSearchParams({org,driver:j.driver_id,tab:'jobs'})}>Historial de comprobaciones del conductor</Link></nav><p>{category(j.category)} · {states[j.status]} · {j.source_current?'Versión actual':'Versión no vigente'}</p><p><a href={'/api/evidence?id='+j.evidence_id} download>Consultar original privado</a> · <Link href={'/operations/catalog?'+new URLSearchParams({org})}>Consultar catálogo autorizado</Link></p>
 {j.classification&&<InspectionFacts items={[{label:'Clasificación sugerida',value:kinds[j.classification]??'No informado'},{label:'Comparación del número',value:matches[j.number_match]??'No informado'},{label:'Categoría de licencia',value:matches[j.category_match]??'No informado'},{label:'Vencimiento de licencia',value:matches[j.expiry_match]??'No informado'}]}/>}
 {!j.source_current&&<p role="alert">La versión o el catálogo de referencia cambió. Esta comprobación no acredita la situación actual. No se permite aprobarla.</p>}{j.status==='running'&&j.lease_until&&Date.parse(j.lease_until)<=Date.now()&&<p role="status">La concesión del trabajador venció. El servidor debe conciliar su estado antes de iniciar otra comprobación.</p>}{j.failure_code&&<p>Resultado del procesamiento: {j.failure_code}</p>}
 {j.status==='queued'&&<IdentityCancel org={org} id={j.id}/>}
 {j.status==='review'&&independent&&<>{j.source_current&&<details><summary>Aprobar tras verificación manual</summary><IdentityReview org={org} id={j.id} license={j.category==='driver_license'} approve/></details>}<details><summary>Rechazar comprobación</summary><IdentityReview org={org} id={j.id} license={j.category==='driver_license'} approve={false}/></details></>}
 {j.status==='review'&&!independent&&<p>Otro administrador, distinto del solicitante y del trabajador, debe revisar el original.</p>}
 {j.reviewed_at&&<p>Revisión registrada: {j.reviewed_at}</p>}
 </section>}
 </>}
 </main></div>
}
