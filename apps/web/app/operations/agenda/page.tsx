import {OperationalPagination} from '../../../features/operations/operational-pagination'
import Link from 'next/link'
import {redirect} from 'next/navigation'
import {supabase} from '../../../lib/supabase'
import {getAvailability} from '../../../features/operations/availability'
import {ResourceBlock,ReleaseBlock,Reschedule} from '../../../features/operations/schedule-forms'
import {RecordExplorer} from '../../../features/operations/record-explorer'
import {OperationsHero} from '../../../features/operations/nexus-operations'
import {PlanningStrip,ResourceCard,CapacityGauge,LogisticsStatus} from '../../../features/operations/nexus-logistics'
import '../operations.css'
export const dynamic='force-dynamic'
const availabilityLabels:Record<string,string>={available:'Disponible',conditional:'Condicionado a finalizar viaje actual',blocked:'Bloqueado',reserved:'Reservado',in_transit:'En tránsito',inactive:'Sin habilitación'}
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const dateISO=(d:Date)=>d.toISOString().slice(0,10)
const plus=(date:string,n:number)=>dateISO(new Date(Date.parse(date+'T00:00:00Z')+n*86400000))
export default async function Agenda({searchParams}:{searchParams:Promise<{org?:string;day?:string;id?:string;tab?:string;page?:string}>}){
 const params=await searchParams,client=await supabase(),{data:{user}}=await client.auth.getUser()
 if(!user)redirect('/')
 const {data:members,error:memberError}=await client.from('memberships').select('organization_id,role').eq('user_id',user.id).eq('active',true).in('role',['owner','admin','logistics'])
 if(memberError)return <main className="workspace"><p role="alert">No se pudieron verificar los permisos.</p></main>
 const member=members?.find(m=>m.organization_id===params.org)||(!params.org?members?.[0]:undefined)
 if(!member)redirect('/')
 const org=member.organization_id,company=await client.from('organizations').select('name,timezone').eq('id',org).single()
 if(company.error||!company.data)return <main className="workspace"><p role="alert">No se pudo consultar la empresa.</p></main>
 const parts=new Intl.DateTimeFormat('en-CA',{timeZone:company.data.timezone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()),today=['year','month','day'].map(k=>parts.find(p=>p.type===k)?.value).join('-'),last=plus(today,90)
 const raw=params.day??'',day=/^\d{4}-\d{2}-\d{2}$/.test(raw)&&Number.isFinite(Date.parse(raw+'T00:00:00Z'))&&dateISO(new Date(raw+'T00:00:00Z'))===raw&&raw>=today&&raw<=last?raw:today
 const tab=params.tab==='blocks'||params.tab==='overdue'||params.tab==='transit'?params.tab:'day',id=params.id&&uuid.test(params.id)?params.id:''
 const n=Number(params.page),page=Number.isSafeInteger(n)&&n>0?Math.min(n,10000):1,size=25
 const href=(t=tab,d=day,p=1,detail='')=>'/operations/agenda?'+new URLSearchParams({org,tab:t,day:d,page:String(p),...(detail?{id:detail}:{})})
 const fields='id,driver_name_snapshot,vehicle_plate_snapshot,scheduled_date,schedule_revision,reference,status,weight_kg,capacity_kg_snapshot,item_count,overdue'
 let tripQuery=client.from('logistics_dispatch_agenda').select(fields,{count:'exact'}).eq('organization_id',org)
 if(tab==='day')tripQuery=tripQuery.eq('scheduled_date',day)
 if(tab==='overdue')tripQuery=tripQuery.eq('overdue',true)
 if(tab==='transit')tripQuery=tripQuery.eq('status','in_transit')
 const empty=Promise.resolve({data:[],error:null,count:0})
 const [availability,trips,blocks,selected]=await Promise.all([
 getAvailability(org,day),
 tab==='blocks'?empty:tripQuery.order('scheduled_date').order('id').range((page-1)*size,page*size-1),
 tab==='blocks'?client.from('logistics_resource_blocks').select('id,driver_id,vehicle_id,start_date,end_date,reason,active,revision,release_reason',{count:'exact'}).eq('organization_id',org).order('active',{ascending:false}).order('start_date',{ascending:false}).order('id').range((page-1)*size,page*size-1):empty,
 id?client.from('logistics_dispatch_agenda').select(fields).eq('organization_id',org).eq('id',id).maybeSingle():Promise.resolve({data:null,error:null})
 ])
 const j=selected.data,history=j?await client.from('dispatch_schedule_events').select('id,previous_date,new_date,revision,reason,occurred_at').eq('organization_id',org).eq('dispatch_id',j.id).order('revision',{ascending:false}).limit(100):await empty
 const resources=availability.ok?availability.resources:[],names=new Map(resources.map(r=>[r.resource_id,r.label])),error=!availability.ok||[trips,blocks,selected,history].some(r=>r.error),count=(tab==='blocks'?blocks.count:trips.count)
 return <div className="shell"><aside><span className="brand">AGRODESPACHO</span><small>PLANIFICACIÓN LOGÍSTICA</small><nav><Link href={href('day')}>Agenda diaria</Link><Link href={href('overdue')}>Salidas pendientes vencidas</Link><Link href={href('transit')}>Viajes en tránsito</Link><Link href={href('blocks')}>Bloqueos de recursos</Link><Link href={'/operations/quick?'+new URLSearchParams({org,day})}>Nuevo despacho</Link><Link href={'/operations/routes?'+new URLSearchParams({org})}>Rutas frecuentes</Link><Link href={'/operations/fleet?'+new URLSearchParams({org})}>Flota y mantenimiento</Link></nav></aside><main className="workspace"><header><div><small>{company.data.name}</small><h1>Agenda de transporte</h1><p>Disponibilidad diaria y control de asignaciones.</p></div><Link href={href(tab,day,page,id)}>Actualizar</Link></header>
 <section className="panel"><PlanningStrip day={day} today={today} last={last} href={d=>href('day',d)}/><form action="/operations/agenda" method="get" className="operation-form"><input type="hidden" name="org" value={org}/><input type="hidden" name="tab" value="day"/><label>Fecha de planificación<input type="date" name="day" min={today} max={last} defaultValue={day} required/></label><button>Consultar fecha</button></form><div className="op-buttons">{day>today&&<Link href={href('day',plus(day,-1))}>Día anterior</Link>}{day<last&&<Link href={href('day',plus(day,1))}>Día siguiente</Link>}<Link href={'/operations/quick?'+new URLSearchParams({org,day})}>Planificar despacho para {day}</Link></div><p>La unidad de programación es el día completo; un recurso en tránsito no puede iniciar otro viaje. Los viajes futuros de recursos en tránsito son condicionales, no garantizados.</p></section>
 {error?<section className="panel"><p role="alert">No se pudo comprobar la disponibilidad o la programación. Operaciones deshabilitadas.</p></section>:<>
 <OperationsHero eyebrow="AGRO / NEXUS · LOGISTICS CONTROL" title="La operación, sincronizada." description={'Planificación de transporte para '+day+'. Disponibilidad según registros del sistema.'} current={tab} steps={[{id:'day',label:'Agenda diaria',href:href('day')},{id:'overdue',label:'Salidas vencidas',href:href('overdue')},{id:'transit',label:'En tránsito',href:href('transit')},{id:'blocks',label:'Bloqueos',href:href('blocks')}]} stats={[{label:'Registros de la consulta',value:count??'—'},{label:'Recursos disponibles',value:resources.filter(r=>r.availability==='available').length,detail:'Fecha seleccionada'}]} action={{href:'/operations/quick?'+new URLSearchParams({org,day}),label:'Planificar despacho'}}/>
 {tab==='day'&&<section className="panel"><h2>Disponibilidad · {day}</h2><div className="nx-log-resources">{(['driver','vehicle'] as const).map(k=>{const group=resources.filter(r=>r.resource_kind===k);return <div className="nx-log-resource-group" key={k}><h3>{k==='driver'?'Conductores':'Vehículos'}</h3><p className="muted">{group.filter(r=>r.availability==='available').length} disponibles de {group.length} recursos consultados</p>{group.length?<RecordExplorer key={org+':'+day+':'+k} label={k==='driver'?'conductores':'vehículos'} records={group.map(r=>({id:r.resource_id,search:[r.label,r.capacity_kg].join(' '),status:r.availability,statusLabel:({available:'Disponible',conditional:'Condicionado',blocked:'Bloqueado',reserved:'Reservado',in_transit:'En tránsito',inactive:'No habilitado'} as const)[r.availability],content:<ResourceCard kind={k} label={r.label} status={r.availability} capacity={r.capacity_kg}/>}))}/>:<p>No hay recursos en esta consulta.</p>}</div>})}</div></section>}
 {tab==='blocks'&&<section className="panel"><h2>Indisponibilidad y mantenimiento</h2><ResourceBlock org={org} today={today} resources={resources}/></section>}
 <section className="panel"><h2>{tab==='blocks'?'Bloqueos registrados':tab==='transit'?'Viajes en tránsito':tab==='overdue'?'Viajes pendientes vencidos':'Viajes programados'} ({count??'—'})</h2>
 {tab==='blocks'?(blocks.data??[]).map(b=><details className="op-record" key={b.id+':'+b.revision}><summary>{names.get(b.driver_id??b.vehicle_id)??b.driver_id??b.vehicle_id} · {b.start_date} a {b.end_date} · {b.active?(b.end_date<today?'Vencido':'Activo'):'Liberado'}</summary><p>{b.reason}</p>{b.release_reason&&<p>{b.release_reason}</p>}{b.active&&<ReleaseBlock org={org} id={b.id} revision={b.revision}/>}</details>):(trips.data??[]).map(t=><article className="nx-log-trip-card" key={t.id}><div className="nx-log-section-head"><h3>{t.reference??t.id.slice(0,8)}</h3><LogisticsStatus status={t.status}/></div><p>{t.scheduled_date} · {t.driver_name_snapshot} · {t.vehicle_plate_snapshot}{t.overdue?' · Salida vencida':''}</p><CapacityGauge weight={t.weight_kg} capacity={t.capacity_kg_snapshot}/><Link href={href(tab,day,page,t.id)}>Consultar programación →</Link></article>)}
 {count===0&&<p>No hay registros en esta consulta.</p>}<OperationalPagination page={page} size={size} count={tab==='blocks'?blocks.count:trips.count} loaded={(tab==='blocks'?blocks.data:trips.data)?.length??0} href={p=>href(tab,day,p)}/></section>
 {j&&<section className="panel" key={j.id+':'+j.schedule_revision}><h2>{j.reference??j.id}</h2><p>{j.scheduled_date} · {j.status} · {j.driver_name_snapshot} · {j.vehicle_plate_snapshot}</p><nav className="op-buttons"><Link href={href(tab,day,page)}>Cerrar expediente</Link><Link href={'/operations?'+new URLSearchParams({org,tab:'dispatch',id:j.id})+'#trip-detail'}>Consultar despacho y entregas</Link><Link href={'/operations/quick?'+new URLSearchParams({org,id:j.id})}>Resumen del despacho</Link><Link href={'/operations/weighing?'+new URLSearchParams({org,kind:'dispatch',source:j.id})}>Pesaje de carga</Link><Link href={'/operations/rndc?'+new URLSearchParams({org,state:j.status})}>Control documental</Link></nav>{j.status==='reserved'&&<Reschedule org={org} id={j.id} revision={j.schedule_revision} today={today} date={j.scheduled_date}/>}<h3>Historial de reprogramación</h3>{(history.data??[]).map(h=><div key={h.id} className="op-record"><p>{h.previous_date} → {h.new_date} · versión {h.revision}</p><p>{h.reason}</p><small>{h.occurred_at}</small></div>)}</section>}
 </>}
 </main></div>
}
