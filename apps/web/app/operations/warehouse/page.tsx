import Link from 'next/link'
import {redirect} from 'next/navigation'
import {supabase} from '../../../lib/supabase'
import {TransferStart,TransferResolve,CountRecord,CountReview,type WarehouseLot} from '../../../features/operations/warehouse-forms'
import {OperationsHero} from '../../../features/operations/nexus-operations'
import {LogisticsStatus} from '../../../features/operations/nexus-logistics'
import {NexusDataTable} from '../../../features/design/nexus-data-table'
import {OperationalPagination} from '../../../features/operations/operational-pagination'
import '../operations.css'
export const dynamic='force-dynamic'
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const labels:Record<string,string>={pending:'Pendiente',received:'Recibido',cancelled:'Cancelado',matched:'Conciliado',discrepancy:'Diferencia registrada',loss_applied:'Merma aplicada',rejected:'Rechazado'}
export default async function Warehouse({searchParams}:{searchParams:Promise<{org?:string;branch?:string;tab?:string;id?:string;page?:string}>}){
 const params=await searchParams,client=await supabase(),{data:{user}}=await client.auth.getUser()
 if(!user)redirect('/')
 const {data:members,error:memberError}=await client.from('memberships').select('organization_id,role').eq('user_id',user.id).eq('active',true).in('role',['owner','admin','logistics','accountant'])
 if(memberError)return <main className="workspace"><p role="alert">No se pudieron verificar los permisos.</p></main>
 const member=members?.find(m=>m.organization_id===params.org)||(!params.org?members?.[0]:undefined)
 if(!member)redirect('/')
 const org=member.organization_id,admin=['owner','admin'].includes(member.role),operator=admin||member.role==='logistics',id=params.id&&uuid.test(params.id)?params.id:'',branch=params.branch&&uuid.test(params.branch)?params.branch:'',tab=params.tab==='transfers'||params.tab==='counts'?params.tab:'stock'
 const n=Number(params.page),page=Number.isSafeInteger(n)&&n>0?Math.min(n,10000):1,size=25
 const href=(t=tab,p=1,detail='',b=branch)=>'/operations/warehouse?'+new URLSearchParams({org,tab:t,page:String(p),...(detail?{id:detail}:{}),...(b?{branch:b}:{})})
 const fields='lot_id,lot_code,branch_id,product_id,presentation_id,on_hand_qty,on_hand_kg,reserved_qty,reserved_kg,operable,pending_transfer_id,pending_count_id'
 let stock=client.from('warehouse_lot_status').select(fields,{count:'exact'}).eq('organization_id',org)
 if(branch)stock=stock.eq('branch_id',branch)
 const empty=Promise.resolve({data:[],error:null,count:0})
 const [branches,products,presentations,lots,transfers,counts,selectedLot,selectedTransfer,selectedCount]=await Promise.all([
 client.from('branches').select('id,name,active').eq('organization_id',org).order('name').limit(1000),
 client.from('products').select('id,name').eq('organization_id',org).limit(1000),
 client.from('presentations').select('id,name').eq('organization_id',org).limit(1000),
 tab==='stock'?stock.order('lot_code').order('lot_id').range((page-1)*size,page*size-1):empty,
 tab==='transfers'?client.from('warehouse_transfers').select('*',{count:'exact'}).eq('organization_id',org).order('created_at',{ascending:false}).order('id').range((page-1)*size,page*size-1):empty,
 tab==='counts'?client.from('warehouse_counts').select('*',{count:'exact'}).eq('organization_id',org).order('created_at',{ascending:false}).order('id').range((page-1)*size,page*size-1):empty,
 tab==='stock'&&id?client.from('warehouse_lot_status').select(fields).eq('organization_id',org).eq('lot_id',id).maybeSingle():Promise.resolve({data:null,error:null}),
 tab==='transfers'&&id?client.from('warehouse_transfers').select('*').eq('organization_id',org).eq('id',id).maybeSingle():Promise.resolve({data:null,error:null}),
 tab==='counts'&&id?client.from('warehouse_counts').select('*').eq('organization_id',org).eq('id',id).maybeSingle():Promise.resolve({data:null,error:null})
 ])
 const names=new Map([...(branches.data??[]),...(products.data??[]),...(presentations.data??[])].map(r=>[r.id,r.name]))
 const lot=selectedLot.data as WarehouseLot|null,t=selectedTransfer.data,c=selectedCount.data
 const count=(tab==='stock'?lots.count:tab==='transfers'?transfers.count:counts.count)??0
 const error=[branches,products,presentations,lots,transfers,counts,selectedLot,selectedTransfer,selectedCount].some(r=>r.error)
 const lotName=(r:WarehouseLot)=>names.get(r.product_id)+' · '+names.get(r.presentation_id)
 return <div className="shell"><aside><span className="brand">AGRODESPACHO</span><small>ALMACENES</small><nav><Link href={href('stock',1,'','')}>Existencias por sucursal</Link><Link href={href('transfers',1,'','')}>Traslados</Link><Link href={href('counts',1,'','')}>Conteos físicos</Link><Link href={'/operations/weighing?'+new URLSearchParams({org})}>Pesajes</Link><Link href={'/operations/quality?'+new URLSearchParams({org})}>Control de calidad</Link>{admin&&<Link href={'/operations/transformations?'+new URLSearchParams({org})}>División y consolidación</Link>}<Link href={'/operations?'+new URLSearchParams({org,tab:'stock'})}>Operación de inventario</Link><Link href={'/operations/costing?'+new URLSearchParams({org})}>Costos y correcciones</Link></nav></aside><main className="workspace"><header><div><h1>Control de almacenes</h1><p>Traslados completos de lotes y conciliación de cantidades físicas.</p></div><Link href={href(tab,page,id)}>Actualizar</Link></header>
 <section className="panel"><p>Los traslados pendientes conservan el saldo físico en origen, pero impiden nuevos movimientos. La recepción cambia la ubicación sin crear compras, ventas ni costo adicional. No se admiten traslados parciales ni recepciones con diferencias en este flujo.</p></section>
 {error?<section className="panel"><p role="alert">No se pudo verificar la información. Operaciones deshabilitadas.</p></section>:<>
 <OperationsHero eyebrow="AGRO / NEXUS · WAREHOUSE CONTROL" title="Trazabilidad desde el origen." description="Consulta saldos físicos, reservas, traslados y conciliaciones sin mezclar unidades." current={tab} steps={[{id:'stock',label:'Existencias',href:href('stock',1,'','')},{id:'transfers',label:'Traslados',href:href('transfers',1,'','')},{id:'counts',label:'Conteos físicos',href:href('counts',1,'','')}]} stats={[{label:'Registros de la consulta',value:count},{label:'Sucursales cargadas',value:(branches.data??[]).length}]}/>
 {tab==='stock'&&<section className="panel"><form method="get" action="/operations/warehouse"><input type="hidden" name="org" value={org}/><label>Sucursal<select name="branch" defaultValue={branch}><option value="">Todas</option>{(branches.data??[]).map(b=><option value={b.id} key={b.id}>{b.name}</option>)}</select></label><button>Filtrar</button></form></section>}
 <section className="panel"><h2>{tab==='stock'?'Lotes':tab==='transfers'?'Traslados':'Conteos'} ({count})</h2>
 {tab==='stock'&&<NexusDataTable label="Existencias por sucursal" scope="Página actual; utiliza el filtro de sucursal y la paginación para otras consultas." columns={[{label:'Lote'},{label:'Producto'},{label:'Sucursal'},{label:'Saldo físico'},{label:'Reservado'},{label:'Estado'},{label:'Detalle'}]} rows={((lots.data??[]) as WarehouseLot[]).map(r=>{const branch=names.get(r.branch_id)??r.branch_id,status=r.pending_transfer_id?'En traslado':r.operable?'Utilizable':'Bloqueado';return {id:r.lot_id,search:[r.lot_code,lotName(r),branch,status,r.pending_count_id?'Conteo pendiente':''].join(' '),cells:[r.lot_code,lotName(r),branch,r.on_hand_qty+' · '+r.on_hand_kg+' kg',r.reserved_qty+' · '+r.reserved_kg+' kg',<><LogisticsStatus status={r.pending_transfer_id?'conditional':r.operable?'available':'blocked'} label={status}/>{r.pending_count_id&&<p className="muted">Conteo pendiente</p>}</>,<Link href={href(tab,page,r.lot_id)}>Consultar</Link>]}})}/>}
 {tab==='transfers'&&(transfers.data??[]).map(r=><div className="op-record" key={r.id}><strong>{names.get(r.from_branch_id)} → {names.get(r.to_branch_id)} · {labels[r.status]}</strong><p>{r.quantity} unidades · {r.weight_kg} kg · {r.reason}</p><Link href={href(tab,page,r.id)}>Consultar traslado</Link></div>)}
 {tab==='counts'&&(counts.data??[]).map(r=><div className="op-record" key={r.id}><strong>{names.get(r.branch_id)} · {labels[r.status]}</strong><p>Esperado {r.expected_qty} / {r.expected_kg} kg · Contado {r.counted_qty} / {r.counted_kg} kg</p><Link href={href(tab,page,r.id)}>Consultar conteo</Link></div>)}
 {!count&&<p>Sin registros.</p>}<OperationalPagination page={page} size={size} count={tab==='stock'?lots.count:tab==='transfers'?transfers.count:counts.count} loaded={(tab==='stock'?lots.data:tab==='transfers'?transfers.data:counts.data)?.length??0} href={p=>href(tab,p)}/></section>
 {lot&&<section className="panel" key={lot.lot_id+':'+lot.pending_transfer_id+':'+lot.pending_count_id}><h2>{lot.lot_code}</h2><Link href={'/operations/weighing?'+new URLSearchParams({org,kind:'receipt',source:lot.lot_id})}>Consultar pesaje de recepción (si aplica)</Link><Link href={'/operations/quality?'+new URLSearchParams({org,lot:lot.lot_id})}>Consultar expediente de calidad</Link><p>{lotName(lot)} · {names.get(lot.branch_id)} · {lot.on_hand_qty} unidades · {lot.on_hand_kg} kg</p>{lot.pending_transfer_id&&<p><Link href={href('transfers',1,lot.pending_transfer_id,'')}>Consultar traslado pendiente</Link></p>}{lot.pending_count_id&&<p><Link href={href('counts',1,lot.pending_count_id,'')}>Consultar conteo pendiente</Link></p>}{operator&&<><details><summary>Trasladar lote completo</summary>{admin&&<p><Link href={'/operations/transformations?'+new URLSearchParams({org,lot:lot.lot_id})}>Separar una parte del lote para traslado parcial</Link></p>}<TransferStart org={org} lot={lot} branches={(branches.data??[]).filter(b=>b.active)}/></details><details><summary>Registrar conteo</summary><CountRecord org={org} lot={lot}/></details></>}</section>}
 {t&&<section className="panel" key={t.id+':'+t.revision}><h2>Traslado · {labels[t.status]}</h2><p>{names.get(t.from_branch_id)} → {names.get(t.to_branch_id)} · {t.quantity} unidades · {t.weight_kg} kg</p><p>{t.reason}</p>{t.resolution_note&&<p>{t.resolution_note}</p>}<Link href={href('stock',1,t.lot_id,'')}>Consultar lote</Link>{t.status==='pending'&&operator&&<>{t.created_by!==user.id?<TransferResolve org={org} id={t.id} revision={t.revision}/>:<p>La recepción debe confirmarla otro usuario autorizado.</p>}<details><summary>Cancelar traslado</summary><TransferResolve org={org} id={t.id} revision={t.revision} cancel/></details></>}</section>}
 {c&&<section className="panel" key={c.id+':'+c.revision}><h2>Conteo · {labels[c.status]}</h2><Link href={'/operations/weighing?'+new URLSearchParams({org,kind:'count',source:c.id})}>Conciliar pesaje del conteo</Link><p>Esperado {c.expected_qty} unidades / {c.expected_kg} kg · Contado {c.counted_qty} unidades / {c.counted_kg} kg</p><p>Diferencia: {Number(c.counted_qty)-Number(c.expected_qty)} unidades / {Number(c.counted_kg)-Number(c.expected_kg)} kg</p><p>{c.note}</p>{c.review_note&&<p>{c.review_note}</p>}<Link href={href('stock',1,c.lot_id,'')}>Consultar lote</Link>{c.status==='pending'&&admin&&c.created_by!==user.id&&<CountReview org={org} id={c.id} revision={c.revision} canLoss={Number(c.counted_qty)<Number(c.expected_qty)&&Number(c.counted_kg)<Number(c.expected_kg)}/>}
 {c.status==='pending'&&(!admin||c.created_by===user.id)&&<p>Requiere revisión de otro administrador.</p>}{c.correction_id&&<p>Corrección vinculada: {c.correction_id} · <Link href={'/operations/costing?'+new URLSearchParams({org})}>Consultar costos y correcciones</Link></p>}</section>}
 </>}
 </main></div>
}
