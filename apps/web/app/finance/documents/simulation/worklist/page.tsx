import Link from 'next/link'
import {redirect} from 'next/navigation'
import {SimulationBatch} from '../../../../../features/documents/simulation/batch-form'
import {supabase} from '../../../../../lib/supabase'
import {EcosystemHero,ControlStatus,InspectionFacts,ComplianceBoundary} from '../../../../../features/design/nexus-ecosystem'
import {NexusDataTable} from '../../../../../features/design/nexus-data-table'
import '../../../../operations/operations.css'

export const dynamic='force-dynamic'
const states=[
 ['not_started','Sin ensayo'],['ready','Listo'],['retry_due','Reintento disponible'],
 ['retry_wait','En espera'],['needs_reconciliation','Por conciliar'],
 ['simulated_rejected','Rechazado en ensayo'],['exhausted','Agotado'],
 ['simulated_accepted','Aceptado en ensayo'],['cancelled','Ensayo cancelado'],['source_cancelled','Origen cancelado'],['route_invalidated','Vinculación invalidada']
] as const
const kinds:Record<string,string>={sale_invoice:'Factura de venta',commission_invoice:'Factura de comisión',support_document:'Documento soporte',credit_note:'Nota crédito',debit_note:'Nota débito',support_adjustment:'Nota de ajuste'}
const date=(s:string|null)=>s?new Intl.DateTimeFormat('es-CO',{dateStyle:'short',timeStyle:'short',timeZone:'America/Bogota'}).format(new Date(s)):'—'
type Row={queue_id:string;job_id:string|null;internal_reference:string|null;document_kind:string;created_at:string;work_status:string;attempt_count:number|null;next_attempt_at:string|null;priority:number}
export default async function FiscalWorklist({searchParams}:{searchParams:Promise<{org?:string;state?:string;page?:string}>}){
 const params=await searchParams,client=await supabase(),{data:{user}}=await client.auth.getUser()
 if(!user)redirect('/')
 const {data:members,error:memberError}=await client.from('memberships').select('organization_id,role').eq('user_id',user.id).eq('active',true).in('role',['owner','admin','accountant'])
 if(memberError)return <main className="workspace"><p role="alert">No se pudo verificar el acceso.</p></main>
 const member=members?.find(m=>m.organization_id===params.org)||(!params.org?members?.[0]:undefined)
 if(!member)redirect('/')
 const org=member.organization_id,state=states.find(([k])=>k===params.state)?.[0]??'all'
 const n=Number(params.page),page=Number.isSafeInteger(n)&&n>0?Math.min(n,10000):1,size=30
 const href=(s:string,p=1)=>'/finance/documents/simulation/worklist?'+new URLSearchParams({org,state:s,page:String(p)})
 let query=client.from('fiscal_simulation_worklist').select('queue_id,job_id,internal_reference,document_kind,created_at,work_status,attempt_count,next_attempt_at,priority',{count:'exact'}).eq('organization_id',org)
 if(state!=='all')query=query.eq('work_status',state)
 const [rows,counts]=await Promise.all([query.order('priority').order('created_at').order('queue_id').range((page-1)*size,page*size-1),client.from('fiscal_simulation_worklist_counts').select('work_status,total').eq('organization_id',org)])
 const totals=new Map((counts.data??[]).map(r=>[String(r.work_status),Number(r.total)]))
 const total=Array.from(totals.values()).reduce((a,b)=>a+b,0)
 return <div className="shell"><aside><span className="brand">AGRODESPACHO</span><small>CONTROL FISCAL</small><nav><Link href={'/finance/documents?'+new URLSearchParams({org,tab:'queue'})}>Documentos</Link><Link href={'/finance/documents/simulation?'+new URLSearchParams({org})}>Historial de ensayos</Link><Link href={href('all')} aria-current="page">Bandeja operativa</Link><Link href={'/finance/documents/providers?'+new URLSearchParams({org})}>Proveedores fiscales</Link><Link href={'/finance/documents/preflight?'+new URLSearchParams({org})}>Preparación de adaptadores</Link><Link href={'/finance/documents/responses?'+new URLSearchParams({org})}>Respuestas de adaptadores</Link><Link href={'/finance/documents/incidents?'+new URLSearchParams({org})}>Incidencias fiscales</Link></nav></aside><main className="workspace"><header><div><h1>Bandeja de control fiscal</h1><p>Priorización de ensayos locales · Sin transmisión externa</p></div><Link href={href(state,page)}>Actualizar</Link></header>
 {rows.error||counts.error?<section className="panel"><p role="alert">No se pudo cargar la bandeja. No se muestran resultados parciales.</p></section>:<>
 <EcosystemHero area="fiscal" eyebrow="FISCAL WORKLIST" title="Prioridades para cada ensayo." description="Bandeja de trabajo local. Los resultados no constituyen validación fiscal." metrics={[{label:'Registros en bandeja',value:total},{label:'Registros del filtro',value:rows.count},{label:'Página',value:page}]} action={{href:'/finance/documents/simulation?org='+org,label:'Historial de ensayos'}}/><ComplianceBoundary mode="simulation"/>
 <section className="panel"><h2>Estado de la operación</h2><p>Los resultados son simulados y no constituyen validación DIAN.</p><div className="nx-eco-card-grid">{([['all','Todos'],...states] as const).map(([key,label])=><Link className="nx-eco-card nx-eco-filter-card" key={key} aria-current={state===key?'page':undefined} href={href(key)}><span>{label}</span><strong className="nx-eco-big">{key==='all'?total:totals.get(key)??0}</strong><small>{state===key?'Filtro seleccionado':'Consultar registros →'}</small></Link>)}</div></section>
 <SimulationBatch key={org+':'+state+':'+page} org={org} candidates={((rows.data??[]) as Row[]).flatMap(r=>r.job_id&&r.attempt_count!==null&&r.attempt_count<3&&['ready','retry_due'].includes(r.work_status)?[{id:r.job_id,attempt_count:r.attempt_count,reference:r.internal_reference??r.queue_id.slice(0,8),state:r.work_status}]:[])}/>
 <section className="panel"><h2>{state==='all'?'Documentos por prioridad':states.find(([key])=>key===state)?.[1]}</h2><NexusDataTable label="Bandeja de documentos para ensayo" searchable={false} scope="Página actual; la selección de candidatos utiliza la página consultada." columns={[{"label":"Documento"},{"label":"Tipo"},{"label":"Ingreso"},{"label":"Estado"},{"label":"Intentos"},{"label":"Próximo intento"},{"label":"Acción"}]} rows={((rows.data??[]) as Row[]).map(r=>({id:r.queue_id,search:[r.internal_reference??r.queue_id,kinds[r.document_kind]??r.document_kind,states.find(([k])=>k===r.work_status)?.[1]??r.work_status,date(r.created_at)].join(' '),cells:[r.internal_reference??r.queue_id.slice(0,8),kinds[r.document_kind]??r.document_kind,date(r.created_at),states.find(([k])=>k===r.work_status)?.[1]??r.work_status,r.attempt_count===null?'—':r.attempt_count+'/3',r.work_status==='retry_wait'||r.work_status==='retry_due'?date(r.next_attempt_at):'—',<Link href={'/finance/documents/simulation?'+new URLSearchParams({org,...(r.job_id?{id:r.job_id}:{queue:r.queue_id})})}>{r.work_status==='not_started'?'Preparar ensayo':r.work_status==='needs_reconciliation'?'Revisar conciliación':'Consultar'}</Link>]}))}/>{!rows.data?.length&&<p>No hay documentos en este estado.</p>}<div className="op-buttons">{page>1&&<Link href={href(state,page-1)}>Anterior</Link>}<span>Página {page} · {rows.count??0} registros</span>{page*size<(rows.count??0)&&<Link href={href(state,page+1)}>Siguiente</Link>}</div></section></>}
 </main></div>
}
