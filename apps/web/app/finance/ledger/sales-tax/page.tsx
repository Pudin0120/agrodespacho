import Link from 'next/link'
import {redirect} from 'next/navigation'
import {supabase} from '../../../../lib/supabase'
import {FinanceTransition} from '../../../../features/finance/forms'
import {SalesTaxPrepare} from '../../../../features/ledger/sales-tax-forms'
import '../../../operations/operations.css'
export const dynamic='force-dynamic'
const money=(x:number|string|null|undefined)=>x==null?'—':new Intl.NumberFormat('es-CO',{style:'currency',currency:'COP',minimumFractionDigits:2,maximumFractionDigits:2}).format(Number(x))
const labels:Record<string,string>={vat_reclassification:'Reclasificación IVA',credit:'Disminución de cartera',debit:'Aumento de cartera',draft:'Comprobante pendiente',posted:'Contabilizado',rejected:'Rechazado',unsupported_origin:'Origen no admitido',original_unposted:'Falta contabilizar venta original',period_unavailable:'Período no disponible',refund_required:'Requiere reconocer devolución',review_required:'Requiere revisión contable'}
export default async function SalesTax({searchParams}:{searchParams:Promise<{org?:string;page?:string;tab?:string}>}){
 const p=await searchParams,client=await supabase(),{data:{user}}=await client.auth.getUser()
 if(!user)redirect('/')
 const members=await client.from('memberships').select('organization_id,role').eq('user_id',user.id).eq('active',true).in('role',['owner','admin','accountant'])
 if(members.error)return <main className="workspace"><p role="alert">No se pudieron verificar permisos.</p></main>
 const member=members.data?.find(m=>m.organization_id===p.org)||(!p.org?members.data?.[0]:undefined)
 if(!member)redirect('/')
 const org=member.organization_id,tab=p.tab==='history'?'history':'candidates',n=Number(p.page),page=Number.isSafeInteger(n)&&n>0?Math.min(n,10000):1,size=25
 const href=(t=tab,pg=1)=>'/finance/ledger/sales-tax?'+new URLSearchParams({org,tab:t,page:String(pg)})
 const empty=Promise.resolve({data:[],error:null,count:0})
 const [candidates,history,months,rule]=await Promise.all([
 tab==='candidates'?client.from('sales_tax_posting_candidates').select('*',{count:'exact'}).eq('organization_id',org).order('document_date',{ascending:false}).order('calculation_id').range((page-1)*size,page*size-1):empty,
 tab==='history'?client.from('sales_tax_posting_status').select('*',{count:'exact'}).eq('organization_id',org).order('created_at',{ascending:false}).order('id').range((page-1)*size,page*size-1):empty,
 client.from('sales_vat_monthly').select('*').eq('organization_id',org).order('month_start',{ascending:false}).limit(24),
 client.from('ledger_rules').select('account_id').eq('organization_id',org).eq('purpose','sales_vat_ap').maybeSingle()
 ])
 const failed=[candidates,history,months,rule].some(q=>q.error),count=(tab==='candidates'?candidates.count:history.count)??0
 return <div className="shell"><aside><span className="brand">AGRODESPACHO</span><small>INTEGRACIÓN FISCAL CONTABLE</small><nav><Link href={href('candidates')}>Documentos revisados</Link><Link href={href('history')}>Historial contable</Link><Link href={'/finance/ledger?org='+org}>Contabilidad general y reglas</Link><Link href={'/finance/ledger/customer-refunds?org='+org}>Devoluciones a clientes</Link><Link href={'/finance/documents/fiscal?org='+org}>Desglose fiscal</Link><Link href={'/finance/treasury?org='+org+'&tab=receivables'}>Cartera de clientes</Link><Link href={'/finance/ledger/closing?org='+org+'&tab=auxiliary'}>Conciliación de auxiliares</Link></nav></aside><main className="workspace"><header><div><h1>IVA generado y ajustes de ventas</h1><p>Reconocimiento contable con soporte y revisión independiente.</p></div><Link href={href(tab,page)}>Actualizar</Link></header>
 {failed?<section className="panel"><p role="alert">No se pudo consultar el estado. Operaciones deshabilitadas.</p></section>:<>
 <section className="panel"><p>El sistema conserva el ingreso y la cartera originales como evidencia; los comprobantes posteriores registran sus efectos. Solo se admiten ventas propias, notas monetarias con efecto fiscal confirmado y créditos que pueden originar una obligación de devolución con confirmación explícita. El saldo de IVA generado no equivale a una declaración de IVA ni a un pago tributario. No incluye IVA descontable.</p>{!rule.data&&<p role="alert">Configura la cuenta de pasivo IVA generado por pagar en Contabilidad general antes de contabilizar importes de IVA.</p>}<h2>Movimientos fiscales contabilizados por mes (últimos 24 períodos)</h2><div className="table-wrap"><table><thead><tr><th>Mes</th><th>Ajuste cartera</th><th>Ajuste ingresos</th><th>IVA generado neto de notas</th><th>Pasivo por devoluciones creado</th><th>Comprobantes</th></tr></thead><tbody>{(months.data??[]).map(r=><tr key={r.month_start}><td>{r.month_start.slice(0,7)}</td><td>{money(r.receivable_delta)}</td><td>{money(r.income_delta)}</td><td>{money(r.generated_vat_delta)}</td><td>{money(r.refund_liability_created)}</td><td>{r.posted_count}</td></tr>)}</tbody></table></div></section>
 <section className="panel"><h2>{tab==='candidates'?'Documentos con cálculo aprobado':'Historial de comprobantes'} ({count})</h2>{tab==='candidates'&&(candidates.data??[]).map(r=><details className="op-record" key={r.calculation_id+':'+r.readiness}><summary>{r.internal_reference} · {labels[r.effect]} · {labels[r.readiness]}</summary><p>{r.document_date} · Total {money(r.commercial_total)} · Base {money(r.net_amount)} · IVA {money(r.vat_amount)} · Saldo {money(r.amount_due)}</p>{['review_required','refund_required'].includes(r.readiness)&&<SalesTaxPrepare org={org} calculation={r.calculation_id} effect={r.effect}/>}<Link href={href('history')}>Consultar comprobantes y revisión</Link></details>)}
 {tab==='history'&&(history.data??[]).map(r=><details className="op-record" key={r.id+':'+r.status}><summary>{r.internal_reference} · {labels[r.effect]} · {labels[r.status]}</summary><p>Fecha {r.business_date} · Comprobante {r.voucher_no??'Sin numerar'} · Saldo actual {money(r.amount_due)}</p><p>Cartera {money(r.gross_delta)} · Ingreso {money(r.net_delta)} · IVA {money(r.vat_delta)}</p><p>Soporte {r.evidence_reference} · Motivo {r.reason}</p>{r.status==='draft'&&(r.created_by===user.id?<p>Otro usuario financiero debe revisar este comprobante.</p>:<div className="op-grid"><FinanceTransition org={org} action="ledger.post" id={r.voucher_id} label="Contabilizar ajuste"/><FinanceTransition org={org} action="ledger.reject" id={r.voucher_id} label="Rechazar comprobante" reason/></div>)}</details>)}
 {!count&&<p>Sin documentos para esta consulta.</p>}<div className="op-buttons">{page>1&&<Link href={href(tab,page-1)}>Anterior</Link>}<span>Página {page}</span>{page*size<count&&<Link href={href(tab,page+1)}>Siguiente</Link>}</div></section></>}
 </main></div>
}
