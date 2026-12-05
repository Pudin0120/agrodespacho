import Link from 'next/link'
import {redirect} from 'next/navigation'
import {supabase} from '../../../lib/supabase'
import {FinanceTransition} from '../../../features/finance/forms'
import {SeriesForm,DocumentCreate,DocumentPrepare,NoteForm,QueueForm,type Candidate,type Series,type Doc} from '../../../features/documents/forms'
import '../../operations/operations.css'
export const dynamic='force-dynamic'
const tabs=[['sources','Operaciones elegibles'],['documents','Documentos preparados'],['series','Series internas'],['queue','Cola sandbox']] as const
const tables={sources:'business_document_candidates',documents:'business_documents',series:'document_series_availability',queue:'document_queue_status'}
const labels:Record<string,string>={sale_invoice:'Factura de venta propia',supplier_invoice:'Factura recibida',support_document:'Documento soporte',commission_invoice:'Factura de comisión',credit_note:'Nota crédito',debit_note:'Nota débito',support_adjustment:'Nota de ajuste',draft:'Borrador',prepared:'Preparado internamente',rejected:'Rechazado',approved:'Aprobado',available:'Disponible',exhausted:'Agotado',expired:'Vencido',future:'Futuro',awaiting_adapter:'Pendiente de adaptador',cancelled:'Cancelado'}
const money=(v:number)=>new Intl.NumberFormat('es-CO',{style:'currency',currency:'COP',minimumFractionDigits:2}).format(v)
type Line={id:string;line_no:number;description:string;quantity:number;unit:string;unit_price:number;base_amount:number}
type Tax={assessment_id:string;tax_kind:string;jurisdiction:string;decision:string;amount:number}
type Detail=Doc&{tax_snapshot:Tax[];party_snapshot:{name?:string;document_type?:string;document_number?:string}}
type Queue={id:string;document_id:string;internal_reference:string;document_kind:string;status:string;environment:string;payload_sha256:string;created_at:string;cancellation_reason:string|null}
export default async function Documents({searchParams}:{searchParams:Promise<{org?:string;tab?:string;page?:string;id?:string}>}){
 const params=await searchParams,client=await supabase(),{data:{user}}=await client.auth.getUser()
 if(!user)redirect('/')
 const userId=user.id
 const {data:members,error:memberError}=await client.from('memberships').select('organization_id,role').eq('user_id',userId).eq('active',true).in('role',['owner','admin','accountant'])
 const member=members?.find(m=>m.organization_id===params.org)||(!params.org?members?.[0]:undefined)
 if(memberError)return <main className="workspace"><p role="alert">No se pudieron verificar permisos.</p><Link href="/">Volver</Link></main>
 if(!member)redirect('/')
 const org=member.organization_id,admin=['owner','admin'].includes(member.role),tab=tabs.find(t=>t[0]===params.tab)?.[0]??'sources'
 const page=Math.max(1,Math.min(10000,Number.isSafeInteger(Number(params.page))?Number(params.page):1)),size=25
 const href=(t:string,p=1,id?:string)=>'/finance/documents?org='+encodeURIComponent(org)+'&tab='+t+'&page='+p+(id?'&id='+encodeURIComponent(id):'')
 const empty=Promise.resolve({data:[],error:null,count:null})
 const q=client.from(tables[tab]).select('*',{count:'exact'}).eq('organization_id',org)
 const rowsQuery=tab==='sources'?q.order('business_date',{ascending:false}).order('source_kind').order('source_id'):tab==='documents'?q.order('document_date',{ascending:false}).order('id'):tab==='series'?q.order('prefix'):q.order('created_at',{ascending:false}).order('id')
 const [company,rowsQ,partiesQ,seriesQ]=await Promise.all([client.from('organizations').select('name,timezone,currency_code').eq('id',org).single(),rowsQuery.range((page-1)*size,page*size-1),tab==='sources'?client.from('parties').select('id,display_name').eq('organization_id',org).limit(1000):empty,tab==='documents'?client.from('document_series_availability').select('*').eq('organization_id',org).eq('availability','available').limit(500):empty])
 const rows=rowsQ.data??[],names=Object.fromEntries((partiesQ.data??[]).map(p=>[p.id,p.display_name]))
 const selected=tab==='documents'?(rows as Detail[]).find(d=>d.id===params.id):undefined
 const [linesQ,activeQueueQ]=await Promise.all([selected?client.from('document_lines').select('id,line_no,description,quantity,unit,unit_price,base_amount').eq('organization_id',org).eq('document_id',selected.id).order('line_no').limit(1000):empty,selected?client.from('document_queue_status').select('id').eq('organization_id',org).eq('document_id',selected.id).eq('status','awaiting_adapter').limit(1):empty])
 const parts=company.data?new Intl.DateTimeFormat('en-CA',{timeZone:company.data.timezone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()):[],today=['year','month','day'].map(k=>parts.find(p=>p.type===k)?.value).join('-')
 const error=[company,rowsQ,partiesQ,seriesQ,linesQ,activeQueueQ].some(r=>r.error)
 return <div className="shell"><aside><span className="brand">AGRODESPACHO</span><small>PREPARACIÓN DOCUMENTAL</small><nav><Link href={'/?org='+org}>Resumen</Link><Link href={'/finance/tax?org='+org}>Gestión fiscal</Link>{tabs.map(([k,l])=><Link key={k} aria-current={k===tab?'page':undefined} href={href(k)}>{l}</Link>)}<Link href={'/evidence?org='+org}>Evidencias privadas</Link></nav></aside><main className="workspace"><header><div><small>{company.data?.name}</small><h1>{tabs.find(t=>t[0]===tab)?.[1]}</h1><p className="muted">Control interno · Sin emisión fiscal real</p></div><Link href={'/finance/tax?org='+org}>Volver a gestión fiscal</Link></header>
 {error?<section className="panel"><p role="alert">No se pudieron consultar los documentos. Operaciones deshabilitadas.</p></section>:company.data?.currency_code!=='COP'?<section className="panel"><p>Este módulo inicial requiere COP.</p></section>:<>
 <section className="panel"><p className="muted">Los consecutivos INT- no son autorizaciones DIAN. Las bases y evaluaciones conservadas no constituyen un total fiscal validado. No hay firma, transmisión ni validación externa. Las notas internas no modifican saldos.</p>
 {tab==='series'&&admin&&<SeriesForm org={org} today={today}/>}
 {!rows.length&&<p>No hay registros en esta consulta.</p>}
 {tab==='sources'&&(rows as Candidate[]).map(c=><details className="op-record" key={c.source_kind+c.source_id}><summary>{c.business_date} · {c.label} · {names[c.party_id]??c.party_id.slice(0,8)} · {money(c.base_amount)}</summary><p>{c.document_kind?labels[c.document_kind]:'Clasificación pendiente'} · {c.readiness==='ready'?'Elegible':'Verificar perfil fiscal'}</p>{c.readiness==='ready'&&c.document_kind&&<DocumentCreate org={org} candidate={c} today={today}/>}</details>)}
 {tab==='series'&&(rows as Series[]).map(s=><details className="op-record" key={s.id}><summary>{s.prefix} · {labels[s.document_kind]} · {labels[s.availability]} · {s.remaining} disponibles</summary><p>Rango {s.first_number}–{s.last_number} · Próximo {s.next_number} · Vigencia {s.valid_from} a {s.valid_to}</p>{s.authorization_reference&&<p>Referencia informativa: {s.authorization_reference}</p>}{s.review_note&&<p>{s.review_note}</p>}{admin&&s.status==='draft'&&<div className="op-grid"><FinanceTransition org={org} id={s.id} action="document.series.approve" label="Aprobar serie" disabled={s.created_by===userId}/><FinanceTransition org={org} id={s.id} action="document.series.reject" label="Rechazar" reason disabled={s.created_by===userId}/></div>}</details>)}
 {tab==='documents'&&(rows as Detail[]).map(d=><div className="op-record" key={d.id}><p><Link href={href('documents',page,d.id)}>{d.internal_reference??d.id.slice(0,8)} · {labels[d.document_kind]} · {d.document_date} · {money(d.base_amount)} · {labels[d.status]}</Link></p><small>{d.party_snapshot.name??'Tercero'}</small></div>)}
 {tab==='queue'&&(rows as Queue[]).map(q=><details className="op-record" key={q.id}><summary>{q.internal_reference} · {labels[q.document_kind]} · {labels[q.status]}</summary><p>Ambiente: {q.environment} · {q.created_at}</p><p>Huella SHA-256: <code>{q.payload_sha256}</code></p>{q.cancellation_reason&&<p>{q.cancellation_reason}</p>}{q.status==='awaiting_adapter'&&<FinanceTransition org={org} id={q.id} action="document.queue.cancel" label="Cancelar preparación de envío" reason/>}</details>)}
 </section>
 {selected&&<section className="panel"><h2>Detalle · {selected.internal_reference??selected.id.slice(0,8)}</h2><p>{labels[selected.document_kind]} · {labels[selected.status]} · {selected.party_snapshot.name} · {selected.party_snapshot.document_type} {selected.party_snapshot.document_number}</p><p>Origen {selected.source_kind??'Nota'} · Fecha {selected.source_date} · Evidencia {selected.evidence_reference}</p>{selected.external_number&&<p>Factura recibida: {selected.external_number} · {selected.external_issue_date}</p>}{selected.reason&&<p>Motivo: {selected.reason} · {selected.note_direction}</p>}{selected.review_note&&<p>Revisión: {selected.review_note}</p>}
 <div className="table-wrap"><table><thead><tr>{['Línea','Descripción','Cantidad','Unidad','Precio base','Importe base'].map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{((linesQ.data??[]) as Line[]).map(l=><tr key={l.id}><td>{l.line_no}</td><td>{l.description}</td><td>{l.quantity}</td><td>{l.unit}</td><td>{money(l.unit_price)}</td><td>{money(l.base_amount)}</td></tr>)}</tbody></table></div><p>Base documentada: {money(selected.base_amount)}</p><h3>Evaluaciones fiscales conservadas</h3>{selected.tax_snapshot.length?selected.tax_snapshot.map(t=><p key={t.assessment_id}>{t.tax_kind} · {t.jurisdiction} · {t.decision} · {money(t.amount)}</p>):<p>Sin evaluaciones aprobadas en la instantánea. No implica exención ni ausencia de impuestos.</p>}
 {selected.status==='draft'&&<div className="op-grid"><DocumentPrepare org={org} doc={selected} series={(seriesQ.data??[]) as Series[]} disabled={selected.created_by===userId}/><FinanceTransition org={org} id={selected.id} action="document.reject" label="Rechazar borrador" reason disabled={selected.created_by===userId}/></div>}
 {selected.status==='prepared'&&selected.document_kind!=='supplier_invoice'&&!activeQueueQ.data?.length&&<QueueForm org={org} id={selected.id}/>}
 {selected.status==='prepared'&&['sale_invoice','commission_invoice','support_document'].includes(selected.document_kind)&&<NoteForm org={org} doc={selected} today={today}/>}
 </section>}
 <section className="panel"><div className="op-buttons">{page>1&&<Link href={href(tab,page-1)}>Anterior</Link>}<span>Página {page} · {rowsQ.count??0} registros</span>{page*size<(rowsQ.count??0)&&<Link href={href(tab,page+1)}>Siguiente</Link>}</div></section></>}</main></div>
}
