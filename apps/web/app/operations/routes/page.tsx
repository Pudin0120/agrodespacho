import Link from 'next/link'
import {redirect} from 'next/navigation'
import {supabase} from '../../../lib/supabase'
import {DestinationForm,RouteForm,RouteFromTrip,ArchiveRouteRecord,type Destination,type Route,type RouteStop} from '../../../features/operations/route-forms'
import type {Branch,Party} from '../../../features/operations/types'
import {OperationsHero,OperationalEmpty,RecordSummary} from '../../../features/operations/nexus-operations'
import {LogisticsStatus} from '../../../features/operations/nexus-logistics'
import {RecordExplorer} from '../../../features/operations/record-explorer'
import {OperationalPagination} from '../../../features/operations/operational-pagination'
import '../operations.css'
export const dynamic='force-dynamic'
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export default async function Routes({searchParams}:{searchParams:Promise<{org?:string;tab?:string;id?:string;state?:string;page?:string;q?:string}>}){
 const params=await searchParams,client=await supabase(),{data:{user}}=await client.auth.getUser()
 if(!user)redirect('/')
 const {data:members,error:memberError}=await client.from('memberships').select('organization_id,role').eq('user_id',user.id).eq('active',true).in('role',['owner','admin','logistics'])
 if(memberError)return <main className="workspace"><p role="alert">No se pudieron verificar los permisos.</p></main>
 const member=members?.find(m=>m.organization_id===params.org)||(!params.org?members?.[0]:undefined)
 if(!member)redirect('/')
 const org=member.organization_id,tab=params.tab==='destinations'||params.tab==='history'?params.tab:'routes',state=params.state==='archived'?'archived':'active',id=params.id&&uuid.test(params.id)?params.id:''
 const n=Number(params.page),page=Number.isSafeInteger(n)&&n>0?Math.min(n,10000):1,size=25
 const q=(typeof params.q==='string'?params.q:'').replace(/[%_\\*]/g,'').trim().slice(0,100)
 const href=(t=tab,s=state,p=1,detail='')=>'/operations/routes?'+new URLSearchParams({org,tab:t,state:s,page:String(p),...(t===tab&&q?{q}:{}),...(detail?{id:detail}:{})})
 let destinationQuery=client.from('dispatch_destination_status').select('*',{count:'exact'}).eq('organization_id',org).eq('active',state==='active'),routeQuery=client.from('dispatch_route_status').select('*',{count:'exact'}).eq('organization_id',org).eq('active',state==='active'),historyQuery=client.from('dispatches').select('id,reference,scheduled_date,vehicle_plate_snapshot,status',{count:'exact'}).eq('organization_id',org).in('status',['reserved','in_transit','delivered','delivered_with_exceptions'])
 if(q){destinationQuery=destinationQuery.ilike('label','%'+q+'%');routeQuery=routeQuery.ilike('name','%'+q+'%');historyQuery=historyQuery.ilike('reference','%'+q+'%')}
 const empty=Promise.resolve({data:[],error:null,count:0})
 const [branches,parties,roles,destinations,routes,options,history,selectedRoute,selectedDestination]=await Promise.all([
 client.from('branches').select('id,name,municipality').eq('organization_id',org).eq('active',true).order('name').limit(500),
 client.from('parties').select('id,display_name').eq('organization_id',org).eq('active',true).order('display_name').limit(1000),
 client.from('party_roles').select('party_id').eq('organization_id',org).eq('role','customer').limit(2000),
 tab==='destinations'?destinationQuery.order('label').order('id').range((page-1)*size,page*size-1):empty,
 tab==='routes'?routeQuery.order('name').order('id').range((page-1)*size,page*size-1):empty,
 client.from('dispatch_destination_usage').select('*').eq('organization_id',org).order('completed_visits_90d',{ascending:false}).order('label').order('id').limit(1000),
 tab==='history'?historyQuery.order('scheduled_date',{ascending:false}).order('id').range((page-1)*size,page*size-1):empty,
 tab==='routes'&&id?client.from('dispatch_route_status').select('*').eq('organization_id',org).eq('id',id).maybeSingle():Promise.resolve({data:null,error:null}),
 tab==='destinations'&&id?client.from('dispatch_destination_status').select('*').eq('organization_id',org).eq('id',id).maybeSingle():Promise.resolve({data:null,error:null})
 ])
 const route=selectedRoute.data as Route|null,dest=selectedDestination.data as Destination|null
 const detail=route?await client.from('dispatch_route_stops').select('route_id,sequence_no,destination_id').eq('organization_id',org).eq('route_id',route.id).order('sequence_no'):await empty
 const routeStops=(detail.data??[]) as RouteStop[],destIds=routeStops.map(s=>s.destination_id)
 const selectedStops=destIds.length?await client.from('dispatch_destination_status').select('*').eq('organization_id',org).in('id',destIds):await empty
 const stopMap=new Map(((selectedStops.data??[]) as Destination[]).map(d=>[d.id,d]))
 const customers=(parties.data??[]).filter(p=>(roles.data??[]).some(r=>r.party_id===p.id)) as Party[]
 const errors=[branches,parties,roles,destinations,routes,options,history,selectedRoute,selectedDestination,detail,selectedStops].some(r=>r.error)
 const count=tab==='routes'?routes.count:tab==='destinations'?destinations.count:history.count
 return <div className="shell"><aside><span className="brand">AGRODESPACHO</span><small>ITINERARIOS REUTILIZABLES</small><nav><Link href={'/operations/quick?'+new URLSearchParams({org})}>Despacho rápido</Link><Link href={href('routes','active')}>Rutas frecuentes</Link><Link href={href('destinations','active')}>Destinos y contactos</Link><Link href={href('history','active')}>Reutilizar viajes</Link><Link href={'/operations?'+new URLSearchParams({org,tab:'dispatch'})}>Control de despachos</Link></nav></aside><main className="workspace"><header><div><h1>{tab==='routes'?'Rutas frecuentes':tab==='destinations'?'Destinos y contactos':'Reutilización de viajes'}</h1><p>Planificación de itinerarios sin duplicar operaciones comerciales.</p></div><Link href={href(tab,state,page,id)}>Actualizar</Link></header>
 {errors?<section className="panel"><p role="alert">No se pudieron verificar los catálogos. Registro deshabilitado.</p></section>:<>
 <OperationsHero eyebrow="AGRO / NEXUS · ROUTE STUDIO" title="Itinerarios que vuelven a conectar." description="Organiza destinos frecuentes y reutiliza plantillas sin duplicar operaciones comerciales." current={tab} steps={[{id:'routes',label:'Rutas frecuentes',href:href('routes','active')},{id:'destinations',label:'Destinos',href:href('destinations','active')},{id:'history',label:'Viajes anteriores',href:href('history','active')}]} stats={[{label:'Registros de la consulta',value:count??'—'},{label:'Destinos utilizables cargados',value:((options.data??[]) as Destination[]).filter(d=>d.usable).length,detail:'Hasta 1000 registros'}]} action={{href:'/operations/quick?'+new URLSearchParams({org}),label:'Nuevo despacho'}}/>
 {tab==='destinations'&&<section className="panel"><h2>Registrar destino</h2><DestinationForm org={org} customers={customers}/></section>}
 {tab==='routes'&&<section className="panel"><h2>Nueva plantilla</h2><RouteForm org={org} branches={(branches.data??[]) as Branch[]} destinations={(options.data??[]) as Destination[]}/>{!options.data?.length&&<Link href={href('destinations','active')}>Registrar un destino primero</Link>}</section>}
 <section className="panel"><h2>{tab==='history'?'Viajes reutilizables':state==='active'?'Registros activos':'Registros archivados'} ({count??'—'})</h2><form method="get" action="/operations/routes" className="op-grid"><input type="hidden" name="org" value={org}/><input type="hidden" name="tab" value={tab}/><input type="hidden" name="state" value={state}/><label>{tab==='history'?'Referencia de viaje':'Nombre del registro'}<input type="search" name="q" defaultValue={q} maxLength={100}/></label><button>Consultar</button>{q&&<Link href={'/operations/routes?'+new URLSearchParams({org,tab,state})}>Limpiar búsqueda</Link>}</form>{tab!=='history'&&<nav className="op-buttons"><Link href={href(tab,'active')} aria-current={state==='active'?'page':undefined}>Activos</Link><Link href={href(tab,'archived')} aria-current={state==='archived'?'page':undefined}>Archivados</Link></nav>}
 {tab==='routes'&&<div className="nx-log-route-list">{((routes.data??[]) as Route[]).map(r=><article className="nx-log-route-card" key={r.id}><div className="nx-log-section-head"><h3>{r.name}</h3><LogisticsStatus status={r.usable?'available':'blocked'} label={r.usable?'Disponible':'No utilizable'}/></div><div className="nx-log-route-graphic" aria-hidden="true">{Array.from({length:Math.min(8,Math.max(0,Number(r.stop_count)||0))},(_,i)=><span key={i}/>)}</div><p>{r.branch_name??'Sucursal no disponible'} · {r.stop_count} paradas</p><div className="op-buttons"><Link href={href(tab,state,page,r.id)}>Consultar y editar</Link>{r.usable&&<Link href={'/operations/quick?'+new URLSearchParams({org,route:r.id})}>Usar en nuevo despacho →</Link>}</div></article>)}</div>}
 {tab==='destinations'&&<div className="nx-log-route-list">{((destinations.data??[]) as Destination[]).map(d=><article className="nx-log-route-card" key={d.id}><div className="nx-log-section-head"><h3>{d.label}</h3><LogisticsStatus status={d.usable?'available':'blocked'} label={d.usable?'Disponible':'No utilizable'}/></div><strong>{d.customer_name}</strong><p>{d.destination} · {d.contact_name}</p><Link href={href(tab,state,page,d.id)}>Consultar y editar →</Link></article>)}</div>}
 {tab==='history'&&(history.data??[]).map(t=><details className="op-record nx-op-record" key={t.id}><RecordSummary title={t.reference??t.id.slice(0,8)} subtitle={t.vehicle_plate_snapshot+' · '+t.scheduled_date} status={t.status} statusLabel={t.status==='reserved'?'Reservado':t.status==='in_transit'?'En tránsito':t.status==='delivered'?'Entregado':'Entregado con novedades'} area="transport"/><div className="nx-op-record-body"><p><Link href={'/operations?'+new URLSearchParams({org,tab:'dispatch',id:t.id})+'#trip-detail'}>Consultar viaje de origen</Link></p><RouteFromTrip org={org} dispatchId={t.id}/></div></details>)}
 {count===0&&<OperationalEmpty title="Sin registros" detail="No hay resultados para la consulta seleccionada."/>}<OperationalPagination page={page} size={size} count={tab==='routes'?routes.count:tab==='destinations'?destinations.count:history.count} loaded={(tab==='routes'?routes.data:tab==='destinations'?destinations.data:history.data)?.length??0} href={p=>href(tab,state,p)}/></section>
 {dest&&<section className="panel" key={dest.id+':'+dest.revision}><h2>{dest.label}</h2><Link href={href(tab,state,page)}>Cerrar expediente</Link><p>{dest.destination} · {dest.contact_name} · {dest.contact_phone}</p>{dest.active&&<><DestinationForm org={org} destination={dest} customers={customers}/><details><summary>Archivar destino</summary><ArchiveRouteRecord org={org} id={dest.id} revision={dest.revision} kind="destination"/></details></>}</section>}
 {route&&<section className="panel" key={route.id+':'+route.revision}><h2>{route.name}</h2><Link href={href(tab,state,page)}>Cerrar expediente</Link><p>{route.description??'Sin descripción'} · versión {route.revision}</p>{route.source_dispatch_id&&<p>Viaje de origen: <Link href={'/operations/quick?'+new URLSearchParams({org,id:route.source_dispatch_id})}>Consultar</Link></p>}
 <h3>Orden actual de paradas</h3><ol className="nx-log-itinerary">{routeStops.map(s=>{const d=stopMap.get(s.destination_id);return <li key={s.sequence_no}><span aria-hidden="true">{String(s.sequence_no).padStart(2,'0')}</span><div><h3>{d?.label??'Destino no disponible'}</h3><p>{d?.destination} · {d?.customer_name}</p><LogisticsStatus status={d?.usable?'available':'blocked'} label={d?.usable?'Disponible':'No utilizable'}/></div></li>})}</ol>
 {route.active&&<><RouteForm org={org} route={route} initial={destIds} branches={(branches.data??[]) as Branch[]} destinations={(options.data??[]) as Destination[]}/><details><summary>Archivar plantilla</summary><ArchiveRouteRecord org={org} id={route.id} revision={route.revision} kind="route"/></details></>}{route.usable&&<Link href={'/operations/quick?'+new URLSearchParams({org,route:route.id})}>Preparar despacho con esta ruta</Link>}</section>}
 </>}
 </main></div>
}
