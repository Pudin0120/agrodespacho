import Link from 'next/link'
import {redirect} from 'next/navigation'
import {supabase} from '../../../../lib/supabase'
import {gatewayReadiness,type GatewayReadiness} from '../../../../lib/fiscal-gateway'
import {GatewayProbeControl} from '../../../../features/documents/providers/gateway-probe'
import {ProviderConfiguration,ProviderReview,ProviderRetirement} from '../../../../features/documents/providers/forms'
import {capabilityLabels,type Profile} from '../../../../features/documents/providers/model'
import '../../../operations/operations.css'
export const dynamic='force-dynamic'
const gatewayLabels:Record<GatewayReadiness,string>={unsupported_adapter:'Adaptador externo no instalado',profile_not_reviewed:'Configuración sin revisión',production_disabled:'Producción bloqueada',not_configured:'Sin vinculación de servidor',invalid_configuration:'Configuración de servidor inválida',credentials_missing:'Credencial no disponible',configured:'Vinculación de servidor disponible; conectividad sin confirmar'}
const statuses=[['all','Todos'],['draft','Borradores'],['reviewed','Revisados'],['rejected','Rechazados'],['retired','Retirados']] as const
export default async function Providers({searchParams}:{searchParams:Promise<{org?:string;status?:string;page?:string}>}){
 const params=await searchParams,client=await supabase(),{data:{user}}=await client.auth.getUser()
 if(!user)redirect('/')
 const {data:members,error:memberError}=await client.from('memberships').select('organization_id,role').eq('user_id',user.id).eq('active',true).in('role',['owner','admin','accountant'])
 if(memberError)return <main className="workspace"><p role="alert">No se pudo verificar el acceso.</p></main>
 const member=members?.find(m=>m.organization_id===params.org)||(!params.org?members?.[0]:undefined)
 if(!member)redirect('/')
 const org=member.organization_id,admin=['owner','admin'].includes(member.role),status=statuses.find(([k])=>k===params.status)?.[0]??'all'
 const n=Number(params.page),page=Number.isSafeInteger(n)&&n>0?Math.min(n,10000):1,size=25
 const href=(s:string,p=1)=>'/finance/documents/providers?'+new URLSearchParams({org,status:s,page:String(p)})
 let query=client.from('fiscal_provider_profiles').select('id,provider_code,display_name,environment,capabilities,contract_reference,adapter_key,timeout_seconds,status,revision,created_by,created_at,review_note,retirement_reason',{count:'exact'}).eq('organization_id',org)
 if(status!=='all')query=query.eq('status',status)
 const [rows,readiness]=await Promise.all([query.order('created_at',{ascending:false}).order('id').range((page-1)*size,page*size-1),client.from('fiscal_provider_capability_summary').select('environment,document_kind,reviewed_profiles').eq('organization_id',org)])
 const profiles=(rows.data??[]) as Profile[]
 const counts=new Map((readiness.data??[]).map(r=>[r.environment+':'+r.document_kind,Number(r.reviewed_profiles)]))
 return <div className="shell"><aside><span className="brand">AGRODESPACHO</span><small>INTEGRACIÓN FISCAL</small><nav><Link href={'/finance/documents?'+new URLSearchParams({org,tab:'queue'})}>Documentos</Link><Link href={'/finance/documents/simulation/worklist?'+new URLSearchParams({org})}>Bandeja fiscal</Link><Link href={href('all')} aria-current="page">Proveedores</Link><Link href={'/finance/documents/preflight?'+new URLSearchParams({org})}>Preparación de adaptadores</Link><Link href={'/finance/documents/responses?'+new URLSearchParams({org})}>Respuestas de adaptadores</Link><Link href={'/finance/documents/incidents?'+new URLSearchParams({org})}>Incidencias fiscales</Link></nav></aside><main className="workspace"><header><div><h1>Proveedores de integración fiscal</h1><p>Catálogo contractual y evaluación de capacidades · Sin transmisión</p></div></header>
 {rows.error||readiness.error?<section className="panel"><p role="alert">No se pudo confirmar la consulta. Operaciones deshabilitadas.</p></section>:<>
 <section className="panel"><h2>Cobertura documental declarada</h2><p>Los perfiles revisados son candidatos de configuración, no conexiones habilitadas. Las credenciales permanecen en la configuración privada del servidor. Una prueba de conectividad no certifica homologación ni autoriza la emisión.</p><div className="table-wrap"><table><thead><tr><th>Documento</th><th>Pruebas</th><th>Producción (declarado)</th></tr></thead><tbody>{Object.entries(capabilityLabels).map(([k,l])=><tr key={k}><td>{l}</td>{['sandbox','production'].map(e=><td key={e}>{counts.get(e+':'+k)??0}</td>)}</tr>)}</tbody></table></div></section>
 {admin&&<section className="panel"><details><summary>Registrar proveedor</summary><ProviderConfiguration org={org}/></details></section>}
 <section className="panel"><h2>Configuraciones</h2><nav className="op-buttons">{statuses.map(([k,l])=><Link key={k} href={href(k)} aria-current={status===k?'page':undefined}>{l}</Link>)}</nav>{profiles.map(p=><details className="op-record" key={p.id+':'+p.revision}><summary>{p.display_name} · {p.environment==='sandbox'?'Pruebas':'Producción'} · {statuses.find(([k])=>k===p.status)?.[1]} · v{p.revision}</summary><p>Código: {p.provider_code} · Adaptador: {p.adapter_key} · Tiempo máximo: {p.timeout_seconds}s</p><p>Referencia contractual: {p.contract_reference}</p><p>Capacidades: {p.capabilities.map(c=>capabilityLabels[c as keyof typeof capabilityLabels]??c).join(', ')}</p>{admin&&p.adapter_key==='gateway-contract-v1'&&<div><p>Conector externo: {gatewayLabels[gatewayReadiness({...p,organization_id:org})]}</p>{gatewayReadiness({...p,organization_id:org})==='configured'&&<GatewayProbeControl org={org} id={p.id} revision={p.revision}/>}</div>}{p.review_note&&<p>Revisión: {p.review_note}</p>}{p.retirement_reason&&<p>Retiro: {p.retirement_reason}</p>}
 {admin&&p.status==='draft'&&<details><summary>Editar borrador</summary><ProviderConfiguration org={org} profile={p}/></details>}{admin&&p.status==='draft'&&p.created_by!==user.id&&<ProviderReview org={org} profile={p}/>} {admin&&p.status==='draft'&&p.created_by===user.id&&<p>La revisión requiere otro administrador.</p>}{admin&&['draft','reviewed'].includes(p.status)&&<details><summary>Retirar configuración</summary><ProviderRetirement org={org} profile={p}/></details>}</details>)}{!profiles.length&&<p>No hay configuraciones en este estado.</p>}<div className="op-buttons">{page>1&&<Link href={href(status,page-1)}>Anterior</Link>}<span>Página {page} · {rows.count??0} registros</span>{page*size<(rows.count??0)&&<Link href={href(status,page+1)}>Siguiente</Link>}</div></section></>}
 </main></div>
}
