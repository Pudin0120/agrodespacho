import {RecordExplorer} from '../../../features/operations/record-explorer'
import {RecordSummary} from '../../../features/operations/nexus-operations'
import {filterText,filterUUID} from '../../../features/operations/query-filters'
import {OperationalPagination} from '../../../features/operations/operational-pagination'
import Link from 'next/link'
import {redirect} from 'next/navigation'
import {supabase} from '../../../lib/supabase'
import {QualityInspect,QualityRelease,type QualityLot} from '../../../features/operations/quality-forms'
import {EcosystemHero,ControlStatus,InspectionFacts,ReviewCoverage} from '../../../features/design/nexus-ecosystem'
import {NexusDataTable} from '../../../features/design/nexus-data-table'
import '../operations.css'
export const dynamic='force-dynamic'
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const states:Record<string,string>={unclassified:'Sin inspección registrada',ready:'Revisión interna vigente',hold:'Cuarentena',review_overdue:'Revisión vencida'}
export default async function Quality({searchParams}:{searchParams:Promise<{org?:string;lot?:string;filter?:string;page?:string;q?:string;branch?:string;product?:string}>}){
 const params=await searchParams,client=await supabase(),{data:{user}}=await client.auth.getUser()
 if(!user)redirect('/')
 const {data:members,error:memberError}=await client.from('memberships').select('organization_id,role').eq('user_id',user.id).eq('active',true).in('role',['owner','admin','logistics','commercial','accountant'])
 if(memberError)return <main className="workspace"><p role="alert">No se pudieron verificar los permisos.</p></main>
 const member=members?.find(m=>m.organization_id===params.org)||(!params.org?members?.[0]:undefined)
 if(!member)redirect('/')
 const org=member.organization_id,admin=['owner','admin'].includes(member.role),operator=admin||member.role==='logistics',id=params.lot&&uuid.test(params.lot)?params.lot:''
 const filter=params.filter&&Object.hasOwn(states,params.filter)?params.filter:'all'
 const n=Number(params.page),page=Number.isSafeInteger(n)&&n>0?Math.min(n,10000):1,size=25
 const search=filterText(params.q),branch=filterUUID(params.branch),productId=filterUUID(params.product)
 const href=(f=filter,p=1,lot='')=>'/operations/quality?'+new URLSearchParams({org,filter:f,page:String(p),q:search,branch,product:productId,...(lot?{lot}:{})})
 let q=client.from('lot_quality_status').select('*',{count:'exact'}).eq('organization_id',org).gt('on_hand_kg',0)
 if(filter!=='all')q=q.eq('quality_state',filter)
 if(search)q=q.ilike('lot_code','%'+search+'%')
 if(branch)q=q.eq('branch_id',branch)
 if(productId)q=q.eq('product_id',productId)
 const [company,list,selected,products,branches,presentations]=await Promise.all([
 client.from('organizations').select('timezone,name').eq('id',org).single(),
 q.order('review_due_on',{ascending:true,nullsFirst:false}).order('lot_id').range((page-1)*size,page*size-1),
 id?client.from('lot_quality_status').select('*').eq('organization_id',org).eq('lot_id',id).maybeSingle():Promise.resolve({data:null,error:null}),
 client.from('products').select('id,name').eq('organization_id',org).limit(1000),
 client.from('branches').select('id,name').eq('organization_id',org).limit(1000),
 client.from('presentations').select('id,name').eq('organization_id',org).limit(1000)])
 if(company.error||!company.data)return <main className="workspace"><p role="alert">No se pudo consultar la empresa.</p></main>
 const parts=new Intl.DateTimeFormat('en-CA',{timeZone:company.data.timezone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()),today=['year','month','day'].map(k=>parts.find(p=>p.type===k)?.value).join('-')
 const j=selected.data as QualityLot|null,empty=Promise.resolve({data:[],error:null})
 const [history,releases]=await Promise.all([j?client.from('lot_quality_inspections').select('id,inspected_on,grade,harvested_on,review_due_on,sample_kg,defect_percent,temperature_c,outcome,note,hold_required').eq('organization_id',org).eq('lot_id',j.lot_id).order('sequence_no',{ascending:false}).limit(100):empty,j?client.from('lot_quality_releases').select('id,inspection_id,reason,created_at').eq('organization_id',org).eq('lot_id',j.lot_id).order('created_at',{ascending:false}).limit(100):empty])
 const names=new Map([...(products.data??[]),...(branches.data??[]),...(presentations.data??[])].map(r=>[r.id,r.name]))
 const error=[list,selected,products,branches,presentations,history,releases].some(r=>r.error),count=list.count
 const product=(r:QualityLot)=>(names.get(r.product_id)??r.product_id)+' · '+(names.get(r.presentation_id)??r.presentation_id)
 return <div className="shell"><aside><span className="brand">AGRODESPACHO</span><small>CALIDAD AGRÍCOLA</small><nav><Link href={href('all')}>Control de calidad</Link><Link href={'/operations/warehouse?'+new URLSearchParams({org})}>Almacenes y conteos</Link>{admin&&<Link href={'/operations/transformations?'+new URLSearchParams({org})}>Genealogía de lotes</Link>}<Link href={'/operations/quick?'+new URLSearchParams({org})}>Despacho rápido</Link></nav></aside><main className="workspace"><header><div><small>{company.data.name}</small><h1>Calidad y trazabilidad de lotes</h1><p>Inspecciones, clasificación, retención y fechas de revisión.</p></div><Link href={href(filter,page,id)}>Actualizar</Link></header>
 <section className="panel"><p>Los lotes sin clasificación conservan la operación existente. Una inspección en cuarentena o con revisión vencida impide reservar y despachar. La fecha de revisión es un control interno definido por el operador, no una certificación de inocuidad o caducidad legal.</p><nav className="op-buttons">{[['all','Todos'],...Object.entries(states)].map(([k,label])=><Link key={k} href={href(k)} aria-current={k===filter?'page':undefined}>{label}</Link>)}</nav></section>
 {error?<section className="panel"><p role="alert">No se pudo verificar el expediente. Operaciones deshabilitadas.</p></section>:<>
 <EcosystemHero area="inventory" eyebrow="QUALITY CONTROL" title="Cada lote, bajo control." description="Inspección, clasificación y cuarentena. Los estados internos no equivalen a certificación de inocuidad." metrics={[{label:'Lotes de la consulta',value:count},{label:'En cuarentena en página',value:(list.data??[]).filter(r=>r.quality_state==='hold').length},{label:'Revisión vencida en página',value:(list.data??[]).filter(r=>r.quality_state==='review_overdue').length}]} action={{href:'/operations/warehouse?org='+org,label:'Consultar almacenes'}}/>
 <section className="panel"><h2>Existencias físicas ({count??'—'})</h2><form method="get" action="/operations/quality" className="op-grid"><input type="hidden" name="org" value={org}/><input type="hidden" name="filter" value={filter}/><label>Código de lote<input type="search" name="q" defaultValue={search} maxLength={120}/></label><label>Sucursal<select name="branch" defaultValue={branch}><option value="">Todas</option>{branch&&!(branches.data??[]).some(b=>b.id===branch)&&<option value={branch}>Sucursal seleccionada</option>}{(branches.data??[]).map(b=><option key={b.id} value={b.id}>{b.name}</option>)}</select></label><label>Producto<select name="product" defaultValue={productId}><option value="">Todos</option>{productId&&!(products.data??[]).some(p=>p.id===productId)&&<option value={productId}>Producto seleccionado</option>}{(products.data??[]).map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label><button>Consultar</button><Link href={'/operations/quality?'+new URLSearchParams({org,filter})}>Limpiar filtros</Link></form><NexusDataTable key={[org,filter,page,search,branch,productId].join(':')} label="Control de lotes" scope="Página actual de existencias físicas." columns={[{label:'Lote'},{label:'Producto'},{label:'Sucursal'},{label:'Peso físico',numeric:true},{label:'Clasificación'},{label:'Estado'},{label:'Próxima revisión'},{label:'Detalle'}]} rows={((list.data??[]) as QualityLot[]).map(r=>({id:r.lot_id,search:[r.lot_code,product(r),names.get(r.branch_id)??r.branch_id,r.grade,states[r.quality_state],r.review_due_on].join(' '),cells:[r.lot_code,product(r),names.get(r.branch_id)??r.branch_id,r.on_hand_kg+' kg',r.grade??'—',<ControlStatus label={states[r.quality_state]??r.quality_state} tone={r.quality_state==='hold'?'danger':r.quality_state==='review_overdue'?'warning':r.quality_state==='ready'?'success':'neutral'}/>,r.review_due_on??'Sin fecha',<Link href={href(filter,page,r.lot_id)}>Consultar</Link>]}))}/>{count===0&&<p>Sin lotes en esta consulta.</p>}<OperationalPagination page={page} size={size} count={list.count} loaded={list.data?.length??0} href={p=>href(filter,p)}/></section>
 {id&&!j&&<section className="panel"><p>Lote no disponible.</p></section>}
 {j&&<section className="panel" key={j.lot_id+':'+j.inspection_id+':'+j.release_id}><h2>{j.lot_code}</h2><p>{product(j)} · {names.get(j.branch_id)} · {j.on_hand_kg} kg físicos · {j.reserved_qty} unidades reservadas</p><ControlStatus label={states[j.quality_state]??j.quality_state} tone={j.quality_state==='hold'?'danger':j.quality_state==='review_overdue'?'warning':j.quality_state==='ready'?'success':'neutral'}/><InspectionFacts items={[{label:'Clasificación',value:j.grade??'Sin registrar'},{label:'Próxima revisión',value:j.review_due_on??'Sin fecha'},{label:'Cosecha',value:j.harvested_on??'No registrada'},{label:'Defectos en muestra',value:j.defect_percent===null?'—':j.defect_percent+' %'},{label:'Temperatura',value:j.temperature_c===null?'—':j.temperature_c+' °C'}]}/><nav className="op-buttons"><Link href={href(filter,page)}>Cerrar expediente</Link>{member.role!=='commercial'&&<Link href={'/operations/warehouse?'+new URLSearchParams({org,id:j.lot_id})}>Consultar existencias</Link>}{(admin||member.role==='accountant')&&<Link href={'/operations/transformations?'+new URLSearchParams({org,lot:j.lot_id})}>Genealogía</Link>}{(admin||member.role==='logistics'||member.role==='accountant')&&<Link href={'/operations/weighing?'+new URLSearchParams({org,kind:'receipt',source:j.lot_id})}>Pesaje de recepción (si aplica)</Link>}</nav>
 {operator&&<details><summary>Registrar inspección y clasificación</summary><QualityInspect org={org} lot={j} today={today}/></details>}
 {j.quality_state==='hold'&&j.outcome==='conforming'&&j.review_due_on&&j.review_due_on>=today&&admin&&j.inspection_actor!==user.id&&<QualityRelease org={org} lot={j}/>}
 {j.quality_state==='hold'&&<p>Requiere una inspección conforme vigente y autorización de otro administrador antes de volver a operar.</p>}
 <h3>Historial de inspecciones (últimas 100)</h3><RecordExplorer key={j.lot_id+':'+j.inspection_id} label="inspecciones" records={(history.data??[]).map(i=>({id:i.id,search:[i.inspected_on,i.grade,i.review_due_on,i.note].join(' '),status:i.outcome,statusLabel:i.outcome==='hold'?'Retención':'Conforme',content:<details className="op-record nx-op-record"><RecordSummary area="business" title={i.grade} subtitle={i.inspected_on+' · Revisión '+i.review_due_on} status={i.outcome==='hold'?'reserved':'closed'} statusLabel={i.outcome==='hold'?'Retención':'Conforme'}/><div className="nx-op-record-body"><p>Muestra {i.sample_kg} kg · Defectos {i.defect_percent}% · Revisión {i.review_due_on} · Temperatura {i.temperature_c??'No registrada'}</p><p>{i.note}</p>{(releases.data??[]).filter(r=>r.inspection_id===i.id).map(r=><p key={r.id}>Liberación autorizada: {r.reason} · {r.created_at}</p>)}</div></details>}))}/>
 </section>}
 </>}
 </main></div>
}
