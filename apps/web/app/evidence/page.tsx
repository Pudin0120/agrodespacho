import {OperationalPagination} from '../../features/operations/operational-pagination'
import Link from 'next/link'
import {redirect} from 'next/navigation'
import {supabase} from '../../lib/supabase'
import {FinanceTransition} from '../../features/finance/forms'
import {RecordExplorer} from '../../features/operations/record-explorer'
import {RecordSummary} from '../../features/operations/nexus-operations'
import '../../features/evidence/evidence.css'
import {EvidenceUpload,type Target} from '../../features/evidence/upload'
import {categories,categoryLabel} from '../../features/evidence/catalog'
import {EcosystemHero,ControlStatus,InspectionFacts} from '../../features/design/nexus-ecosystem'
import {NexusDataTable} from '../../features/design/nexus-data-table'
import '../operations/operations.css'
export const dynamic='force-dynamic'
const states:Record<string,string>={reserved:'Carga reservada',submitted:'Por revisar',approved:'Aprobado',rejected:'Rechazado',abandoned:'Abandonado',expired:'Vencido',expiring:'Próximo a vencer',valid:'Vigente',not_applicable:'No aplica'}
type Evidence={id:string;category:string;dispatch_id:string|null;driver_id:string|null;vehicle_id:string|null;business_document_id:string|null;treasury_event_id:string|null;transport_contract_id:string|null;lot_id:string|null;previous_id:string|null;original_name:string;mime_type:string;byte_size:number;captured_on:string;expires_on:string|null;purpose:string;status:string;created_by:string;review_note:string|null;validity?:string}
const targetId=(e:Evidence)=>e.dispatch_id??e.driver_id??e.vehicle_id??e.business_document_id??e.treasury_event_id??e.transport_contract_id??e.lot_id??''
export default async function EvidencePage({searchParams}:{searchParams:Promise<{org?:string;category?:string;tab?:string;page?:string;target?:string;q?:string;state?:string}>}){
 const params=await searchParams,client=await supabase(),{data:{user}}=await client.auth.getUser()
 if(!user)redirect('/')
 const {data:members,error:memberError}=await client.from('memberships').select('organization_id,role').eq('user_id',user.id).eq('active',true).in('role',['owner','admin','logistics','accountant'])
 const member=members?.find(m=>m.organization_id===params.org)||(!params.org?members?.[0]:undefined)
 if(memberError)return <main className="workspace"><p role="alert">No se pudieron verificar permisos.</p><Link href="/">Volver</Link></main>
 if(!member)redirect('/')
 const org=member.organization_id,admin=['owner','admin'].includes(member.role),allowed=categories.filter(c=>admin||c[2]===member.role)
 const category=allowed.find(c=>c[0]===params.category)?.[0]??allowed[0]?.[0]
 if(!category)redirect('/')
 const tab=params.tab==='current'?'current':params.tab==='expiry'?'expiry':'history',page=Math.max(1,Math.min(10000,Number.isSafeInteger(Number(params.page))?Number(params.page):1)),size=25
 const target=typeof params.target==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(params.target)?params.target:''
 const targetColumn=category.startsWith('driver_')?'driver_id':category.startsWith('vehicle_')?'vehicle_id':category==='invoice_original'?'business_document_id':category==='payment_proof'?'treasury_event_id':category==='unloading_proof'?'transport_contract_id':category==='lot_receipt'?'lot_id':'dispatch_id'
 const q=(typeof params.q==='string'?params.q:'').replace(/[%_\\*]/g,'').trim().slice(0,120),state=typeof params.state==='string'&&['reserved','submitted','approved','rejected','abandoned'].includes(params.state)?params.state:'all'
 const href=(c:string,t:string,p=1)=>'/evidence?'+new URLSearchParams({org,category:c,tab:t,page:String(p),...(target&&c===category?{target}:{}),...(c===category&&t===tab?{q,state}:{})})
 const empty=Promise.resolve({data:[],error:null,count:null})
 let base=client.from(tab==='history'?'evidence_files':'evidence_current').select('*',{count:'exact'}).eq('organization_id',org).eq('category',category)
 if(target)base=base.eq(targetColumn,target)
 if(q)base=base.ilike('original_name','%'+q+'%')
 if(tab==='history'&&state!=='all')base=base.eq('status',state)
 const query=tab==='expiry'?base.in('validity',['expired','expiring']).order('expires_on').order('id'):base.order('created_at',{ascending:false}).order('id')
 const targetTable=category.startsWith('driver_')?'driver_profiles':category.startsWith('vehicle_')?'vehicles':category==='invoice_original'?'business_documents':category==='payment_proof'?'treasury_events':category==='unloading_proof'?'transport_contracts':category==='lot_receipt'?'stock_lots':'dispatches'
 const targetFields:Record<string,string>={driver_profiles:'party_id',vehicles:'id,plate,vehicle_type',business_documents:'id,internal_reference,document_kind,document_date',treasury_events:'id,external_reference,business_date',transport_contracts:'id,kind,dispatch_id',stock_lots:'id,lot_code',dispatches:'id,reference,vehicle_plate_snapshot,scheduled_date'}
 let targetsQuery=client.from(targetTable).select(targetFields[targetTable]).eq('organization_id',org)
 let previousQuery=client.from('evidence_current').select('*').eq('organization_id',org).eq('category',category)
 if(target){targetsQuery=targetsQuery.eq(targetTable==='driver_profiles'?'party_id':'id',target);previousQuery=previousQuery.eq(targetColumn,target)}
 const [company,rowsQ,previousQ,targetsQ,driversQ]=await Promise.all([
 client.from('organizations').select('name,timezone').eq('id',org).single(),query.range((page-1)*size,page*size-1),
 tab==='history'?previousQuery.limit(500):empty,
 targetsQuery.limit(500),
 targetTable==='driver_profiles'?client.from('parties').select('id,display_name').eq('organization_id',org).limit(1000):empty
 ])
 const driverNames=Object.fromEntries((driversQ.data??[]).map(d=>[d.id,d.display_name]))
 type TargetRow={id?:string;party_id?:string;plate?:string;vehicle_type?:string;internal_reference?:string|null;document_kind?:string;document_date?:string;external_reference?:string;business_date?:string;kind?:string;dispatch_id?:string;lot_code?:string;reference?:string|null;vehicle_plate_snapshot?:string;scheduled_date?:string}
 const targets:Target[]=((targetsQ.data??[]) as unknown as TargetRow[]).map(r=>{const id=r.id??r.party_id??'';const label=targetTable==='driver_profiles'?driverNames[id]:targetTable==='vehicles'?r.plate+' · '+r.vehicle_type:targetTable==='business_documents'?(r.internal_reference??r.document_kind)+' · '+r.document_date:targetTable==='treasury_events'?(r.external_reference??id)+' · '+r.business_date:targetTable==='transport_contracts'?r.kind+' · '+r.dispatch_id?.slice(0,8):targetTable==='stock_lots'?r.lot_code:(r.reference??r.vehicle_plate_snapshot)+' · '+r.scheduled_date;return {value:id,label:label??id}}).filter(t=>t.value)
 const names=Object.fromEntries(targets.map(t=>[t.value,t.label]))
 const parts=company.data?new Intl.DateTimeFormat('en-CA',{timeZone:company.data.timezone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()):[],today=['year','month','day'].map(k=>parts.find(p=>p.type===k)?.value).join('-')
 const error=[company,rowsQ,previousQ,targetsQ,driversQ].some(r=>r.error),rows=(rowsQ.data??[]) as Evidence[]
 const previous=((previousQ.data??[]) as Evidence[]).map(r=>({id:r.id,target_id:targetId(r),label:r.original_name+' · '+r.captured_on}))
 return <div className="shell"><aside><span className="brand">AGRODESPACHO</span><small>EXPEDIENTES PRIVADOS</small><nav><Link href={'/?org='+org}>Resumen</Link>{allowed.map(([k,label])=><Link key={k} aria-current={k===category?'page':undefined} href={href(k,'history')}>{label}</Link>)}<Link href={'/evidence/attestations?org='+org}>Aceptaciones documentales</Link><Link href={'/evidence/ocr?org='+org}>Extracción OCR local</Link></nav></aside><main className="workspace"><header><div><small>{company.data?.name}</small><h1>{categoryLabel(category)}</h1><p className="muted">Archivos privados · Revisión e historial</p></div><Link href={'/?org='+org}>Volver al panel</Link></header>
 {error?<section className="panel"><p role="alert">No se pudieron consultar los expedientes. Operaciones deshabilitadas.</p></section>:<>
 <EcosystemHero area="fiscal" eyebrow="PRIVATE EVIDENCE" title="Expedientes con trazabilidad y acceso controlado." description={categoryLabel(category)+'. Conservación de versiones y revisión humana. La recepción de archivos no equivale a aprobación.'} metrics={[{label:'Registros de la consulta',value:rowsQ.count},{label:'Por revisar en página',value:rows.filter(r=>r.status==='submitted').length},{label:'Vencidos en página',value:rows.filter(r=>r.validity==='expired').length}]}/>
 <section className="panel"><div className="companies">{[['history','Historial y carga'],['current','Versiones vigentes'],['expiry','Vencidos y próximos a vencer']].map(([k,label])=><Link key={k} className={tab===k?'selected':''} aria-current={tab===k?'page':undefined} href={href(category,k)}>{label}</Link>)}</div><p className="muted">Solo registra archivos necesarios para la operación. No compartas identificaciones personales fuera de los canales autorizados.</p>{target&&<p>Expediente seleccionado: {names[target]??'No disponible'} · <Link href={'/evidence?'+new URLSearchParams({org,category,tab})}>Ver todos</Link></p>}{tab==='history'&&(!target||targets.some(t=>t.value===target))&&<EvidenceUpload key={org+category+target} initialTarget={target} org={org} category={category} targets={targets} previous={previous} today={today} configured={Boolean(process.env.SUPABASE_EVIDENCE_SERVER_KEY)}/>}</section>
 <section className="panel"><h2>{tab==='expiry'?'Alertas de vencimiento':tab==='current'?'Últimas versiones aprobadas':'Historial y revisión'}</h2><form method="get" action="/evidence" className="op-grid"><input type="hidden" name="org" value={org}/><input type="hidden" name="category" value={category}/><input type="hidden" name="tab" value={tab}/>{target&&<input type="hidden" name="target" value={target}/>}<label>Nombre de archivo<input type="search" name="q" maxLength={120} defaultValue={q}/></label>{tab==='history'&&<label>Estado<select name="state" defaultValue={state}><option value="all">Todos</option>{['reserved','submitted','approved','rejected','abandoned'].map(k=><option key={k} value={k}>{states[k]}</option>)}</select></label>}<button>Consultar</button><Link href={'/evidence?'+new URLSearchParams({org,category,tab,...(target?{target}:{})})}>Limpiar filtros</Link></form>{rowsQ.count===0&&<p>No hay registros para esta consulta.</p>}
 {rows.length>0&&<RecordExplorer key={[org,category,tab,page,target,q,state].join(':')} label="archivos" records={rows.map(r=>({id:r.id,search:[r.original_name,names[targetId(r)],targetId(r),r.captured_on,r.expires_on,states[r.validity??''],r.purpose].join(' '),status:r.status,statusLabel:states[r.status]??r.status,content:<details className="op-record nx-op-record"><RecordSummary area="fiscal" title={r.original_name} subtitle={r.captured_on+' · '+(names[targetId(r)]??targetId(r).slice(0,8))} status={r.status} statusLabel={states[r.status]??r.status}/><div className="nx-op-record-body"><div className="nx-eco-head"><ControlStatus label={states[r.status]??r.status} tone={r.status==='approved'?'success':r.status==='rejected'?'danger':r.status==='submitted'?'warning':'neutral'}/>{r.validity&&<ControlStatus label={states[r.validity]??r.validity} tone={r.validity==='expired'?'danger':r.validity==='expiring'?'warning':'neutral'}/>}</div><InspectionFacts items={[{label:'Expediente',value:names[targetId(r)]??targetId(r).slice(0,8)},{label:'Captura',value:r.captured_on},{label:'Vencimiento',value:r.expires_on??'No aplica'}]}/><p>Finalidad: {r.purpose} · {Math.ceil(Number(r.byte_size)/1024)} KB</p>{r.previous_id&&<p>Reemplaza versión {r.previous_id.slice(0,8)}; el original se conserva.</p>}{r.review_note&&<p>Revisión: {r.review_note}</p>}
 {['submitted','approved','rejected'].includes(r.status)&&<p><a href={'/api/evidence?id='+r.id} download>Descargar archivo con verificación de integridad</a></p>}
 {admin&&r.status==='approved'&&['dispatch_photo','delivery_proof','invoice_original','payment_proof','unloading_proof','lot_receipt'].includes(r.category)&&<p><Link href={'/evidence/attestations?'+new URLSearchParams({org,id:r.id})}>Solicitar aceptación electrónica</Link></p>}
 {r.status==='reserved'&&(admin||r.created_by===user.id)&&<FinanceTransition org={org} id={r.id} action="evidence.abandon" label="Abandonar reserva"/>}
 {r.status==='submitted'&&<div className="op-grid"><FinanceTransition org={org} id={r.id} action="evidence.approve" label="Aprobar evidencia" disabled={r.created_by===user.id}/><FinanceTransition org={org} id={r.id} action="evidence.reject" label="Rechazar evidencia" reason disabled={r.created_by===user.id}/></div>}</div></details>}))}/>}
 </section><section className="panel"><OperationalPagination page={page} size={size} count={rowsQ.count} loaded={rows.length} href={p=>href(category,tab,p)}/><small>Los selectores de expedientes muestran hasta 500 registros. El acceso efectivo se valida en la base de datos.</small></section></>}</main></div>
}
