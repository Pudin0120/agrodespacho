import {filterChoice,filterText,filterRange} from '../../../features/operations/query-filters'
import {RecordSummary} from '../../../features/operations/nexus-operations'
import {OperationalPagination} from '../../../features/operations/operational-pagination'
import Link from 'next/link'
import {EcosystemHero,ControlStatus,InspectionFacts} from '../../../features/design/nexus-ecosystem'
import {NexusDataTable} from '../../../features/design/nexus-data-table'
import {redirect} from 'next/navigation'
import {supabase} from '../../../lib/supabase'
import {CostPrepare,CostReview} from '../../../features/operations/transport-cost-forms'
import '../operations.css'
export const dynamic='force-dynamic'
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const money=(n:number|string)=>Number(n).toLocaleString('es-CO',{style:'currency',currency:'COP'})
const states:Record<string,string>={draft:'Pendiente de revisión',approved:'Aprobado internamente',rejected:'Rechazado',superseded:'Sustituido'}
const comparisons:Record<string,string>={not_linked:'Sin vínculo',changed:'Acuerdo cambiado',difference:'Importe diferente',matched:'Importe conciliado'}
export default async function TransportCosts({searchParams}:{searchParams:Promise<{org?:string;phase?:string;page?:string;packet?:string;state?:string;q?:string;from?:string;to?:string}>}){
 const p=await searchParams,client=await supabase(),{data:{user}}=await client.auth.getUser()
 if(!user)redirect('/')
 const members=await client.from('memberships').select('organization_id,role').eq('user_id',user.id).eq('active',true).in('role',['owner','admin','accountant'])
 if(members.error)return <main className="workspace"><p role="alert">No se pudieron verificar permisos.</p></main>
 const member=members.data?.find(m=>m.organization_id===p.org)||(!p.org?members.data?.[0]:undefined)
 if(!member)redirect('/')
 const org=member.organization_id,phase=p.phase==='actual'?'actual':'planned',selectedId=p.packet&&uuid.test(p.packet)?p.packet:'',n=Number(p.page),page=Number.isSafeInteger(n)&&n>0?Math.min(n,10000):1,size=25
 const state=filterChoice(p.state,['draft','approved','rejected','superseded'] as const),q=filterText(p.q,100),range=filterRange(p.from,p.to)
 const href=(ph=phase,pg=1,packet='')=>'/operations/transport-costs?'+new URLSearchParams({org,phase:ph,page:String(pg),...(ph===phase?{state,q,from:range.start,to:range.end}:{}),...(packet?{packet}:{})})
 let history=client.from('transport_cost_status').select('*',{count:'exact'}).eq('organization_id',org).eq('phase',phase)
 if(state)history=history.eq('status',state)
 if(q)history=history.ilike('reference','%'+q+'%')
 if(range.start)history=history.gte('consulted_on',range.start)
 if(range.end)history=history.lte('consulted_on',range.end)
 const eligible=()=>client.from('transport_compliance_status').select('dispatch_id,reference,scheduled_date,dispatch_status,packet_id,manifest_reference').eq('organization_id',org).eq('mode','public_intermunicipal').eq('packet_status','approved').in('dispatch_status',phase==='planned'?['reserved']:['delivered','delivered_with_exceptions'])
 const [company,rows,candidates,selectedCandidate]=await Promise.all([
 client.from('organizations').select('timezone,currency_code').eq('id',org).single(),
 history.order('created_at',{ascending:false}).order('id').range((page-1)*size,page*size-1),
 eligible().order('scheduled_date',{ascending:false}).order('dispatch_id').limit(100),
 selectedId?eligible().eq('packet_id',selectedId).maybeSingle():Promise.resolve({data:null,error:null})
 ])
 const selected=selectedCandidate.data,options=[...(selected&&!(candidates.data??[]).some(c=>c.packet_id===selectedId)?[selected]:[]),...(candidates.data??[])]
 const empty={data:[],error:null}
 const [packet,existing,contracts]=await Promise.all([
 selected?client.from('transport_compliance_packets').select('id,payload').eq('organization_id',org).eq('id',selectedId).single():Promise.resolve({data:null,error:null}),
 selected?client.from('transport_cost_reviews').select('id,status').eq('organization_id',org).eq('dispatch_id',selected.dispatch_id).eq('phase',phase).in('status',['draft','approved']):empty,
 selected?client.from('transport_contracts').select('id,status,estimated_amount,final_amount').eq('organization_id',org).eq('dispatch_id',selected.dispatch_id).eq('kind','freight').eq('currency_code','COP').in('status',phase==='actual'?['settled']:['authorized','settlement_draft','settled']):empty
 ])
 const parts=company.data?new Intl.DateTimeFormat('en-CA',{timeZone:company.data.timezone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()):[],today=['year','month','day'].map(k=>parts.find(x=>x.type===k)?.value).join('-'),count=rows.count
 const actualIds=(rows.data??[]).filter(r=>r.status==='approved').map(r=>r.id)
 const variances=phase==='actual'&&actualIds.length?await client.from('transport_cost_variances').select('*').eq('organization_id',org).in('actual_review_id',actualIds):empty
 const failed=[company,rows,candidates,selectedCandidate,packet,existing,contracts,variances].some(q=>q.error)||!company.data
 const single=Array.isArray(packet.data?.payload?.stops)&&packet.data.payload.stops.length===1
 return <div className="shell"><aside><span className="brand">AGRODESPACHO</span><small>COSTOS DE TRANSPORTE</small><nav><Link href={href('planned')}>Costos previstos</Link><Link href={href('actual')}>Costos reales</Link><Link href={'/operations/rndc?org='+org}>Expedientes RNDC</Link><Link href={'/finance?org='+org}>Liquidaciones de transporte</Link></nav></aside><main className="workspace"><header><div><h1>Costos eficientes, fletes y tiempos logísticos</h1><p>Registro de consultas SICE-TAC y conciliación económica interna.</p></div><Link href={href(phase,page,selectedId)}>Actualizar</Link></header>
 <section className="panel"><p>El costo eficiente consultado no es el flete. Se distinguen los dos contratos económicos y los tiempos de espera incluidos en cargue y descargue. Solo se admite una ruta intermunicipal de un destino con expediente revisado. No se calcula un valor oficial ni se realizan transmisiones, pagos o asientos automáticos.</p><a href="https://sicetac.mintransporte.gov.co/" target="_blank" rel="noreferrer">Consultar SICE-TAC oficial</a><p>Verifica la aplicación del régimen a la configuración vehicular y fecha de operación antes de registrar la consulta. Las demás modalidades requieren revisión separada.</p></section>
 {failed?<section className="panel"><p role="alert">No se pudo verificar la información. Operaciones deshabilitadas.</p></section>:<>
 <EcosystemHero area="transport" eyebrow="TRANSPORT ECONOMICS" title="Costos, fletes y tiempos diferenciados." description="Conciliación de consultas externas y costos internos. No calcula valores oficiales ni genera pagos." metrics={[{label:'Revisiones del filtro',value:range.valid?count:null},{label:'Aprobadas en página',value:range.valid?(rows.data??[]).filter(r=>r.status==='approved').length:null},{label:'Fase',value:phase==='planned'?'Prevista':'Real'}]} action={{href:'/operations/rndc?org='+org,label:'Expedientes RNDC'}}/><section className="panel"><h2>{phase==='planned'?'Preparación antes de salida':'Revisión de ejecución'}</h2><form method="get"><input type="hidden" name="org" value={org}/><input type="hidden" name="phase" value={phase}/><label>Despacho con expediente revisado<select name="packet" defaultValue={selectedId} required><option value="">Seleccionar (últimos 100)</option>{options.map(c=><option key={c.packet_id} value={c.packet_id}>{c.reference} · {c.scheduled_date} · {c.manifest_reference}</option>)}</select></label><button>Consultar despacho</button></form>
 {selectedId&&!selected&&<p role="status">El expediente no está disponible o no cumple los requisitos de esta fase.</p>}{selected&&<nav className="op-buttons"><Link href={'/operations/rndc?'+new URLSearchParams({org,dispatch:selected.dispatch_id})}>Expediente RNDC de origen</Link><Link href={href(phase,page)}>Cerrar selección</Link></nav>}
 {selected&&(!single?<p role="alert">La consulta para múltiples destinos exige una revisión por ruta diferente de este registro.</p>:(existing.data??[]).length?<p>Existe una revisión activa para esta fase. Consulta el historial; debe rechazarse o sustituirse para registrar otra.</p>:<CostPrepare key={selectedId+phase} org={org} packet={selectedId} phase={phase} today={today} contracts={contracts.data??[]}/>)}</section>
 <section className="panel"><h2>Historial de referencias ({range.valid?count??'—':'—'})</h2><form method="get" action="/operations/transport-costs" className="op-grid"><input type="hidden" name="org" value={org}/><input type="hidden" name="phase" value={phase}/><label>Referencia<input type="search" name="q" defaultValue={q} maxLength={100}/></label><label>Estado<select name="state" defaultValue={state}><option value="">Todos</option>{Object.entries(states).map(([k,l])=><option key={k} value={k}>{l}</option>)}</select></label><label>Desde<input type="date" name="from" defaultValue={range.start}/></label><label>Hasta<input type="date" name="to" defaultValue={range.end}/></label><button>Consultar</button><Link href={'/operations/transport-costs?'+new URLSearchParams({org,phase})}>Limpiar filtros</Link></form>{!range.valid?<p role="alert">Corrige el rango de fechas.</p>:<>{(rows.data??[]).map(r=><details key={r.id+':'+r.status} className="op-record nx-op-record"><RecordSummary area="transport" title={r.reference??r.id.slice(0,8)} subtitle={r.consulted_on+' · '+money(r.efficient_cost)} status={r.status==='approved'?'closed':r.status==='rejected'?'cancelled':'reserved'} statusLabel={states[r.status]??r.status}/><div className="nx-op-record-body"><p>Consulta: {r.source_reference} · Soporte: {r.evidence_reference}</p><p>Flete {money(r.freight_amount)} · Diferencia {money(r.freight_margin)}</p><p>Valor a pagar {money(r.vehicle_payment)} · Diferencia {money(r.vehicle_margin)}</p><p>Cargue {r.loading_minutes} min (espera {r.loading_wait_minutes}) · Descargue {r.unloading_minutes} min (espera {r.unloading_wait_minutes}) · Total {r.logistics_minutes} min</p><p>Acuerdo: {comparisons[r.contract_comparison]??r.contract_comparison}{r.contract_amount_snapshot!==null?' · '+money(r.contract_amount_snapshot):''}</p><p>Fuente: {r.source_status==='changed'?'Cambió; requiere revisión':'Registrada'} · {r.note}</p>{(variances.data??[]).filter(v=>v.actual_review_id===r.id).map(v=><div key={v.actual_review_id} className="op-record"><strong>Variación respecto a la referencia prevista aprobada</strong><p>Costo eficiente {money(v.efficient_cost_change)} · Flete {money(v.freight_change)} · Valor a pagar {money(v.vehicle_payment_change)}</p><p>Cargue {v.loading_change_minutes} min · Descargue {v.unloading_change_minutes} min · Total {v.total_logistics_change_minutes} min · Espera de cargue {v.loading_wait_change_minutes} min · Espera de descargue {v.unloading_wait_change_minutes} min</p></div>)}{r.review_note&&<p>Decisión: {r.review_note}</p>}{r.supersede_note&&<p>Sustitución: {r.supersede_note}</p>}
 {r.status==='draft'&&(r.created_by===user.id?<p>Requiere otro usuario financiero.</p>:<div className="op-grid">{Number(r.freight_margin)>=0&&Number(r.vehicle_margin)>=0&&r.source_status!=='changed'&&['matched','not_linked'].includes(r.contract_comparison)&&<CostReview org={org} id={r.id} decision="approved"/>}<CostReview org={org} id={r.id} decision="rejected"/></div>)}{r.status==='approved'&&<CostReview org={org} id={r.id} decision="superseded"/>}</div></details>)}
 {count===0&&<p>No hay consultas en esta fase.</p>}<OperationalPagination page={page} size={size} count={rows.count} loaded={rows.data?.length??0} href={p=>href(phase,p)}/></>}</section></>}
 </main></div>
}
