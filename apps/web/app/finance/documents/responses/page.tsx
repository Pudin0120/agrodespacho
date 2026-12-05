import Link from 'next/link'
import {redirect} from 'next/navigation'
import {supabase} from '../../../../lib/supabase'
import '../../../operations/operations.css'
export const dynamic='force-dynamic'
const labels:Record<string,string>={prepared:'Preparado',accepted_simulated:'Aceptación simulada',rejected_simulated:'Rechazo simulado',transient_failure:'Fallo temporal',unknown:'Resultado incierto',retry_exhausted:'Reintentos agotados',cancelled:'Cancelado'}
const date=(value:string)=>new Intl.DateTimeFormat('es-CO',{dateStyle:'short',timeStyle:'short',timeZone:'America/Bogota'}).format(new Date(value))
export default async function FiscalResponses({searchParams}:{searchParams:Promise<{org?:string;status?:string;page?:string}>}){
 const params=await searchParams,client=await supabase(),{data:{user}}=await client.auth.getUser()
 if(!user)redirect('/')
 const {data:members,error:memberError}=await client.from('memberships').select('organization_id,role').eq('user_id',user.id).eq('active',true).in('role',['owner','admin','accountant'])
 if(memberError)return <main className="workspace"><p role="alert">No se pudo verificar el acceso.</p></main>
 const member=members?.find(m=>m.organization_id===params.org)||(!params.org?members?.[0]:undefined)
 if(!member)redirect('/')
 const org=member.organization_id,status=Object.prototype.hasOwnProperty.call(labels,params.status??'')?params.status!:'all'
 const n=Number(params.page),page=Number.isSafeInteger(n)&&n>0?Math.min(n,10000):1,size=30
 const href=(s:string,p=1)=>'/finance/documents/responses?'+new URLSearchParams({org,status:s,page:String(p)})
 let query=client.from('fiscal_normalized_responses').select('event_id,job_id,preflight_id,queue_id,internal_reference,document_kind,attempt_no,event_kind,adapter_key,provenance,normalized_status,result_code,occurred_at,fiscal_validity,retry_possible,reconciliation_required',{count:'exact'}).eq('organization_id',org)
 if(status!=='all')query=query.eq('normalized_status',status)
 const rows=await query.order('occurred_at',{ascending:false}).order('event_id',{ascending:false}).range((page-1)*size,page*size-1)
 return <div className="shell"><aside><span className="brand">AGRODESPACHO</span><small>RESULTADOS DE INTEGRACIÓN</small><nav><Link href={'/finance/documents/simulation/worklist?'+new URLSearchParams({org})}>Bandeja fiscal</Link><Link href={'/finance/documents/providers?'+new URLSearchParams({org})}>Proveedores</Link><Link href={href('all')} aria-current="page">Respuestas normalizadas</Link><Link href={'/finance/documents/incidents?'+new URLSearchParams({org})}>Incidencias fiscales</Link></nav></aside><main className="workspace"><header><div><h1>Respuestas de adaptadores</h1><p>Historial de resultados y clasificación operativa.</p></div><Link href={href(status,page)}>Actualizar</Link></header><section className="panel"><p>El historial disponible corresponde a simulaciones locales; no acredita aceptación fiscal. Los estados describen cada evento histórico, no necesariamente el estado actual del documento.</p><nav className="op-buttons">{Object.entries({all:'Todos',...labels}).map(([k,l])=><Link key={k} href={href(k)} aria-current={k===status?'page':undefined}>{l}</Link>)}</nav></section>
 {rows.error?<section className="panel"><p role="alert">No se pudo cargar el historial.</p></section>:<section className="panel"><h2>Eventos registrados</h2><div className="table-wrap"><table><thead><tr>{['Fecha','Documento','Origen','Intento','Resultado','Código','Detalle'].map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{(rows.data??[]).map(r=><tr key={r.event_id}><td>{date(r.occurred_at)}</td><td>{r.internal_reference}</td><td>{r.provenance==='simulation'?'Simulación local':r.provenance} · {r.preflight_id?'Vinculado':'Sin vinculación'}</td><td>{r.attempt_no}</td><td>{labels[r.normalized_status]??r.normalized_status}</td><td>{r.result_code}</td><td><Link href={'/finance/documents/simulation?'+new URLSearchParams({org,id:r.job_id})}>Consultar ensayo</Link></td></tr>)}</tbody></table></div>{!rows.data?.length&&<p>No hay eventos en esta consulta.</p>}<div className="op-buttons">{page>1&&<Link href={href(status,page-1)}>Anterior</Link>}<span>Página {page} · {rows.count??0} eventos</span>{page*size<(rows.count??0)&&<Link href={href(status,page+1)}>Siguiente</Link>}</div></section>}
 </main></div>
}
