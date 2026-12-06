import Link from 'next/link'
import {redirect} from 'next/navigation'
import {supabase} from '../../../lib/supabase'
import {OpenContingency,ReviewContingency,RestoreContingency,RegularizePacket} from '../../../features/operations/rndc-contingency-forms'
import '../operations.css'
export const dynamic='force-dynamic'
const labels:Record<string,string>={draft:'Pendiente de revisión',active:'Activa',restored:'Restablecida',rejected:'Rechazada',approved:'Aprobado internamente',outage_active:'Falla activa',awaiting_report:'Pendiente de reporte',review_pending:'Reporte por revisar',overdue:'Plazo vencido',reported_on_time:'Reportado a tiempo',reported_late:'Reportado fuera del plazo',not_active:'No activa'}
const date=(s:string|null)=>s?new Intl.DateTimeFormat('es-CO',{timeZone:'America/Bogota',dateStyle:'short',timeStyle:'short'}).format(new Date(s)):'—'
export default async function Contingencies({searchParams}:{searchParams:Promise<{org?:string;page?:string}>}){
 const p=await searchParams,client=await supabase(),{data:{user}}=await client.auth.getUser()
 if(!user)redirect('/')
 const members=await client.from('memberships').select('organization_id,role').eq('user_id',user.id).eq('active',true).in('role',['owner','admin','logistics','accountant'])
 if(members.error)return <main className="workspace"><p role="alert">No se pudieron verificar permisos.</p></main>
 const member=members.data?.find(m=>m.organization_id===p.org)||(!p.org?members.data?.[0]:undefined)
 if(!member)redirect('/')
 const org=member.organization_id,admin=['owner','admin'].includes(member.role),write=member.role!=='accountant',n=Number(p.page),page=Number.isSafeInteger(n)&&n>0?Math.min(n,10000):1,size=25
 const href=(pg=1)=>'/operations/rndc-contingencies?'+new URLSearchParams({org,page:String(pg)})
 const [active,history,rows]=await Promise.all([
 client.from('rndc_contingencies').select('*').eq('organization_id',org).in('status',['draft','active']).maybeSingle(),
 client.from('rndc_contingencies').select('*').eq('organization_id',org).order('started_at',{ascending:false}).limit(50),
 client.from('rndc_contingency_worklist').select('*',{count:'exact'}).eq('organization_id',org).order('deadline_at',{ascending:true,nullsFirst:false}).order('packet_id').range((page-1)*size,page*size-1)
 ])
 const ids=(rows.data??[]).map(r=>r.packet_id),empty={data:[],error:null}
 const [packets,reports]=await Promise.all([ids.length?client.from('transport_compliance_packets').select('id,payload').eq('organization_id',org).in('id',ids):empty,ids.length?client.from('rndc_regularizations').select('*').eq('organization_id',org).in('packet_id',ids).order('created_at',{ascending:false}).limit(500):empty])
 const failed=[active,history,rows,packets,reports].some(q=>q.error),count=rows.count??0
 return <div className="shell"><aside><span className="brand">AGRODESPACHO</span><small>CONTINUIDAD RNDC</small><nav><Link href={'/operations/rndc?org='+org}>Expedientes de transporte</Link><Link href={'/operations/agenda?org='+org}>Agenda logística</Link><Link href={'/evidence?org='+org}>Soportes privados</Link></nav></aside><main className="workspace"><header><div><h1>Contingencias y regularización RNDC</h1><p>Registro interno de fallas oficiales y seguimiento de reportes externos.</p></div><Link href={href(page)}>Actualizar</Link></header>
 <section className="panel"><p>La contingencia no aplica por fallas propias de la empresa ni si permanece disponible un canal oficial alternativo. Usa el procedimiento y formatos oficiales, sin radicado ni QR mientras corresponda. El plazo de referencia es 48 horas desde el restablecimiento, sujeto a la guía oficial aplicable.</p><a href="https://plc.mintransporte.gov.co/RNDC/Normatividad" target="_blank" rel="noreferrer">Consultar normativa y guías del Ministerio</a><p>No se generan documentos oficiales, ni se transmiten datos, ni se verifica automáticamente el estado del RNDC.</p></section>
 {failed?<section className="panel"><p role="alert">No se pudo verificar la información. Operaciones deshabilitadas.</p></section>:<>
 <section className="panel"><h2>Incidente actual</h2>{active.data?<><p>{labels[active.data.status]} · Inicio {date(active.data.started_at)} · {active.data.source_reference}</p><p>Soporte: {active.data.evidence_reference}</p>{active.data.status==='draft'&&admin&&active.data.created_by!==user.id&&<div className="op-grid"><ReviewContingency org={org} id={active.data.id} decision="active"/><ReviewContingency org={org} id={active.data.id} decision="rejected"/></div>}{active.data.status==='active'&&admin&&<RestoreContingency org={org} id={active.data.id}/>}<p><Link href={'/operations/rndc?org='+org}>Preparar expedientes de viaje</Link></p></>:write?<OpenContingency org={org}/>:<p>Sin incidente registrado activo.</p>}</section>
 <section className="panel"><h2>Cola de regularización ({count})</h2>{(rows.data??[]).map(r=>{const packet=(packets.data??[]).find(x=>x.id===r.packet_id),stops=Array.isArray(packet?.payload?.stops)?packet.payload.stops as {stop_id:string;document_reference:string}[]:[],reportHistory=(reports.data??[]).filter(x=>x.packet_id===r.packet_id),current=reportHistory.find(x=>x.id===r.regularization_id);return <details className="op-record" key={r.packet_id+':'+r.readiness}><summary>{r.reference} · {labels[r.readiness]??r.readiness}</summary><p>Provisional: {r.provisional_manifest} · Restablecimiento: {date(r.restored_at)} · Plazo: {date(r.deadline_at)}</p><p>Estado operativo: {r.dispatch_status}</p>{r.contingency_status==='restored'&&!current&&write&&<RegularizePacket org={org} packet={r.packet_id} stops={stops}/>}
 {current&&<><p>Referencia oficial registrada: {current.official_manifest_reference} · {date(current.submitted_at)} · {labels[current.status]}</p><p>Soporte: {current.evidence_reference}</p>{(current.official_stops as {stop_id:string;official_reference:string;evidence_reference:string}[]).map(s=><p key={s.stop_id}>Remesa {s.official_reference} · {s.evidence_reference}</p>)}{current.status==='draft'&&admin&&current.created_by!==user.id&&<div className="op-grid"><ReviewContingency org={org} id={current.id} decision="approved" report/><ReviewContingency org={org} id={current.id} decision="rejected" report/></div>}</>}
 <h3>Historial de reportes</h3>{reportHistory.map(x=><p key={x.id}>{x.official_manifest_reference} · {date(x.submitted_at)} · {labels[x.status]} · {x.review_note??'Sin revisión'}</p>)}</details>})}
 {!count&&<p>No hay expedientes de contingencia aprobados.</p>}<div className="op-buttons">{page>1&&<Link href={href(page-1)}>Anterior</Link>}<span>Página {page}</span>{page*size<count&&<Link href={href(page+1)}>Siguiente</Link>}</div></section>
 <section className="panel"><h2>Historial de incidentes (últimos 50)</h2>{(history.data??[]).map(c=><div className="op-record" key={c.id}><strong>{labels[c.status]} · {date(c.started_at)}</strong><p>{c.source_reference} · {c.evidence_reference}</p><p>Restablecimiento: {date(c.restored_at)} {c.restoration_evidence??''}</p><p>{c.review_note??'Sin revisión'}</p></div>)}</section></>}
 </main></div>
}
