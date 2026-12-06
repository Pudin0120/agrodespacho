import Link from 'next/link'
import {redirect} from 'next/navigation'
import {supabase} from '../../../lib/supabase'
import {WeighingPolicy,WeighingRecord,WeighingReview,type Ticket,type WeighingSource} from '../../../features/operations/weighing-forms'
import '../operations.css'
export const dynamic='force-dynamic'
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const kinds:Record<string,string>={receipt:'Recepción de compra',count:'Conteo físico',dispatch:'Carga del despacho',delivery:'Entrega por carga'}
const states:Record<string,string>={pending:'Pendiente',matched:'Conciliado',exception:'Diferencia registrada',rejected:'Rechazado'}
const weight=(n:number|string)=>Number(n).toLocaleString('es-CO',{maximumFractionDigits:3})+' kg'
export default async function Weighing({searchParams}:{searchParams:Promise<{org?:string;kind?:string;source?:string;tab?:string;state?:string;page?:string}>}){
 const params=await searchParams,client=await supabase(),{data:{user}}=await client.auth.getUser()
 if(!user)redirect('/')
 const {data:members,error:memberError}=await client.from('memberships').select('organization_id,role').eq('user_id',user.id).eq('active',true).in('role',['owner','admin','logistics','accountant'])
 if(memberError)return <main className="workspace"><p role="alert">No se pudieron verificar los permisos.</p></main>
 const member=members?.find(m=>m.organization_id===params.org)||(!params.org?members?.[0]:undefined)
 if(!member)redirect('/')
 const org=member.organization_id,admin=['owner','admin'].includes(member.role),operator=admin||member.role==='logistics',kind=params.kind&&Object.hasOwn(kinds,params.kind)?params.kind:'receipt',id=params.source&&uuid.test(params.source)?params.source:'',tab=params.tab==='reviews'?'reviews':'sources',state=params.state&&Object.hasOwn(states,params.state)?params.state:'pending'
 const n=Number(params.page),page=Number.isSafeInteger(n)&&n>0?Math.min(n,10000):1,size=25
 const href=(t=tab,k=kind,p=1,source='',s=state)=>'/operations/weighing?'+new URLSearchParams({org,tab:t,kind:k,state:s,page:String(p),...(source?{source}:{})})
 const empty=Promise.resolve({data:[],error:null,count:0})
 const [company,policy,sources,reviews,selected]=await Promise.all([
 client.from('organizations').select('name,timezone').eq('id',org).single(),
 client.from('weighing_policies').select('revision,tolerance_kg').eq('organization_id',org).maybeSingle(),
 tab==='sources'?client.from('weighing_sources').select('*',{count:'exact'}).eq('organization_id',org).eq('source_kind',kind).order('label').order('source_id').range((page-1)*size,page*size-1):empty,
 tab==='reviews'?client.from('weighing_ticket_status').select('*',{count:'exact'}).eq('organization_id',org).eq('current_ticket',true).eq('review_status',state).order('sequence_no',{ascending:false}).range((page-1)*size,page*size-1):empty,
 id?client.from('weighing_sources').select('*').eq('organization_id',org).eq('source_kind',kind).eq('source_id',id).maybeSingle():Promise.resolve({data:null,error:null})
 ])
 if(company.error||!company.data)return <main className="workspace"><p role="alert">No se pudo consultar la empresa.</p></main>
 const parts=new Intl.DateTimeFormat('en-CA',{timeZone:company.data.timezone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()),today=['year','month','day'].map(k=>parts.find(p=>p.type===k)?.value).join('-')
 const source=selected.data as WeighingSource|null,tolerance=Number(policy.data?.tolerance_kg??0)
 const history=id?await client.from('weighing_ticket_status').select('*').eq('organization_id',org).eq('source_kind',kind).eq('source_id',id).order('sequence_no',{ascending:false}).limit(100):await empty
 let evidenceQuery=client.from('evidence_current').select('id,original_name,captured_on').eq('organization_id',org).eq('category',source?.evidence_category??'lot_receipt')
 if(source?.evidence_lot_id)evidenceQuery=evidenceQuery.eq('lot_id',source.evidence_lot_id)
 else if(source?.evidence_dispatch_id)evidenceQuery=evidenceQuery.eq('dispatch_id',source.evidence_dispatch_id)
 const evidence=operator&&source?await evidenceQuery.order('captured_on',{ascending:false}).limit(100):await empty
 const tickets=(history.data??[]) as Ticket[],current=tickets.find(t=>t.current_ticket)??null
 const comparison=operator&&tickets.length?await client.from('ocr_weighing_comparison').select('ticket_id,job_id,extracted_gross_kg,extracted_tare_kg,extracted_net_kg,net_difference_kg,comparison_status').eq('organization_id',org).in('ticket_id',tickets.map(t=>t.id)):await empty
 const failed=[policy,sources,reviews,selected,history,evidence,comparison].some(r=>r.error),count=(tab==='sources'?sources.count:reviews.count)??0
 return <div className="shell"><aside><span className="brand">AGRODESPACHO</span><small>CONCILIACIÓN DE PESAJES</small><nav>{Object.entries(kinds).map(([k,label])=><Link key={k} href={href('sources',k)}>{label}</Link>)}<Link href={href('reviews',kind,1,'','pending')}>Revisión de comprobantes</Link><Link href={'/operations/warehouse?'+new URLSearchParams({org})}>Almacenes</Link><Link href={'/operations/quick?'+new URLSearchParams({org})}>Despacho rápido</Link></nav></aside><main className="workspace"><header><div><small>{company.data.name}</small><h1>Pesajes y comprobantes de báscula</h1><p>Peso bruto, tara, peso neto y diferencias verificables.</p></div><Link href={href(tab,kind,page,id)}>Actualizar</Link></header>
 <section className="panel"><p>Tolerancia interna actual: ±{weight(tolerance)} {policy.data?'· versión '+policy.data.revision:'· sin configuración (comparación exacta)'}. No equivale a una certificación metrológica.</p>{admin&&!failed&&<details key={policy.data?.revision??0}><summary>Configurar tolerancia</summary><WeighingPolicy org={org} revision={policy.data?.revision??0} tolerance={tolerance}/></details>}<p>Las diferencias deben investigarse. Ninguna medición modifica automáticamente pesos registrados, mermas, facturas o liquidaciones.</p></section>
 {failed?<section className="panel"><p role="alert">No se pudo comprobar la información. Operaciones deshabilitadas.</p></section>:<>
 <section className="panel"><h2>{tab==='sources'?kinds[kind]:'Comprobantes '+states[state].toLowerCase()} ({count})</h2>{tab==='reviews'&&<nav className="op-buttons">{Object.entries(states).map(([k,label])=><Link key={k} href={href('reviews',kind,1,'',k)}>{label}</Link>)}</nav>}
 {tab==='sources'?((sources.data??[]) as WeighingSource[]).map(s=><div key={s.source_id} className="op-record"><strong>{s.label}</strong><p>Referencia: {weight(s.expected_kg)}</p><Link href={href(tab,kind,page,s.source_id)}>Consultar pesajes</Link></div>):((reviews.data??[]) as Ticket[]).map(t=><div key={t.id} className="op-record"><strong>{t.ticket_reference} · {kinds[t.source_kind]}</strong><p>{weight(t.net_kg)} netos · diferencia {weight(t.difference_kg)} · {states[t.review_status]}</p><Link href={href('reviews',t.source_kind,page,t.source_id)}>Consultar expediente</Link></div>)}
 {!count&&<p>Sin registros en esta consulta.</p>}<div className="op-buttons">{page>1&&<Link href={href(tab,kind,page-1)}>Anterior</Link>}<span>Página {page}</span>{page*size<count&&<Link href={href(tab,kind,page+1)}>Siguiente</Link>}</div></section>
 {id&&<section className="panel" key={id+':'+current?.id+':'+current?.review_status}><h2>{source?.label??'Operación histórica no disponible para nuevas mediciones'}</h2><p>{kinds[kind]}{source?' · referencia '+weight(source.expected_kg):''}</p>{kind==='delivery'&&<p>El peso de referencia es el peso de la carga originalmente despachada. La medición de entrega no representa automáticamente el peso aceptado o el faltante.</p>}
 {source&&operator&&<p><Link href={'/evidence?'+new URLSearchParams({org,category:source.evidence_category,target:source.evidence_lot_id??source.evidence_dispatch_id??''})}>Adjuntar o consultar archivo de respaldo en el expediente privado</Link>. Solo se pueden vincular archivos aprobados.</p>}
 {source&&operator&&current?.review_status!=='pending'&&<details open={!current}><summary>{current?'Registrar nueva medición':'Registrar peso bruto y tara'}</summary><WeighingRecord org={org} source={source} previous={current} today={today} tolerance={tolerance} evidence={evidence.data??[]}/></details>}
 {current?.review_status==='pending'&&<p>La medición actual está pendiente de revisión independiente.</p>}
 <h3>Historial de comprobantes (últimos 100)</h3>{tickets.map(t=><div className="op-record" key={t.id}><strong>{t.ticket_reference} · {t.measured_on} · {t.current_ticket?'Actual':'Histórico'}</strong><p>{t.scale_name} · Bruto {weight(t.gross_kg)} · Tara {weight(t.tare_kg)} · Neto {weight(t.net_kg)}</p><p>Referencia {weight(t.expected_kg)} · Diferencia {weight(t.difference_kg)} · Tolerancia ±{weight(t.tolerance_kg)} (versión {t.policy_revision})</p><p>{states[t.review_status]} · {t.within_tolerance?'Dentro de tolerancia':'Fuera de tolerancia'}</p><p>{t.note}</p>{t.evidence_id&&<p>Archivo vinculado: <code>{t.evidence_id}</code></p>}{t.review_note&&<p>Revisión: {t.review_note}</p>}{(comparison.data??[]).filter(c=>c.ticket_id===t.id).map(c=><div key={c.job_id} className="op-record"><strong>Extracción documental revisada</strong><p>Bruto {c.extracted_gross_kg===null?'No confirmado':weight(c.extracted_gross_kg)} · Tara {c.extracted_tare_kg===null?'No confirmada':weight(c.extracted_tare_kg)} · Neto {c.extracted_net_kg===null?'No confirmado':weight(c.extracted_net_kg)}</p><p>{c.comparison_status==='missing_net'?'Sin peso neto confirmado':c.comparison_status==='within_tolerance'?'Dentro de tolerancia del comprobante':'Diferencia fuera de tolerancia'}{c.net_difference_kg!==null?' · '+weight(c.net_difference_kg):''}</p><Link href={'/evidence/ocr?'+new URLSearchParams({org,id:c.job_id})}>Consultar revisión OCR</Link><p>Comparación informativa; no modifica el pesaje.</p></div>)}{t.current_ticket&&t.review_status==='pending'&&admin&&t.created_by!==user.id&&<WeighingReview org={org} ticket={t}/>}</div>)}{!tickets.length&&<p>Sin mediciones registradas.</p>}</section>}
 </>}
 </main></div>
}
