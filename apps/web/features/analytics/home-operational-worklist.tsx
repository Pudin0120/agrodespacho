import Link from 'next/link'
import {supabase} from '../../lib/supabase'
import {NexusAreaIcon} from '../navigation/nexus-area-icon'
import {LinkFeedback} from '../design/link-feedback'
type Indicator={key:string;label:string;detail:string;href:string;area:string;attention?:boolean;count:number|null}
type CountResult={count:number|null;error:unknown}
const supported=new Set(['owner','admin','commercial','logistics','accountant'])
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export async function HomeOperationalWorklist({org,role}:{org:string;role:string}){
 if(!uuid.test(org)||!supported.has(role))return null
 const client=await supabase(),{data:{user},error}=await client.auth.getUser()
 if(error||!user)return null
 const membership=await client.from('memberships').select('role').eq('organization_id',org).eq('user_id',user.id).eq('active',true).maybeSingle()
 if(membership.error||!membership.data||membership.data.role!==role)return null
 const manager=role==='owner'||role==='admin',trade=manager||role==='commercial'||role==='accountant',logistics=manager||role==='logistics',review=manager||role==='accountant'
 const query=(path:string,params:Record<string,string>={})=>path+'?'+new URLSearchParams({org,...params})
 const items:Promise<Indicator>[]=[]
 const add=(meta:Omit<Indicator,'count'>,request:PromiseLike<CountResult>)=>items.push(Promise.resolve(request).then(r=>({...meta,count:!r.error&&typeof r.count==='number'&&Number.isSafeInteger(r.count)&&r.count>=0?r.count:null}),()=>({...meta,count:null})))
 if(trade){
  add({key:'purchase',label:'Compras abiertas',detail:'Órdenes de compra abiertas, no recepciones pendientes.',href:query('/operations',{tab:'purchase',status:'open'}),area:'business'},client.from('purchase_orders').select('id',{count:'exact',head:true}).eq('organization_id',org).eq('status','open'))
  add({key:'sale',label:'Ventas abiertas',detail:'Pedidos de venta abiertos, no ingresos confirmados.',href:query('/operations',{tab:'sale',status:'open'}),area:'business'},client.from('sale_orders').select('id',{count:'exact',head:true}).eq('organization_id',org).eq('status','open'))
 }
 if(logistics){
  add({key:'overdue',label:'Salidas vencidas',detail:'Despachos señalados por la agenda logística.',href:query('/operations/agenda',{tab:'overdue'}),area:'transport',attention:true},client.from('logistics_dispatch_agenda').select('id',{count:'exact',head:true}).eq('organization_id',org).eq('overdue',true))
  add({key:'transit',label:'Viajes en tránsito',detail:'Viajes con estado en tránsito registrado.',href:query('/operations',{tab:'dispatch',status:'in_transit'}),area:'transport'},client.from('logistics_dispatch_agenda').select('id',{count:'exact',head:true}).eq('organization_id',org).eq('status','in_transit'))
 }
 add({key:'hold',label:'Lotes en cuarentena',detail:'Lotes con peso físico positivo y estado de cuarentena.',href:query('/operations/quality',{filter:'hold'}),area:'inventory',attention:true},client.from('lot_quality_status').select('lot_id',{count:'exact',head:true}).eq('organization_id',org).gt('on_hand_kg',0).eq('quality_state','hold'))
 if(review){
  add({key:'mine',label:'Mis tareas activas',detail:'Tareas asignadas a tu cuenta que no se han resuelto.',href:query('/integration/workflow',{tab:'tasks',filter:'mine'}),area:'integration'},client.from('workflow_task_status').select('id',{count:'exact',head:true}).eq('organization_id',org).eq('assigned_to',user.id).neq('status','resolved'))
  add({key:'unread',label:'Mis notificaciones',detail:'Avisos internos aún no leídos por tu cuenta.',href:query('/integration/workflow',{tab:'notifications',filter:'unread'}),area:'integration',attention:true},client.from('workflow_notifications').select('id',{count:'exact',head:true}).eq('organization_id',org).eq('recipient_id',user.id).is('read_at',null))
 }
 const rows=(await Promise.all(items)).sort((a,b)=>Number(!!b.attention&&b.count!==null&&b.count>0)-Number(!!a.attention&&a.count!==null&&a.count>0)||Number(a.count===null)-Number(b.count===null)),nf=new Intl.NumberFormat('es-CO')
 return <section className="nx-worklist" aria-labelledby="nx-worklist-title">
  <div className="nx-overview-heading"><div><span className="nx-bi-eyebrow">NEXUS / PUESTO DE TRABAJO</span><h2 id="nx-worklist-title">Operaciones que requieren seguimiento</h2><p className="muted">Estados actuales según tus permisos. Cada indicador conserva su propio alcance.</p></div><Link href={query('/modules')}>Explorar áreas →<LinkFeedback/></Link></div>
  <div className="nx-worklist-grid">{rows.map(r=><Link key={r.key} href={r.href} prefetch={false} className="nx-worklist-item" data-state={r.count===null?'unknown':r.attention&&r.count>0?'attention':'normal'}><span className="nx-op-record-icon"><NexusAreaIcon area={r.area}/></span><span className="nx-worklist-text"><strong>{r.label}</strong><small>{r.detail}</small><span>{r.count===null?'Consulta no disponible':r.count===0?'Sin registros en este estado':'Consultar registros'}</span></span><span className="nx-worklist-value">{r.count===null?'—':nf.format(r.count)}<span aria-hidden="true">→</span></span><LinkFeedback/></Link>)}</div>
  <p className="muted">Los recuentos no se suman: una misma operación puede aparecer en varios indicadores. El cero corresponde a una consulta confirmada; — indica que no fue posible confirmarla.</p>
 </section>
}
