import Link from 'next/link'
import {redirect} from 'next/navigation'
import {supabase} from '../../../../lib/supabase'
import {PreflightCreate,PreflightDecision} from '../../../../features/documents/providers/preflight-forms'
import {capabilityLabels} from '../../../../features/documents/providers/model'
import '../../../operations/operations.css'
export const dynamic='force-dynamic'
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const states:Record<string,string>={prepared:'Por revisar',reviewed:'Revisado internamente',rejected:'Rechazado',cancelled:'Cancelado',invalidated:'Invalidado por cambio del origen o proveedor'}
type Job={id:string;queue_id:string;internal_reference:string;document_kind:string;provider_revision:number;manifest_sha256:string;payload_sha256:string;status:string;effective_status:string;revision:number;created_by:string;created_at:string;decision_reason:string|null;profile_snapshot:{provider_code:string;adapter_key:string;environment:string};manifest:{base_amount:string;line_count:number;currency:string;contract_version:number}}
export default async function Preflight({searchParams}:{searchParams:Promise<{org?:string;queue?:string;state?:string;page?:string}>}){
 const params=await searchParams,client=await supabase(),{data:{user}}=await client.auth.getUser()
 if(!user)redirect('/')
 const {data:members,error:memberError}=await client.from('memberships').select('organization_id,role').eq('user_id',user.id).eq('active',true).in('role',['owner','admin','accountant'])
 if(memberError)return <main className="workspace"><p role="alert">No se pudo verificar el acceso.</p></main>
 const member=members?.find(m=>m.organization_id===params.org)||(!params.org?members?.[0]:undefined)
 if(!member)redirect('/')
 const org=member.organization_id,queue=params.queue&&uuid.test(params.queue)?params.queue:'',state=Object.prototype.hasOwnProperty.call(states,params.state??'')?params.state!:'all'
 const n=Number(params.page),page=Number.isSafeInteger(n)&&n>0?Math.min(n,10000):1,size=25
 const href=(s:string,p=1)=>'/finance/documents/preflight?'+new URLSearchParams({org,state:s,page:String(p),...(queue?{queue}:{})})
 let query=client.from('fiscal_preflight_status').select('id,queue_id,internal_reference,document_kind,provider_revision,manifest_sha256,payload_sha256,status,effective_status,revision,created_by,created_at,decision_reason,profile_snapshot,manifest',{count:'exact'}).eq('organization_id',org)
 if(state!=='all')query=query.eq('effective_status',state)
 if(queue)query=query.eq('queue_id',queue)
 const [jobs,source,active]=await Promise.all([query.order('created_at',{ascending:false}).order('id').range((page-1)*size,page*size-1),queue?client.from('document_queue_status').select('id,internal_reference,document_kind,status,environment').eq('organization_id',org).eq('id',queue).maybeSingle():Promise.resolve({data:null,error:null}),queue?client.from('fiscal_preflight_jobs').select('id').eq('organization_id',org).eq('queue_id',queue).in('status',['prepared','reviewed']).maybeSingle():Promise.resolve({data:null,error:null})])
 const canCreate=source.data?.status==='awaiting_adapter'&&source.data.environment==='sandbox'&&!active.data
 const providers=canCreate?await client.from('fiscal_provider_profiles').select('id,display_name,provider_code,revision').eq('organization_id',org).eq('status','reviewed').eq('environment','sandbox').contains('capabilities',[source.data!.document_kind]).order('display_name').limit(200):{data:[],error:null}
 const failed=[jobs,source,active,providers].some(r=>r.error)
 return <div className="shell"><aside><span className="brand">AGRODESPACHO</span><small>CONTROL DE INTEGRACIÓN</small><nav><Link href={'/finance/documents?'+new URLSearchParams({org,tab:'queue'})}>Cola de documentos</Link><Link href={'/finance/documents/providers?'+new URLSearchParams({org})}>Proveedores</Link><Link href={'/finance/documents/preflight?'+new URLSearchParams({org})}>Todos los manifiestos</Link></nav></aside><main className="workspace"><header><div><h1>Preparación para adaptadores fiscales</h1><p>Validación de integridad, selección de proveedor y revisión independiente.</p></div></header>
 <section className="panel"><p>Este módulo conserva una huella verificable de la configuración y los datos internos. No genera XML fiscal, CUFE, CUDE, firma, autorización DIAN ni realiza comunicaciones externas.</p></section>
 {failed?<section className="panel"><p role="alert">No se pudo consultar la información. Operaciones deshabilitadas.</p></section>:<>
 {queue&&<section className="panel"><h2>Documento {source.data?.internal_reference??'no disponible'}</h2>{canCreate?(providers.data?.length?<PreflightCreate org={org} queueId={queue} providers={providers.data}/>:<p>No hay proveedores de pruebas revisados compatibles. <Link href={'/finance/documents/providers?'+new URLSearchParams({org})}>Gestionar proveedores</Link></p>):<p>{active.data?'Existe un manifiesto vigente. Consulta su detalle o cancélalo antes de preparar otro.':'El origen no está disponible para preparación.'}</p>}</section>}
 <section className="panel"><h2>Historial de preparación</h2><nav className="op-buttons">{Object.entries({all:'Todos',...states}).map(([k,l])=><Link key={k} href={href(k)} aria-current={k===state?'page':undefined}>{l}</Link>)}</nav>
 {((jobs.data??[]) as Job[]).map(j=><details className="op-record" key={j.id+':'+j.revision}><summary>{j.internal_reference} · {states[j.effective_status]??j.effective_status} · {j.profile_snapshot.provider_code}</summary><p>{capabilityLabels[j.document_kind as keyof typeof capabilityLabels]??j.document_kind} · {j.manifest.line_count} líneas · Base interna {j.manifest.base_amount} {j.manifest.currency}</p><p>Adaptador: {j.profile_snapshot.adapter_key} · Perfil v{j.provider_revision} · Contrato v{j.manifest.contract_version}</p><p>Huella del documento: <code>{j.payload_sha256}</code></p><p>Huella del manifiesto: <code>{j.manifest_sha256}</code></p>{j.decision_reason&&<p>Última decisión: {j.decision_reason}</p>}
 {j.effective_status==='prepared'&&(j.created_by!==user.id?<PreflightDecision org={org} id={j.id} revision={j.revision}/>:<p>Se requiere revisión de otro usuario financiero.</p>)}
 {['prepared','reviewed'].includes(j.status)&&<details><summary>Cancelar preparación</summary><PreflightDecision org={org} id={j.id} revision={j.revision} cancel/></details>}
 </details>)}{!jobs.data?.length&&<p>No hay manifiestos en esta consulta.</p>}<div className="op-buttons">{page>1&&<Link href={href(state,page-1)}>Anterior</Link>}<span>Página {page} · {jobs.count??0} registros</span>{page*size<(jobs.count??0)&&<Link href={href(state,page+1)}>Siguiente</Link>}</div></section></>}
 </main></div>
}
