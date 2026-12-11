import Link from 'next/link'
import {supabase} from '../../lib/supabase'
import {RouteFromTrip} from './route-forms'
export async function RouteSourceDossier({org,dispatchId,returnUrl}:{org:string;dispatchId:string;returnUrl:string}){
 const client=await supabase()
 const [trip,stops,templates]=await Promise.all([
 client.from('dispatches').select('id,reference,branch_id,status,scheduled_date').eq('organization_id',org).eq('id',dispatchId).maybeSingle(),
 client.from('dispatch_stops').select('id,sequence_no,customer_id,destination',{count:'exact'}).eq('organization_id',org).eq('dispatch_id',dispatchId).order('sequence_no').limit(20),
 client.from('dispatch_route_status').select('id,name,active,usable',{count:'exact'}).eq('organization_id',org).eq('source_dispatch_id',dispatchId).order('id').limit(25)
 ])
 const rows=stops.data??[],ids=[...new Set(rows.map(s=>s.customer_id))]
 const [customers,roles,branch]=await Promise.all([
 ids.length?client.from('parties').select('id,display_name,active').eq('organization_id',org).in('id',ids):Promise.resolve({data:[],error:null}),
 ids.length?client.from('party_roles').select('party_id').eq('organization_id',org).eq('role','customer').in('party_id',ids):Promise.resolve({data:[],error:null}),
 trip.data?client.from('branches').select('id,name,active').eq('organization_id',org).eq('id',trip.data.branch_id).maybeSingle():Promise.resolve({data:null,error:null})
 ])
 const names=new Map((customers.data??[]).map(c=>[c.id,c])),authorized=new Set((roles.data??[]).map(r=>r.party_id))
 const complete=!!trip.data&&![trip,stops,templates,customers,roles,branch].some(r=>r.error)&&stops.count===rows.length&&rows.length>=1&&rows.length<=20&&rows.every((s,i)=>s.sequence_no===i+1&&names.has(s.customer_id))
 const valid=complete&&!!branch.data?.active&&['reserved','in_transit','delivered','delivered_with_exceptions'].includes(trip.data!.status)&&rows.every(s=>names.get(s.customer_id)?.active&&authorized.has(s.customer_id))
 return <section id="route-source" className="panel"><h2>Reutilizar itinerario del viaje</h2><Link href={returnUrl}>Cerrar expediente</Link>{!trip.data?<p>Viaje no disponible.</p>:<><p>{trip.data.reference??trip.data.id} · {trip.data.scheduled_date} · {branch.data?.name??'Sucursal no comprobada'}</p><Link href={'/operations?'+new URLSearchParams({org,tab:'dispatch',id:dispatchId})+'#trip-detail'}>Consultar despacho original</Link><h3>Paradas registradas ({stops.count??'—'})</h3>{complete?<ol className="nx-log-itinerary">{rows.map(s=><li key={s.id}><span>{s.sequence_no}</span><div><strong>{names.get(s.customer_id)?.display_name}</strong><p>{s.destination}</p>{(!names.get(s.customer_id)?.active||!authorized.has(s.customer_id))&&<p role="status">Cliente no habilitado actualmente.</p>}</div></li>)}</ol>:<p role="alert">El itinerario no está completo o excede las 20 paradas permitidas.</p>}<h3>Plantillas creadas desde este viaje</h3>{(templates.data??[]).map(t=><p key={t.id}><Link href={'/operations/routes?'+new URLSearchParams({org,tab:'routes',id:t.id,state:t.active?'active':'archived'})}>{t.name}</Link> · {t.usable?'Utilizable':'No utilizable'}</p>)}{templates.count===0&&<p>Sin plantillas vinculadas.</p>}{templates.count!==null&&templates.count>(templates.data?.length??0)&&<p>Se muestran hasta 25 plantillas vinculadas.</p>}{valid?<RouteFromTrip org={org} dispatchId={dispatchId}/>:<p role="alert">No se habilita la reutilización hasta comprobar sucursal, clientes, estado y paradas.</p>}</>}</section>
}
