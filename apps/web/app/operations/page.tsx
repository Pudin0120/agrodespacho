import Link from 'next/link'
import {redirect} from 'next/navigation'
import {supabase} from '../../lib/supabase'
import {OrderForm,ReceiptForm,DispatchForm,DeliveryForm,TransitionForm} from '../../features/operations/forms'
import type {Branch,Party,PartyRole,Product,Presentation,Context,Lot,Driver,Vehicle,Dispatch,DispatchStop,DispatchItem,Delivery,OrderSummary} from '../../features/operations/types'
import './operations.css'
export const dynamic='force-dynamic'
const statuses:Record<string,string>={open:'Abierta',closed:'Cerrada',cancelled:'Cancelada',reserved:'Reservado',in_transit:'En tránsito',delivered:'Entregado',delivered_with_exceptions:'Entregado con novedades'}
const tabs=[['purchase','Compras'],['receipt','Recepción'],['stock','Inventario'],['sale','Ventas'],['dispatch','Despachos']] as const
type Tab=typeof tabs[number][0]
export default async function Operations({searchParams}:{searchParams:Promise<{org?:string;tab?:string}>}){
 const params=await searchParams,client=await supabase()
 const {data:{user}}=await client.auth.getUser()
 if(!user)redirect('/')
 const {data:members,error:memberError}=await client.from('memberships').select('organization_id,role').eq('user_id',user.id).eq('active',true)
 if(memberError)return <main className="workspace"><p role="alert">No fue posible consultar los permisos.</p><Link href="/">Volver</Link></main>
 const membership=members?.find(m=>m.organization_id===params.org)||(!params.org?members?.[0]:undefined)
 if(!membership)redirect('/')
 const org=membership.organization_id,role=membership.role
 const trade=['owner','admin','commercial'].includes(role),logistics=['owner','admin','logistics'].includes(role),receive=trade||logistics,financial=trade||role==='accountant'
 if(!receive&&!financial)redirect('/')
 const allowed=tabs.filter(([key])=>!['purchase','sale'].includes(key)||financial)
 const tab:Tab=allowed.find(([key])=>key===params.tab)?.[0]??allowed[0][0]
 const {data:company,error:companyError}=await client.from('organizations').select('name,timezone').eq('id',org).single()
 if(companyError||!company)return <main className="workspace"><p role="alert">No se pudo consultar la empresa.</p><Link href="/">Volver</Link></main>
 const dateParts=new Intl.DateTimeFormat('en-CA',{timeZone:company.timezone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date())
 const today=['year','month','day'].map(k=>dateParts.find(p=>p.type===k)?.value).join('-')
 const [br,pa,pr,prod,pre]=await Promise.all([
 client.from('branches').select('id,name,municipality').eq('organization_id',org).eq('active',true).order('name').limit(500),
 client.from('parties').select('id,display_name').eq('organization_id',org).eq('active',true).order('display_name').limit(500),
 client.from('party_roles').select('party_id,role').eq('organization_id',org).limit(2000),
 client.from('products').select('id,name,sku').eq('organization_id',org).eq('active',true).order('name').limit(500),
 client.from('presentations').select('id,product_id,name,unit,nominal_kg').eq('organization_id',org).eq('active',true).order('name').limit(1000)
 ])
 if([br,pa,pr,prod,pre].some(x=>x.error))return <main className="workspace"><p role="alert">No se pudieron cargar los catálogos. Verifica permisos y migraciones.</p><Link href="/">Volver</Link></main>
 const branches=(br.data??[]) as Branch[],parties=(pa.data??[]) as Party[],roles=(pr.data??[]) as PartyRole[],products=(prod.data??[]) as Product[],presentations=(pre.data??[]) as Presentation[]
 const suppliers=parties.filter(p=>roles.some(r=>r.party_id===p.id&&['supplier','producer'].includes(r.role))),customers=parties.filter(p=>roles.some(r=>r.party_id===p.id&&r.role==='customer'))
 const [contextQuery,lotsQuery,orderQuery,driverQuery,vehicleQuery,tripQuery]=await Promise.all([
 ['receipt','dispatch'].includes(tab)?client.rpc('operation_context',{org}):Promise.resolve({data:null,error:null}),
 ['stock','dispatch'].includes(tab)?client.from('stock_lot_operability').select('id,branch_id,product_id,presentation_id,lot_code,on_hand_qty,reserved_qty,on_hand_kg,reserved_kg,received_at,operable,is_opening').eq('organization_id',org).order('received_at',{ascending:false}).limit(500):Promise.resolve({data:[],error:null}),
 tab==='purchase'||tab==='sale'?client.from(tab==='purchase'?'purchase_orders':'sale_orders').select('id,reference,status,pricing,business_date').eq('organization_id',org).order('business_date',{ascending:false}).limit(100):Promise.resolve({data:[],error:null}),
 tab==='dispatch'?client.from('driver_profiles').select('party_id,license_category,license_expires_on').eq('organization_id',org).eq('active',true).limit(500):Promise.resolve({data:[],error:null}),
 tab==='dispatch'?client.from('vehicles').select('id,plate,vehicle_type,capacity_kg').eq('organization_id',org).eq('active',true).limit(500):Promise.resolve({data:[],error:null}),
 tab==='dispatch'?client.from('dispatches').select('id,status,scheduled_date,driver_name_snapshot,vehicle_plate_snapshot,reference').eq('organization_id',org).order('created_at',{ascending:false}).limit(50):Promise.resolve({data:[],error:null})
 ])
 const queryError=[contextQuery,lotsQuery,orderQuery,driverQuery,vehicleQuery,tripQuery].some(x=>x.error)
 const context=(contextQuery.data??{pending_receipts:[],pending_sales:[]}) as Context,lots=(lotsQuery.data??[]) as Lot[],orders=(orderQuery.data??[]) as OrderSummary[],trips=(tripQuery.data??[]) as Dispatch[]
 const drivers=((driverQuery.data??[]) as Driver[]).filter(d=>parties.some(p=>p.id===d.party_id)).map(d=>({...d,name:parties.find(p=>p.id===d.party_id)!.display_name}))
 const vehicles=(vehicleQuery.data??[]) as Vehicle[]
 const ids=trips.map(t=>t.id)
 const [stopQuery,itemQuery,deliveryQuery]=ids.length?await Promise.all([
 client.from('dispatch_stops').select('id,dispatch_id,sequence_no,destination,contact_name,contact_phone').eq('organization_id',org).in('dispatch_id',ids).order('sequence_no').limit(2500),
 client.from('dispatch_items').select('id,dispatch_id,stop_id,lot_id,product_id,presentation_id,quantity,weight_kg').eq('organization_id',org).in('dispatch_id',ids).limit(5000),
 client.from('delivery_results').select('item_id,dispatch_id,accepted_qty,rejected_qty,missing_qty').eq('organization_id',org).in('dispatch_id',ids).limit(5000)
 ]):[{data:[],error:null},{data:[],error:null},{data:[],error:null}]
 const stops=(stopQuery.data??[]) as DispatchStop[],items=(itemQuery.data??[]) as DispatchItem[],deliveries=(deliveryQuery.data??[]) as Delivery[]
 return <div className="shell"><aside><span className="brand">AGRODESPACHO</span><small>CENTRO DE OPERACIONES</small><nav><Link href={'/?org='+org}>Resumen</Link>{allowed.map(([key,label])=><Link key={key} aria-current={tab===key?'page':undefined} href={'/operations?org='+org+'&tab='+key}>{label}</Link>)}{['owner','admin','accountant','logistics'].includes(role)&&<Link href={'/operations/costing?org='+org}>Inventario y costos</Link>}<Link href={'/evidence?org='+org}>Evidencias privadas</Link>{logistics&&<><Link href={'/operations/quick?org='+org}>Despacho rápido</Link><Link href={'/operations/routes?org='+org}>Rutas frecuentes</Link><Link href={'/operations/agenda?org='+org}>Agenda de transporte</Link><Link href={'/operations/rndc?org='+org}>RNDC y control documental</Link><Link href={'/operations/fleet?org='+org}>Flota y mantenimiento</Link><Link href={'/operations/warehouse?org='+org}>Almacenes y traslados</Link><Link href={'/operations/weighing?org='+org}>Pesajes</Link><Link href={'/operations/quality?org='+org}>Calidad agrícola</Link></>}{logistics&&<a href={'/field/index.html?org='+encodeURIComponent(org)}>Modo de campo sin conexión</a>}{financial&&<Link href={'/operations/prices?org='+org}>Precios diarios</Link>}<Link href={'/operations/catalog?org='+org}>Terceros, conductores y vehículos</Link></nav></aside><main className="workspace"><header><div><small>{company.name}</small><h1>{tabs.find(t=>t[0]===tab)?.[1]}</h1><p className="muted">Operaciones reales · {today}</p></div><Link href={'/?org='+org}>Volver al panel</Link></header>
 {queryError||stopQuery.error||itemQuery.error||deliveryQuery.error?<section className="panel"><p role="alert" className="error">No se pudo cargar la información operativa. No se permiten operaciones con datos incompletos.</p></section>:<>
 {(tab==='purchase'||tab==='sale')&&<>{trade&&<section className="panel"><h2>{tab==='purchase'?'Nueva negociación de compra':'Nuevo pedido de venta'}</h2><OrderForm key={org+tab} org={org} kind={tab} products={products} presentations={presentations} partyOptions={tab==='purchase'?suppliers:customers} branchOptions={branches} today={today}/></section>}<section className="panel"><h2>Historial de órdenes</h2>{!orders.length&&<p>Sin órdenes registradas.</p>}{orders.map(o=><details className="op-record" key={o.id}><summary>{o.reference||o.id.slice(0,8)} · {o.business_date} · {statuses[o.status]||o.status} · {o.pricing==='fixed'?'Precio fijo':'Precio abierto'}</summary>{trade&&o.status==='open'&&<div className="op-grid"><TransitionForm org={org} action={tab+'.close'} id={o.id} label="Cerrar orden"/><TransitionForm org={org} action={tab+'.cancel'} id={o.id} label="Cancelar orden"/></div>}</details>)}<small>Últimas 100 órdenes.</small></section></>}
 {tab==='receipt'&&<section className="panel"><h2>Recepciones pendientes</h2>{!context.pending_receipts.length&&<p>No hay compras pendientes de recepción.</p>}{context.pending_receipts.map(r=><details className="op-record" key={r.id}><summary>{r.supplier_name} · {r.product_name} · {r.presentation_name} · Pendiente: {r.pending_qty}</summary><p>{branches.find(b=>b.id===r.branch_id)?.name} · {r.business_date}</p>{receive&&<ReceiptForm org={org} receipt={r}/>}</details>)}</section>}
 {tab==='stock'&&<section className="panel"><h2>Existencias por lote</h2><div className="table-wrap"><table><thead><tr>{['Lote','Sucursal','Producto','Presentación','Existencia','Reservado','Disponible','Peso disponible kg'].map(x=><th key={x}>{x}</th>)}</tr></thead><tbody>{lots.map(l=><tr key={l.id}><td>{l.lot_code}{l.is_opening?' · Apertura':''}{l.operable===false?' · Bloqueado por contabilidad, traslado o calidad':''}</td><td>{branches.find(b=>b.id===l.branch_id)?.name||'—'}</td><td>{products.find(p=>p.id===l.product_id)?.name||'—'}</td><td>{presentations.find(p=>p.id===l.presentation_id)?.name||'—'}</td><td>{l.on_hand_qty}</td><td>{l.reserved_qty}</td><td>{l.operable===false?'0 (bloqueado)':(l.on_hand_qty-l.reserved_qty).toFixed(3)}</td><td>{l.operable===false?'0 (bloqueado)':(l.on_hand_kg-l.reserved_kg).toFixed(3)}</td></tr>)}</tbody></table></div><small>Hasta 500 lotes recientes.</small></section>}
 {tab==='dispatch'&&<>{logistics&&<section className="panel"><h2>Planificar despacho</h2><p><Link href={'/operations/quick?org='+org}>Abrir flujo integrado: conductor, vehículo, pedido, carga y tarifa</Link></p><DispatchForm key={org} org={org} branchOptions={branches} drivers={drivers} vehicles={vehicles} customers={customers} sales={context.pending_sales} lots={lots.filter(l=>l.operable!==false)} today={today}/></section>}<section className="panel"><h2>Control de viajes y entregas</h2>{!trips.length&&<p>No hay despachos registrados.</p>}{trips.map(t=><details className="op-record" key={t.id}><summary>{t.reference||t.id.slice(0,8)} · {t.vehicle_plate_snapshot} · {t.driver_name_snapshot} · {statuses[t.status]||t.status}</summary><p>Programado: {t.scheduled_date}</p>{logistics&&t.status==='reserved'&&<div className="op-grid"><TransitionForm org={org} action="dispatch.depart" id={t.id} label="Confirmar salida"/><TransitionForm org={org} action="dispatch.cancel" id={t.id} label="Cancelar y liberar reservas" reason/></div>}{stops.filter(s=>s.dispatch_id===t.id).map(s=><section className="op-stop" key={s.id}><h3>{s.sequence_no}. {s.destination}</h3><p>{s.contact_name} · {s.contact_phone}</p>{items.filter(i=>i.stop_id===s.id).map(i=>{const d=deliveries.find(x=>x.item_id===i.id);const p=presentations.find(x=>x.id===i.presentation_id);return <div className="op-record" key={i.id}><p>{products.find(x=>x.id===i.product_id)?.name||'Producto'} · {p?.name} · {i.quantity} · {i.weight_kg} kg</p>{d?<p>Aceptado {d.accepted_qty} / Rechazado {d.rejected_qty} / Faltante {d.missing_qty}</p>:logistics&&t.status==='in_transit'?<DeliveryForm org={org} dispatch={t} item={i} unit={p?.unit??'kg'}/>:null}</div>})}</section>)}</details>)}<small>Últimos 50 viajes; la consulta de detalle está acotada.</small></section></>}
 </>}</main></div>
}
