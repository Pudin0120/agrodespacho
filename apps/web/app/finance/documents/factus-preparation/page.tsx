import Link from 'next/link'
import {redirect} from 'next/navigation'
import {supabase} from '../../../../lib/supabase'
import {FactusPreparationForm,FactusPreparationReview} from '../../../../features/documents/factus-preparation'
import {EcosystemHero,ControlStatus,InspectionFacts,ComplianceBoundary} from '../../../../features/design/nexus-ecosystem'
import {NexusDataTable} from '../../../../features/design/nexus-data-table'
import '../../../operations/operations.css'
export const dynamic='force-dynamic'
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const labels:Record<string,string>={draft:'Pendiente de revisión',approved:'Revisado internamente',rejected:'Rechazado',cancelled:'Cancelado'}
const money=(n:number|string)=>new Intl.NumberFormat('es-CO',{style:'currency',currency:'COP',minimumFractionDigits:2,maximumFractionDigits:2}).format(Number(n))
type Line={name:string;quantity:string;price:string;unit_measure_code:string;taxes:{rate:string;is_excluded:boolean}[]}
export default async function Preparation({searchParams}:{searchParams:Promise<{org?:string;document?:string;page?:string}>}){
 const params=await searchParams,client=await supabase(),{data:{user}}=await client.auth.getUser()
 if(!user)redirect('/')
 const {data:members,error:memberError}=await client.from('memberships').select('organization_id,role').eq('user_id',user.id).eq('active',true).in('role',['owner','admin','accountant'])
 if(memberError)return <main className="workspace"><p role="alert">No se pudieron verificar los permisos.</p></main>
 const member=members?.find(m=>m.organization_id===params.org)||(!params.org?members?.[0]:undefined)
 if(!member)redirect('/')
 const org=member.organization_id,doc=params.document&&uuid.test(params.document)?params.document:'',n=Number(params.page),page=Number.isSafeInteger(n)&&n>0?Math.min(n,10000):1,size=20
 const href=(d=doc,p=1)=>'/finance/documents/factus-preparation?'+new URLSearchParams({org,page:String(p),...(d?{document:d}:{})})
 let query=client.from('document_fiscal_calculations').select('id,document_id,commercial_total,net_amount,vat_amount,payload,payload_sha256',{count:'exact'}).eq('organization_id',org).eq('status','approved').eq('payload->>purpose','internal_tax_inclusive_preview')
 if(doc)query=query.eq('document_id',doc)
 const [calcs,providers]=await Promise.all([query.order('created_at',{ascending:false}).order('id').range((page-1)*size,page*size-1),client.from('fiscal_provider_profiles').select('id,display_name,revision').eq('organization_id',org).eq('status','reviewed').eq('environment','sandbox').eq('adapter_key','factus-sandbox-v2').contains('capabilities',['sale_invoice']).order('display_name').limit(200)])
 const docs=(calcs.data??[]).map(c=>c.document_id)
 const packets=docs.length?await client.from('factus_invoice_preparations').select('*').eq('organization_id',org).in('document_id',docs).order('created_at',{ascending:false}).limit(1000):{data:[],error:null}
 const failed=[calcs,providers,packets].some(q=>q.error)
 return <div className="shell"><aside><span className="brand">AGRODESPACHO</span><small>PREPARACIÓN FACTUS</small><nav><Link href={'/finance/documents/fiscal?org='+org}>Reglas y desglose fiscal</Link><Link href={'/finance/documents/providers?org='+org}>Proveedores</Link><Link href={'/finance/documents?org='+org}>Documentos comerciales</Link></nav></aside><main className="workspace"><header><div><h1>Representación interna para Factus API v2</h1><p>Facturas comerciales revisadas · ninguna transmisión externa</p></div><Link href={href(doc,page)}>Actualizar</Link></header>
 {failed?<section className="panel"><p role="alert">No se pudo consultar la preparación. Operaciones deshabilitadas.</p></section>:<>
 <EcosystemHero area="fiscal" eyebrow="FACTUS PREPARATION" title="Representaciones listas para revisión." description="Datos estructurados de facturas comerciales. Este espacio no realiza transmisiones." metrics={[{label:'Desgloses aprobados',value:calcs.count},{label:'Perfiles sandbox visibles',value:(providers.data??[]).length,detail:'Hasta 200'},{label:'Página',value:page}]} action={{href:'/finance/documents/providers?org='+org,label:'Perfiles de integración'}}/><ComplianceBoundary mode="sandbox"/>
 <section className="panel"><p>Se prepara una representación estructurada del documento comercial, con datos del adquirente y totales reconciliados. La revisión no equivale a validación DIAN ni permite emisión. Se requiere verificar la identidad fiscal del emisor, seleccionar un rango válido, integrar el tratamiento contable del IVA y comprobar la aceptación real en sandbox.</p>{doc&&<Link href={href('')}>Mostrar todas las facturas</Link>}<h2>Facturas con desglose aprobado ({calcs.count??0})</h2>
 {(calcs.data??[]).map(c=>{
 const history=(packets.data??[]).filter(p=>p.document_id===c.document_id),active=history.find(p=>['draft','approved'].includes(p.status))
 const units=[...new Set<string>((c.payload.items as {unit:string}[]).map(i=>i.unit))]
 return <details className="op-record" key={c.id+':'+(active?.status??'none')} open={doc===c.document_id}><summary>{c.payload.internal_reference} · {money(c.commercial_total)} · {active?labels[active.status]:'Sin representación'}</summary><InspectionFacts items={[{label:'Base',value:money(c.net_amount)},{label:'IVA',value:money(c.vat_amount)},{label:'Fecha documental',value:c.payload.document_date},{label:'Representación',value:active?labels[active.status]:'Sin preparar'}]}/>
 {!active&&(providers.data?.length?<FactusPreparationForm org={org} calculation={c.id} providers={providers.data} units={units}/>:<p>No hay perfiles Factus sandbox revisados.</p>)}
 {active&&<><p>Proveedor v{active.provider_revision} · {labels[active.status]}</p><p>Municipio {active.inputs.municipality_code} · Forma {active.inputs.payment_form==='1'?'Contado':'Crédito'} · Medio {active.inputs.payment_method_code}</p><p>Huella: <code>{active.packet_sha256}</code></p><NexusDataTable label="Representación de líneas Factus" scope="Representación interna; no equivale a factura emitida." columns={[{"label":"Concepto"},{"label":"Cantidad","numeric":true},{"label":"Unidad fiscal"},{"label":"Precio sin IVA","numeric":true},{"label":"Tratamiento"}]} rows={(active.packet.candidate.items as Line[]).map((i,j)=>({id:String(j),search:[i.name,i.unit_measure_code,i.taxes.map(t=>t.is_excluded?'Excluido':t.rate+'%').join(', ')].join(' '),cells:[i.name,i.quantity,i.unit_measure_code,money(i.price),i.taxes.map(t=>t.is_excluded?'Excluido':t.rate+'%').join(', ')]}))}/>
 {active.review_note&&<p>Revisión: {active.review_note}</p>}{active.status==='draft'&&active.created_by!==user.id&&<><FactusPreparationReview org={org} id={active.id} decision="approved"/><FactusPreparationReview org={org} id={active.id} decision="rejected"/></>}{(active.status==='draft'||['owner','admin'].includes(member.role))&&<FactusPreparationReview org={org} id={active.id} decision="cancelled"/>}</>}
 <h3>Historial de preparaciones</h3>{history.map(p=><p key={p.id}>{p.created_at} · {labels[p.status]} · v{p.provider_revision} · {p.review_note??'Sin revisión'}</p>)}<Link href={href(c.document_id)}>Abrir documento</Link></details>})}
 {!calcs.data?.length&&<p>No hay facturas con desglose fiscal aprobado.</p>}<div className="op-buttons">{page>1&&<Link href={href(doc,page-1)}>Anterior</Link>}<span>Página {page}</span>{page*size<(calcs.count??0)&&<Link href={href(doc,page+1)}>Siguiente</Link>}</div></section></>}
 </main></div>
}
