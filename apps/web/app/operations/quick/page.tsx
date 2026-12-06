import Link from 'next/link'
import {redirect} from 'next/navigation'
import {supabase} from '../../../lib/supabase'
import {RouteFromTrip,type Destination,type Route,type RouteStop} from '../../../features/operations/route-forms'
import {QuickDispatch} from '../../../features/operations/quick-dispatch'
import type {Branch,Party,PartyRole,Product,Presentation,Context,Lot,Driver,Vehicle} from '../../../features/operations/types'
import '../operations.css'
export const dynamic='force-dynamic'
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export default async function Quick({searchParams}:{searchParams:Promise<{org?:string;id?:string;route?:string}>}){
 const params=await searchParams,client=await supabase(),{data:{user}}=await client.auth.getUser()
 if(!user)redirect('/')
 const {data:members,error:membershipError}=await client.from('memberships').select('organization_id,role').eq('user_id',user.id).eq('active',true).in('role',['owner','admin','logistics'])
 if(membershipError)return <main className="workspace"><p role="alert">No se pudieron verificar permisos.</p></main>
 const member=members?.find(m=>m.organization_id===params.org)||(!params.org?members?.[0]:undefined)
 if(!member)redirect('/')
 const org=member.organization_id,canTrade=['owner','admin'].includes(member.role),id=params.id&&uuid.test(params.id)?params.id:''
 const routeId=!id&&params.route&&uuid.test(params.route)?params.route:''
 const link=(path:string,extra:Record<string,string>={})=>path+'?'+new URLSearchParams({org,...extra})
 const company=await client.from('organizations').select('name,timezone,currency_code').eq('id',org).single()
 if(company.error||!company.data)return <main className="workspace"><p role="alert">No se pudo consultar la empresa.</p></main>
 const parts=new Intl.DateTimeFormat('en-CA',{timeZone:company.data.timezone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()),today=['year','month','day'].map(k=>parts.find(p=>p.type===k)?.value).join('-')
 const empty=Promise.resolve({data:[],error:null})
 const [br,pa,pr,prod,pre,dr,ve,lo,ctx,prices,trip,stops,items]=await Promise.all([
 id?empty:client.from('branches').select('id,name,municipality').eq('organization_id',org).eq('active',true).order('name').limit(500),
 id?empty:client.from('parties').select('id,display_name').eq('organization_id',org).eq('active',true).order('display_name').limit(1000),
 id?empty:client.from('party_roles').select('party_id,role').eq('organization_id',org).in('role',['customer','driver']).limit(2000),
 id?empty:client.from('products').select('id,name,sku').eq('organization_id',org).eq('active',true).order('name').limit(1000),
 id?empty:client.from('presentations').select('id,product_id,name,unit,nominal_kg').eq('organization_id',org).eq('active',true).order('name').limit(1000),
 id?empty:client.from('driver_profiles').select('party_id,license_category,license_expires_on').eq('organization_id',org).eq('active',true).limit(1000),
 id?empty:client.from('vehicles').select('id,plate,vehicle_type,capacity_kg').eq('organization_id',org).eq('active',true).order('plate').limit(1000),
 id?empty:client.from('stock_lot_operability').select('id,branch_id,product_id,presentation_id,lot_code,on_hand_qty,reserved_qty,on_hand_kg,reserved_kg,received_at,operable,is_opening').eq('organization_id',org).eq('operable',true).gt('on_hand_qty',0).order('received_at',{ascending:false}).limit(1000),
 id?Promise.resolve({data:null,error:null}):client.rpc('operation_context',{org}),
 !id&&canTrade?client.from('daily_prices').select('id,product_id,presentation_id,market,price_date,price_type,amount,currency_code,source').eq('organization_id',org).eq('price_date',today).in('price_type',['sale','reference']).order('created_at',{ascending:false}).limit(500):empty,
 id?client.from('dispatches').select('id,reference,status,driver_id,vehicle_id,driver_name_snapshot,vehicle_plate_snapshot,scheduled_date,capacity_kg_snapshot').eq('organization_id',org).eq('id',id).maybeSingle():Promise.resolve({data:null,error:null}),
 id?client.from('dispatch_stops').select('id,sequence_no,destination,contact_name,contact_phone,unloading_rate,unloading_unit').eq('organization_id',org).eq('dispatch_id',id).order('sequence_no'):empty,
 id?client.from('dispatch_items').select('id,stop_id,quantity,weight_kg,product_id,presentation_id,lot_id').eq('organization_id',org).eq('dispatch_id',id).limit(500):empty
 ])
 const [destinationQuery,routeQuery,routeStopsQuery]=await Promise.all([id?empty:client.from('dispatch_destination_status').select('*').eq('organization_id',org).eq('usable',true).order('label').limit(1000),routeId?client.from('dispatch_route_status').select('*').eq('organization_id',org).eq('id',routeId).maybeSingle():Promise.resolve({data:null,error:null}),routeId?client.from('dispatch_route_stops').select('route_id,sequence_no,destination_id').eq('organization_id',org).eq('route_id',routeId).order('sequence_no'):empty])
 const route=routeQuery.data as Route|null,routeStops=(routeStopsQuery.data??[]) as RouteStop[]
 const routeDestIds=Array.from(new Set(routeStops.map(s=>s.destination_id)))
 const routeDestQuery=routeDestIds.length?await client.from('dispatch_destination_status').select('*').eq('organization_id',org).in('id',routeDestIds):await empty
 const destinationMap=new Map(((routeDestQuery.data??[]) as Destination[]).map(d=>[d.id,d]))
 const ordered=routeStops.map(s=>destinationMap.get(s.destination_id)).filter((d):d is Destination=>!!d)
 const initialRoute=route?.usable&&ordered.length===route.stop_count&&ordered.every(d=>d.usable)&&ordered.length>0?{id:route.id,name:route.name,branch_id:route.branch_id,stops:ordered}:undefined
 const error=[br,pa,pr,prod,pre,dr,ve,lo,ctx,prices,trip,stops,items,destinationQuery,routeQuery,routeStopsQuery,routeDestQuery].some(r=>r.error),parties=(pa.data??[]) as Party[],roles=(pr.data??[]) as PartyRole[]
 const customers=parties.filter(p=>roles.some(r=>r.party_id===p.id&&r.role==='customer')),drivers=((dr.data??[]) as Driver[]).filter(d=>parties.some(p=>p.id===d.party_id)&&roles.some(r=>r.party_id===d.party_id&&r.role==='driver')).map(d=>({...d,name:parties.find(p=>p.id===d.party_id)!.display_name}))
 const sales=(ctx.data as Context|null)?.pending_sales??[],j=trip.data
 return <div className="shell"><aside><span className="brand">AGRODESPACHO</span><small>DESPACHO INTEGRADO</small><nav><Link href={link('/operations/quick')}>Nuevo despacho rápido</Link><Link href={link('/operations',{tab:'dispatch'})}>Control de despachos</Link><Link href={link('/operations',{tab:'stock'})}>Existencias</Link><Link href={link('/operations/catalog')}>Catálogos</Link><Link href={link('/operations/routes')}>Rutas y destinos frecuentes</Link><Link href={link('/evidence')}>Expedientes privados</Link>{canTrade&&<Link href={link('/operations/prices')}>Precios diarios</Link>}</nav></aside><main className="workspace"><header><div><small>{company.data.name}</small><h1>{id?'Viaje registrado':'Despacho rápido'}</h1><p>Captura guiada · {today}</p></div><Link href={link('/operations/quick')}>Nuevo despacho</Link></header>
 {error?<section className="panel"><p role="alert">No se pudieron verificar los datos operativos. Registro deshabilitado.</p></section>:id?j?<><section className="panel"><h2>{j.reference??j.id}</h2><p>Estado registrado: {j.status} · {j.scheduled_date}</p><p>{j.driver_name_snapshot} · {j.vehicle_plate_snapshot} · Capacidad {j.capacity_kg_snapshot} kg</p><p>Mercancía: {(items.data??[]).reduce((n,i)=>n+Number(i.weight_kg),0).toLocaleString('es-CO')} kg · {(stops.data??[]).length} destinos.</p><p>Referencia del viaje: <code>{j.id}</code></p><Link href={link('/operations',{tab:'dispatch'})}>Consultar viaje, confirmar salida o registrar entrega</Link></section>
 <section className="panel"><h2>Destinos registrados</h2>{(stops.data??[]).map(s=><div className="op-record" key={s.id}><strong>{s.sequence_no}. {s.destination}</strong><p>{s.contact_name} · {s.contact_phone}</p><p>{(items.data??[]).filter(i=>i.stop_id===s.id).length} cargas · {(items.data??[]).filter(i=>i.stop_id===s.id).reduce((n,i)=>n+Number(i.weight_kg),0)} kg</p>{s.unloading_rate!==null&&<p>Tarifa pactada: {s.unloading_rate} {company.data.currency_code} por {s.unloading_unit}</p>}</div>)}</section>
 {j.status!=='cancelled'&&(stops.data??[]).length<=20&&<section className="panel"><h2>Reutilizar itinerario</h2><RouteFromTrip org={org} dispatchId={j.id}/></section>}<section className="panel"><h2>Documentación y próximos pasos</h2><p>Adjunta los documentos en el expediente privado correspondiente. La reserva no emite factura ni autoriza pagos.</p><nav className="op-buttons"><Link href={link('/evidence',{category:'dispatch_photo',target:j.id})}>Fotografías del viaje</Link><Link href={link('/evidence',{category:'driver_identity',target:j.driver_id})}>Identificación del conductor</Link><Link href={link('/evidence',{category:'driver_license',target:j.driver_id})}>Licencia de conducción</Link><Link href={link('/evidence',{category:'vehicle_registration',target:j.vehicle_id})}>Matrícula del vehículo</Link><Link href={link('/evidence',{category:'vehicle_insurance',target:j.vehicle_id})}>Seguro del vehículo</Link><Link href={link('/evidence',{category:'vehicle_inspection',target:j.vehicle_id})}>Revisión técnico-mecánica</Link>{canTrade&&<><Link href={link('/finance')}>Contratos de transporte y liquidaciones</Link><Link href={link('/finance/documents')}>Documentos comerciales y fiscales</Link></>}</nav></section></>:<section className="panel"><p>Viaje no disponible.</p></section>:routeId&&!initialRoute?<section className="panel"><p role="alert">Esta plantilla ya no está disponible o contiene destinos inactivos. No se cargó un borrador parcial.</p><Link href={link('/operations/routes')}>Revisar rutas</Link> · <Link href={link('/operations/quick')}>Nuevo despacho sin plantilla</Link></section>:<section className="panel"><p>Registra un viaje con pedidos existentes{canTrade?' o nuevos':''}, datos del transporte y tarifas pactadas. La reserva se confirma de forma íntegra o se revierte.</p><QuickDispatch key={org+':'+routeId} initialRoute={initialRoute} destinations={(destinationQuery.data??[]) as Destination[]} org={org} today={today} currency={company.data.currency_code} canTrade={canTrade} branches={(br.data??[]) as Branch[]} customers={customers} products={(prod.data??[]) as Product[]} presentations={(pre.data??[]) as Presentation[]} drivers={drivers} vehicles={(ve.data??[]) as Vehicle[]} sales={sales} lots={(lo.data??[]) as Lot[]} prices={prices.data??[]}/><p>Los catálogos de selección están acotados a los primeros 1000 registros activos; utiliza el flujo tradicional o el catálogo si falta un registro.</p></section>}
 </main></div>
}
