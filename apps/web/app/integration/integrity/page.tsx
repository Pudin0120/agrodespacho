import Link from 'next/link'
import {filterText,filterChoice,filterUUID} from '../../../features/operations/query-filters'
import {OperationalPagination} from '../../../features/operations/operational-pagination'
import {redirect} from 'next/navigation'
import {supabase} from '../../../lib/supabase'
import {IntegrityOpen,IntegrityFollowup} from '../../../features/integration/integrity-forms'
import {EcosystemHero,ControlStatus,InspectionFacts,ProcessCoverage} from '../../../features/design/nexus-ecosystem'
import {NexusDataTable} from '../../../features/design/nexus-data-table'
import '../../operations/operations.css'
export const dynamic='force-dynamic'
const checks:Record<string,{label:string;path:string}>={fiscal_calculation_hash:{label:'Huella de cálculo fiscal',path:'/finance/documents/fiscal'},transport_packet_hash:{label:'Huella de expediente RNDC',path:'/operations/rndc'},transport_closure_hash:{label:'Huella de cierre RNDC',path:'/operations/rndc'},scale_ticket_mismatch:{label:'Captura electrónica frente a pesaje',path:'/operations/weighing'},provider_receipt_mismatch:{label:'Referencia del proveedor de mensajes',path:'/integration/communications'},external_fiscal_amount_mismatch:{label:'Importes fiscales externos frente a cálculo aprobado',path:'/finance/documents/external'},lot_movement_mismatch:{label:'Lote frente a movimientos',path:'/operations/costing'},lot_reservation_mismatch:{label:'Reservas frente a despachos',path:'/operations'},purchase_receipt_mismatch:{label:'Compra frente a recepciones',path:'/operations'},sale_allocation_mismatch:{label:'Venta frente a asignaciones',path:'/operations'},delivery_quantity_mismatch:{label:'Entrega frente a cantidades despachadas',path:'/operations'},posted_voucher_unbalanced:{label:'Comprobante contabilizado descuadrado',path:'/finance/ledger'},document_payload_mismatch:{label:'Integridad de instantánea documental',path:'/finance/documents'}}
const labels:Record<string,string>={gross_kg:'Peso bruto (kg)',tare_kg:'Tara (kg)',net_kg:'Peso neto (kg)',provider_reference_matches:'Referencia coincide',net:'Base neta',vat:'IVA',total:'Total comercial',received_qty:'Cantidad recibida',received_kg:'Peso recibido (kg)',on_hand_qty:'Cantidad disponible total',on_hand_kg:'Peso en existencias (kg)',reserved_qty:'Cantidad reservada',reserved_kg:'Peso reservado (kg)',qty:'Cantidad',kg:'Peso (kg)',shipped_qty:'Cantidad despachada',delivery_record:'Registro de entrega',line_count:'Líneas',debit:'Débitos',credit:'Créditos',minimum_lines:'Mínimo de líneas',equal_positive_totals:'Totales iguales y positivos',hash_matches:'Huella coincide'}
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const date=(v:string)=>new Intl.DateTimeFormat('es-CO',{dateStyle:'short',timeStyle:'short',timeZone:'America/Bogota'}).format(new Date(v))
const fmt=(v:unknown)=>typeof v==='boolean'?(v?'Sí':'No'):v===null||v===undefined?'—':String(v)
type Finding={check_kind:string;source_id:string;label:string;recorded:Record<string,unknown>;expected:Record<string,unknown>}
type Review=Finding&{id:string;status:string;revision:number;opened_by:string;opened_at:string;finding_present:boolean}
function Comparison({recorded,expected}:{recorded:Record<string,unknown>;expected:Record<string,unknown>}){
 return <NexusDataTable label="Comparación de integridad" scope="Campos de la instantánea consultada; no realiza correcciones." columns={[{"label":"Campo"},{"label":"Registrado"},{"label":"Esperado"}]} rows={Array.from(new Set([...Object.keys(recorded),...Object.keys(expected)])).map(k=>({id:k,search:labels[k]??k,cells:[labels[k]??k,fmt(recorded[k]),fmt(expected[k])]}))}/>
}
export default async function Integrity({searchParams}:{searchParams:Promise<{org?:string;tab?:string;kind?:string;id?:string;page?:string;q?:string;source?:string;presence?:string}>}){
 const params=await searchParams,client=await supabase(),{data:{user}}=await client.auth.getUser()
 if(!user)redirect('/')
 const {data:members,error:memberError}=await client.from('memberships').select('organization_id,role').eq('user_id',user.id).eq('active',true).in('role',['owner','admin','accountant'])
 if(memberError)return <main className="workspace"><p role="alert">No se pudo verificar el acceso.</p></main>
 const member=members?.find(m=>m.organization_id===params.org)||(!params.org?members?.[0]:undefined)
 if(!member)redirect('/')
 const org=member.organization_id,admin=['owner','admin'].includes(member.role),tab=params.tab==='open'||params.tab==='resolved'?params.tab:'live',kind=Object.prototype.hasOwnProperty.call(checks,params.kind??'')?params.kind!:'all',id=params.id&&uuid.test(params.id)?params.id:''
 const n=Number(params.page),page=Number.isSafeInteger(n)&&n>0?Math.min(n,10000):1,size=25
 const q=filterText(params.q),sourceId=filterUUID(params.source),presence=filterChoice(params.presence,['present','absent'] as const)
 const href=(t:string,k=kind,p=1,detail='')=>'/integration/integrity?'+new URLSearchParams({org,tab:t,kind:k,page:String(p),...(t===tab?{q,source:sourceId,presence}:{}),...(detail?{id:detail}:{})})
 let live=client.from('integrity_findings').select('check_kind,source_id,label,recorded,expected',{count:'exact'}).eq('organization_id',org)
 let reviews=client.from('integrity_review_status').select('id,check_kind,source_id,label,recorded,expected,status,revision,opened_by,opened_at,finding_present',{count:'exact'}).eq('organization_id',org).eq('status',tab==='resolved'?'resolved':'open')
 if(kind!=='all'){live=live.eq('check_kind',kind);reviews=reviews.eq('check_kind',kind)}
 if(q){live=live.ilike('label','%'+q+'%');reviews=reviews.ilike('label','%'+q+'%')}
 if(sourceId){live=live.eq('source_id',sourceId);reviews=reviews.eq('source_id',sourceId)}
 if(presence)reviews=reviews.eq('finding_present',presence==='present')
 const empty=Promise.resolve({data:[],error:null,count:0})
 const [findings,cases,selected]=await Promise.all([
 tab==='live'?live.order('check_kind').order('source_id').range((page-1)*size,page*size-1):empty,
 tab!=='live'?reviews.order('opened_at',{ascending:false}).order('id').range((page-1)*size,page*size-1):empty,
 id?client.from('integrity_review_status').select('id,check_kind,source_id,label,recorded,expected,status,revision,opened_by,opened_at,finding_present').eq('organization_id',org).eq('id',id).maybeSingle():Promise.resolve({data:null,error:null})
 ])
 const j=selected.data as Review|null,items=(findings.data??[]) as Finding[]
 const [history,existing]=await Promise.all([
 j?client.from('integrity_review_events').select('id,event_kind,actor_id,note,occurred_at').eq('organization_id',org).eq('review_id',j.id).order('id',{ascending:false}).limit(100):empty,
 items.length?client.from('integrity_reviews').select('id,check_kind,source_id').eq('organization_id',org).eq('status','open').in('source_id',items.map(f=>f.source_id)):empty
 ])
 const opened=new Map((existing.data??[]).map(r=>[r.check_kind+':'+r.source_id,r.id]))
 const failed=[findings,cases,selected,history,existing].some(r=>r.error),total=tab==='live'?findings.count:cases.count
 const source=(f:Finding)=> ['lot_movement_mismatch','lot_reservation_mismatch'].includes(f.check_kind)?'/operations/warehouse?'+new URLSearchParams({org,id:f.source_id})+'#warehouse-lot':(checks[f.check_kind]?.path??'/integration')+'?'+new URLSearchParams({org})
 return <div className="shell"><aside><span className="brand">AGRODESPACHO</span><small>CONCILIACIÓN DE INTEGRIDAD</small><nav><Link href={'/integration?'+new URLSearchParams({org})}>Centro de operaciones</Link><Link href={href('live','all')}>Diferencias actuales</Link><Link href={href('open','all')}>Revisiones abiertas</Link><Link href={href('resolved','all')}>Historial resuelto</Link></nav></aside><main className="workspace"><header><div><h1>Consistencia entre módulos</h1><p>Conciliación de registros operativos, inventarios, contabilidad e integridad documental.</p></div><Link href={href(tab,kind,page,id)}>Actualizar comprobación</Link></header>
 <section className="panel"><p>Se comparan registros con sus fuentes transaccionales. Las diferencias normales de negocio pendientes de gestionar permanecen en el centro de operaciones. Este espacio no reescribe saldos, no elimina registros ni realiza reparaciones automáticas.</p><nav className="op-buttons">{Object.entries({all:'Todas las comprobaciones',...Object.fromEntries(Object.entries(checks).map(([k,v])=>[k,v.label]))}).map(([k,l])=><Link key={k} href={href(tab,k)} aria-current={kind===k?'page':undefined}>{l}</Link>)}</nav></section>
 {failed?<section className="panel"><p role="alert">No se pudo comprobar la información. No se puede concluir que los registros sean consistentes.</p></section>:<>
 <EcosystemHero area="integration" eyebrow="INTEGRITY CONTROL" title="Contrasta los registros con su origen." description="Diferencias detectadas, revisiones e instantáneas. Una consulta sin diferencias no certifica todos los procesos empresariales." metrics={[{label:'Registros de la consulta',value:total},{label:'Comprobaciones definidas',value:Object.keys(checks).length},{label:'Vista',value:tab==='live'?'Diferencias':tab==='open'?'Abiertas':'Resueltas'}]} action={{href:'/integration?org='+org,label:'Centro de operaciones'}}/>
 <section className="panel"><h2>{tab==='live'?'Diferencias detectadas':tab==='open'?'Revisiones abiertas':'Revisiones resueltas'} ({total??'—'})</h2><form method="get" action="/integration/integrity" className="op-grid"><input type="hidden" name="org" value={org}/><input type="hidden" name="tab" value={tab}/><input type="hidden" name="kind" value={kind}/><label>Referencia o descripción<input name="q" type="search" defaultValue={q} maxLength={120}/></label><label>Identificador exacto de origen<input name="source" defaultValue={sourceId} pattern="[0-9a-fA-F-]{36}" maxLength={36}/></label>{tab!=='live'&&<label>Diferencia actual<select name="presence" defaultValue={presence}><option value="">Todas</option><option value="present">Presente</option><option value="absent">No detectada</option></select></label>}<button>Consultar</button><Link href={'/integration/integrity?'+new URLSearchParams({org,tab,kind})}>Limpiar filtros</Link></form>
 {tab==='live'?items.map(f=>{const active=opened.get(f.check_kind+':'+f.source_id);return <details className="op-record" key={f.check_kind+':'+f.source_id}><summary>{checks[f.check_kind]?.label} · {f.label}</summary><p>Origen: <code>{f.source_id}</code></p><Comparison recorded={f.recorded} expected={f.expected}/><p><Link href={source(f)}>Abrir módulo de origen</Link></p>{active?<Link href={href('open','all',1,active)}>Consultar revisión abierta</Link>:<IntegrityOpen org={org} kind={f.check_kind} source={f.source_id}/>}</details>}):((cases.data??[]) as Review[]).map(r=><div className="op-record" key={r.id}><p>{checks[r.check_kind]?.label} · {r.label} · {r.finding_present?'Diferencia actual presente':'Sin diferencia actual'}</p><Link href={href(tab,kind,page,r.id)}>Consultar revisión</Link></div>)}
 {total===0&&<p>{tab==='live'?'No se encontraron diferencias en las comprobaciones seleccionadas. Esto no certifica la exactitud de todas las operaciones.':'No hay revisiones en esta consulta.'}</p>}
 <OperationalPagination page={page} size={size} count={total} loaded={(tab==='live'?findings.data:cases.data)?.length??0} href={p=>href(tab,kind,p)}/></section>
 {j&&<section className="panel" key={j.id+':'+j.revision}><h2>{checks[j.check_kind]?.label} · {j.label}</h2><Link href={href(tab,kind,page)}>Cerrar revisión</Link><div className="nx-eco-head"><ControlStatus label={j.status==='open'?'Revisión abierta':'Revisión resuelta'} tone={j.status==='open'?'warning':'neutral'}/><ControlStatus label={j.finding_present?'Diferencia presente':'No detectada actualmente'} tone={j.finding_present?'danger':'neutral'}/></div><InspectionFacts items={[{label:'Apertura',value:date(j.opened_at)},{label:'Revisión registrada',value:j.revision}]}/><h3>Instantánea original</h3><Comparison recorded={j.recorded} expected={j.expected}/><p><Link href={source(j)}>Consultar módulo de origen</Link></p>{j.status==='open'&&<IntegrityFollowup org={org} id={j.id} revision={j.revision}/>}
 {j.status==='open'&&!j.finding_present&&admin&&j.opened_by!==user.id&&<IntegrityFollowup org={org} id={j.id} revision={j.revision} resolve/>}
 {j.status==='open'&&!j.finding_present&&(!admin||j.opened_by===user.id)&&<p>Se requiere otro administrador para confirmar la resolución.</p>}
 <h3>Historial (últimos 100 eventos)</h3>{(history.data??[]).map(e=><div className="op-record" key={e.id}><strong>{({opened:'Apertura',noted:'Seguimiento',resolved:'Resolución'} as Record<string,string>)[e.event_kind]}</strong><p>{date(e.occurred_at)} · {e.actor_id===user.id?'Mi cuenta':e.actor_id.slice(0,8)}</p><p>{e.note}</p></div>)}</section>}
 </>}
 </main></div>
}
