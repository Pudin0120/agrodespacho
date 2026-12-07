import Link from 'next/link'
import {NexusDataTable} from '../../../features/design/nexus-data-table'
import {redirect} from 'next/navigation'
import {supabase} from '../../../lib/supabase'
import {FinanceTransition} from '../../../features/finance/forms'
import {ValuationForm,TermsForm,ProducerSettlementForm,ProducerPaymentForm,type Candidate,type TermsCandidate,type Source} from '../../../features/producers/forms'
import {FinancialHero,FinancialSummary,MoneyCards} from '../../../features/finance/nexus-finance'
import '../../operations/operations.css'
export const dynamic='force-dynamic'
type Valuation={id:string;purchase_line_id:string|null;sale_line_id:string|null;unit_price:number;reason:string;status:string;created_by:string;review_reason:string|null}
type Terms={id:string;purchase_id:string;commission_kind:string;commission_rate:number;commission_unit:string|null;reason:string;status:string;created_by:string;review_reason:string|null}
type Settlement={id:string;purchase_id:string;supplier_id:string;modality:string;currency_code:string;business_date:string;reference:string|null;status:string;gross_amount:number;commission_amount:number;adjustments_amount:number;net_amount:number;created_by:string;review_reason:string|null}
type Balance={settlement_id:string;paid:number;amount_due:number|null;cash_paid:number;advances_applied:number;fiscal_withheld:number}
type Line={id:string;settlement_id:string;lot_id:string;source_kind:string;quantity:number;unit:string;unit_price:number;gross_amount:number;commission_amount:number;released:boolean}
type Adjustment={id:string;settlement_id:string;concept:string;amount:number;reason:string}
type Payment={id:string;settlement_id:string;amount:number;method:string;external_reference:string;business_date:string}
const statuses:Record<string,string>={proposed:'Propuesto',draft:'Borrador',approved:'Aprobado',rejected:'Rechazado'}
const modes:Record<string,string>={direct:'Compra directa',consignment:'Consignación',commission:'Comisión'}
const money=(n:number|null|undefined,c:string)=>n==null?'—':new Intl.NumberFormat('es-CO',{style:'currency',currency:c,minimumFractionDigits:2,maximumFractionDigits:2}).format(n)
const tabs=[['settlements','Liquidaciones'],['valuations','Precios abiertos'],['terms','Comisiones']] as const
export default async function Producers({searchParams}:{searchParams:Promise<{org?:string;tab?:string;status?:string;page?:string}>}){
 const params=await searchParams,client=await supabase()
 const {data:{user}}=await client.auth.getUser()
 if(!user)redirect('/')
 const {data:members,error:memberError}=await client.from('memberships').select('organization_id,role').eq('user_id',user.id).eq('active',true).in('role',['owner','admin','accountant'])
 const member=members?.find(m=>m.organization_id===params.org)||(!params.org?members?.[0]:undefined)
 if(memberError)return <main className="workspace"><p role="alert">No se pudieron verificar los permisos.</p><Link href="/">Volver</Link></main>
 if(!member)redirect('/')
 const org=member.organization_id
 const {data:company,error:companyError}=await client.from('organizations').select('name,timezone,currency_code').eq('id',org).single()
 if(companyError||!company)return <main className="workspace"><p role="alert">No se pudo consultar la empresa.</p><Link href="/">Volver</Link></main>
 const parts=new Intl.DateTimeFormat('en-CA',{timeZone:company.timezone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()),today=['year','month','day'].map(k=>parts.find(p=>p.type===k)?.value).join('-')
 const tab=tabs.find(t=>t[0]===params.tab)?.[0]??'settlements'
 const validStatuses=tab==='settlements'?['draft','approved','rejected']:['proposed','approved','rejected']
 const status=validStatuses.includes(params.status??'')?params.status!:'all'
 const page=Math.max(1,Math.min(10000,Number.isSafeInteger(Number(params.page))?Number(params.page):1)),pageSize=25
 const href=(t:string,s='all',p=1)=>'/finance/producers?org='+encodeURIComponent(org)+'&tab='+t+'&status='+s+'&page='+p
 const table=tab==='valuations'?'commercial_valuations':tab==='terms'?'producer_terms':'producer_settlements'
 let query=client.from(table).select('*',{count:'exact'}).eq('organization_id',org)
 if(status!=='all')query=query.eq('status',status)
 const [list,parties,candidates]=await Promise.all([query.order('created_at',{ascending:false}).order('id').range((page-1)*pageSize,page*pageSize-1),
 client.from('parties').select('id,display_name').eq('organization_id',org).order('display_name').limit(1000),
 client.from(tab==='valuations'?'open_valuation_candidates':tab==='terms'?'producer_terms_candidates':'producer_eligible_sources').select('*').eq('organization_id',org).order(tab==='settlements'?'source_at':'business_date',{ascending:false}).limit(500)])
 const names=Object.fromEntries((parties.data??[]).map(p=>[p.id,p.display_name]))
 const records=list.data??[],ids=records.map(r=>r.id)
 const [balancesQ,linesQ,adjustmentsQ,paymentsQ]=tab==='settlements'&&ids.length?await Promise.all([
 client.from('producer_balances').select('settlement_id,paid,amount_due,cash_paid,advances_applied,fiscal_withheld').eq('organization_id',org).in('settlement_id',ids),
 client.from('producer_settlement_lines').select('id,settlement_id,lot_id,source_kind,quantity,unit,unit_price,gross_amount,commission_amount,released').eq('organization_id',org).in('settlement_id',ids).limit(1000),
 client.from('producer_settlement_adjustments').select('id,settlement_id,concept,amount,reason').eq('organization_id',org).in('settlement_id',ids).limit(1000),
 client.from('producer_payments').select('id,settlement_id,amount,method,external_reference,business_date').eq('organization_id',org).in('settlement_id',ids).order('created_at',{ascending:false}).limit(1000)
 ]):[{data:[],error:null},{data:[],error:null},{data:[],error:null},{data:[],error:null}]
 const balances=(balancesQ.data??[]) as Balance[],lines=(linesQ.data??[]) as Line[],adjustments=(adjustmentsQ.data??[]) as Adjustment[],payments=(paymentsQ.data??[]) as Payment[]
 const error=[list,parties,candidates,balancesQ,linesQ,adjustmentsQ,paymentsQ].some(q=>q.error)
 return <div className="shell"><aside><span className="brand">AGRODESPACHO</span><small>GESTIÓN FINANCIERA</small><nav><Link href={'/?org='+org}>Resumen</Link><Link href={'/finance?org='+org}>Transporte</Link>{tabs.map(([key,label])=><Link key={key} aria-current={tab===key?'page':undefined} href={href(key)}>{label}</Link>)}<Link href={'/finance/treasury?org='+org}>Tesorería y cartera</Link><Link href={'/finance/tax/obligations?org='+org}>Obligaciones fiscales</Link><Link href={'/finance/documents?org='+org}>Documentos comerciales</Link></nav></aside><main className="workspace"><header><div><small>{company.name} · {company.currency_code}</small><h1>Liquidaciones de productores</h1><p className="muted">Valorización comercial, comisiones, obligaciones y pagos</p></div><Link href={'/finance?org='+org}>Volver a finanzas</Link></header>
 {error?<section className="panel"><p role="alert" className="error">No se pudieron cargar los registros financieros. No se habilitarán operaciones con información incompleta.</p></section>:<>
 <FinancialHero eyebrow="PRODUCER SETTLEMENTS" title="El valor del campo, reconocido." description="Valorización de mercancía, comisiones, liquidaciones y pagos al productor." current={tab} steps={tabs.map(([id,label])=>({id,label,href:href(id)}))} stats={[{label:'Registros de la consulta',value:list.count},{label:'Fuentes consultadas',value:(candidates.data??[]).length,detail:'Hasta 500 fuentes recientes'}]} action={{href:'/finance/treasury?org='+org,label:'Abrir tesorería'}}/>
 <section className="panel"><h2>{tab==='valuations'?'Valoración de precios abiertos':tab==='terms'?'Condiciones económicas de consignación':'Nueva liquidación de mercancía'}</h2>
 {tab==='valuations'?<ValuationForm key={org} org={org} candidates={(candidates.data??[]) as Candidate[]}/>:tab==='terms'?<TermsForm key={org} org={org} candidates={(candidates.data??[]) as TermsCandidate[]} partyNames={names}/>:<ProducerSettlementForm key={org} org={org} sources={(candidates.data??[]) as Source[]} partyNames={names} today={today}/>}
 <small>Consulta de hasta 500 fuentes recientes; los importes son calculados y validados por el servidor.</small></section>
 <section className="panel"><h2>Historial y aprobación</h2><div className="companies"><Link className={status==='all'?'selected':''} href={href(tab)}>Todos</Link>{validStatuses.map(s=><Link className={status===s?'selected':''} key={s} href={href(tab,s)}>{statuses[s]}</Link>)}</div>
 {!records.length&&<p>No hay registros en este estado.</p>}
 {tab==='valuations'&&(records as Valuation[]).map(v=><details key={v.id} className="op-record"><summary>{v.purchase_line_id?'Compra':'Venta'} · {(v.purchase_line_id??v.sale_line_id??'').slice(0,8)} · {v.unit_price} por presentación · {statuses[v.status]}</summary><p>{v.reason}</p>{v.review_reason&&<p>Revisión: {v.review_reason}</p>}{v.status==='proposed'&&<Review org={org} id={v.id} prefix="valuation" own={user.id===v.created_by}/>}</details>)}
 {tab==='terms'&&(records as Terms[]).map(t=><details key={t.id} className="op-record"><summary>Orden {t.purchase_id.slice(0,8)} · {t.commission_kind==='percent'?t.commission_rate+'%':t.commission_kind==='per_unit'?t.commission_rate+' / '+t.commission_unit:'Sin comisión'} · {statuses[t.status]}</summary><p>{t.reason}</p>{t.review_reason&&<p>Revisión: {t.review_reason}</p>}{t.status==='proposed'&&<Review org={org} id={t.id} prefix="terms" own={user.id===t.created_by}/>}</details>)}
 {tab==='settlements'&&(records as Settlement[]).map(s=>{const b=balances.find(x=>x.settlement_id===s.id);return <details className="op-record nx-op-record" key={s.id}><FinancialSummary title={names[s.supplier_id]??s.supplier_id.slice(0,8)} subtitle={(s.reference??s.id.slice(0,8))+' · '+(modes[s.modality]??s.modality)} status={s.status} statusLabel={statuses[s.status]}/><div className="nx-op-record-body"><p>{s.business_date} · Orden {s.purchase_id.slice(0,8)}</p><MoneyCards currency={s.currency_code} items={[{label:'Bruto',value:s.gross_amount,detail:'Comisión: '+money(s.commission_amount,s.currency_code)},{label:'Neto',value:s.net_amount,detail:'Ajustes: '+money(s.adjustments_amount,s.currency_code)},{label:'Saldo por pagar',value:b?.amount_due,tone:'primary',detail:'Pagos: '+money(b?.cash_paid,s.currency_code)},{label:'Anticipos aplicados',value:b?.advances_applied,detail:'Deducciones fiscales: '+money(b?.fiscal_withheld,s.currency_code)}]}/>
 <section className="op-stop"><h3>Origen de la obligación</h3><NexusDataTable label="Detalle de liquidación"  scope="Líneas cargadas de esta liquidación." columns={[{"label":"Lote"},{"label":"Origen"},{"label":"Cantidad"},{"label":"Precio","numeric":true},{"label":"Bruto","numeric":true},{"label":"Comisión","numeric":true}]} rows={lines.filter(l=>l.settlement_id===s.id).map(l=>({id:l.id,search:[l.lot_id,l.source_kind==='receipt'?'Recepción':'Entrega aceptada',l.unit,l.released?'Liberada':''].join(' '),cells:[l.lot_id.slice(0,8),(l.source_kind==='receipt'?'Recepción':'Entrega aceptada')+(l.released?' (liberada)':''),l.quantity+' '+l.unit,money(l.unit_price,s.currency_code),money(l.gross_amount,s.currency_code),money(l.commission_amount,s.currency_code)]}))}/>{adjustments.filter(a=>a.settlement_id===s.id).map(a=><p key={a.id}>{a.concept} · {money(a.amount,s.currency_code)} · {a.reason}</p>)}</section>
 {s.review_reason&&<p>Revisión: {s.review_reason}</p>}{s.status==='draft'&&<Review org={org} id={s.id} prefix="producer" own={s.created_by===user.id}/>}
 {s.status==='approved'&&<section className="op-stop"><h3>Pagos realizados</h3>{Number(b?.amount_due??0)>0?<ProducerPaymentForm org={org} id={s.id} currency={s.currency_code} today={today} max={Number(b?.amount_due)}/>:<p className={b?.amount_due==null?"muted":"success"}>{b?.amount_due==null?"Saldo no disponible; consulta tesorería.":"Sin saldo pendiente."}</p>}{payments.filter(p=>p.settlement_id===s.id).map(p=><p key={p.id}>{p.business_date} · {p.external_reference} · {money(p.amount,s.currency_code)} · {p.method}</p>)}</section>}
 </div></details>})}
 <div className="op-buttons">{page>1&&<Link href={href(tab,status,page-1)}>Página anterior</Link>}<span>Página {page} · {list.count??0} registros</span>{page*pageSize<(list.count??0)&&<Link href={href(tab,status,page+1)}>Siguiente página</Link>}</div></section></>}</main></div>
}
function Review({org,id,prefix,own}:{org:string;id:string;prefix:string;own:boolean}){
 return <div className="op-grid"><div>{own&&<p className="muted">Otro usuario debe revisar este registro.</p>}<FinanceTransition org={org} id={id} action={prefix+'.approve'} label="Aprobar" disabled={own}/></div><FinanceTransition org={org} id={id} action={prefix+'.reject'} label="Rechazar con motivo" disabled={own} reason/></div>
}
