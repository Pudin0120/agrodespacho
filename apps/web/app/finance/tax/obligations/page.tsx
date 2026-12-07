import Link from 'next/link'
import {NexusDataTable} from '../../../../features/design/nexus-data-table'
import {redirect} from 'next/navigation'
import {supabase} from '../../../../lib/supabase'
import {FinanceTransition} from '../../../../features/finance/forms'
import {SourceVoucher} from '../../../../features/ledger/forms'
import {DeductionForm,RemittanceForm,type Candidate,type FiscalBalance} from '../../../../features/tax/obligation-forms'
import {FinancialHero,FinancialSummary,MoneyCards,FinancialStatus} from '../../../../features/finance/nexus-finance'
import '../../../operations/operations.css'
export const dynamic='force-dynamic'
const tabs=[['candidates','Deducciones elegibles'],['obligations','Obligaciones y pagos'],['posting','Contabilización pendiente'],['summary','Consolidado de obligaciones']] as const
const tables={candidates:'fiscal_deduction_candidates',obligations:'fiscal_obligation_balances',posting:'fiscal_posting_queue',summary:'fiscal_monthly_liabilities'}
const labels:Record<string,string>={income_withholding:'Retención en renta',ica_withholding:'ReteICA',potato_levy:'Cuota de fomento de papa'}
const readiness:Record<string,string>={ready:'Listo para proponer',manual_adjustments:'Requiere conciliación de ajustes manuales',insufficient_payable:'Saldo insuficiente del productor',producer_not_posted:'Liquidación aún no contabilizada'}
const states:Record<string,string>={draft:'Por aprobar',approved:'Aprobada',rejected:'Rechazada'}
const money=(n:number|null|undefined)=>n==null?'—':new Intl.NumberFormat('es-CO',{style:'currency',currency:'COP',minimumFractionDigits:2}).format(n)
type Review={id:string;created_by:string;evidence_reference:string;review_note:string|null}
type Posting={obligation_id:string;tax_kind:string;jurisdiction:string;business_date:string;amount:number;authority_party_id:string}
type Summary={month_start:string;tax_kind:string;jurisdiction:string;authority_party_id:string;draft_count:number;unposted_count:number;recognized_amount:number;remitted_amount:number;outstanding_amount:number}
export default async function FiscalObligations({searchParams}:{searchParams:Promise<{org?:string;tab?:string;page?:string}>}){
 const params=await searchParams,client=await supabase(),{data:{user}}=await client.auth.getUser()
 if(!user)redirect('/')
 const userId=user.id
 const {data:members,error:membershipError}=await client.from('memberships').select('organization_id,role').eq('user_id',userId).eq('active',true).in('role',['owner','admin','accountant'])
 const member=members?.find(m=>m.organization_id===params.org)||(!params.org?members?.[0]:undefined)
 if(membershipError)return <main className="workspace"><p role="alert">No se pudieron verificar los permisos.</p><Link href="/">Volver</Link></main>
 if(!member)redirect('/')
 const org=member.organization_id,tab=tabs.find(t=>t[0]===params.tab)?.[0]??'obligations',page=Math.max(1,Math.min(10000,Number.isSafeInteger(Number(params.page))?Number(params.page):1)),size=25
 const href=(t:string,p=1)=>'/finance/tax/obligations?org='+encodeURIComponent(org)+'&tab='+t+'&page='+p
 const empty=Promise.resolve({data:[],error:null})
 const [company,rowsQ,partiesQ,accountsQ,mapsQ]=await Promise.all([
 client.from('organizations').select('name,timezone,currency_code').eq('id',org).single(),
 client.from(tables[tab]).select('*',{count:'exact'}).eq('organization_id',org).order(tab==='summary'?'month_start':'business_date',{ascending:false}).order(tab==='summary'?'authority_party_id':tab==='candidates'?'assessment_id':'obligation_id').range((page-1)*size,page*size-1),
 client.from('parties').select('id,display_name,person_type,active').eq('organization_id',org).order('display_name').limit(1000),
 tab==='obligations'?client.from('cash_accounts').select('id,name').eq('organization_id',org).eq('active',true).eq('currency_code','COP').limit(500):empty,
 tab==='obligations'?client.from('ledger_cash_maps').select('cash_account_id').eq('organization_id',org).limit(500):empty
 ])
 const rows=rowsQ.data??[],ids=tab==='obligations'?(rows as FiscalBalance[]).map(r=>r.obligation_id):[]
 const reviewQ=ids.length?await client.from('fiscal_obligations').select('id,created_by,evidence_reference,review_note').eq('organization_id',org).in('id',ids):{data:[],error:null}
 const reviews=(reviewQ.data??[]) as Review[]
 const names=Object.fromEntries((partiesQ.data??[]).map(p=>[p.id,p.display_name]))
 const authorities=(partiesQ.data??[]).filter(p=>p.active&&p.person_type==='legal').map(p=>({value:p.id,label:p.display_name}))
 const accounts=(accountsQ.data??[]).filter(a=>(mapsQ.data??[]).some(m=>m.cash_account_id===a.id)).map(a=>({value:a.id,label:a.name}))
 const parts=company.data?new Intl.DateTimeFormat('en-CA',{timeZone:company.data.timezone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()):[]
 const today=['year','month','day'].map(k=>parts.find(p=>p.type===k)?.value).join('-')
 const error=[company,rowsQ,partiesQ,accountsQ,mapsQ,reviewQ].some(q=>q.error)
 return <div className="shell"><aside><span className="brand">AGRODESPACHO</span><small>OBLIGACIONES FISCALES</small><nav><Link href={'/finance/tax?org='+org}>Evaluaciones tributarias</Link><Link href={'/finance/ledger?org='+org+'&tab=settings'}>Parametrización contable</Link><Link href={'/finance/treasury?org='+org}>Tesorería</Link>{tabs.map(([k,l])=><Link key={k} aria-current={k===tab?'page':undefined} href={href(k)}>{l}</Link>)}</nav></aside><main className="workspace"><header><div><small>{company.data?.name}</small><h1>{tabs.find(t=>t[0]===tab)?.[1]}</h1><p className="muted">Retenciones y contribuciones revisadas · Deducción y recaudo registrado</p></div><Link href={'/finance/tax?org='+org}>Volver a gestión fiscal</Link></header>
 {error?<section className="panel"><p role="alert">No se pudieron consultar los registros fiscales. Operaciones deshabilitadas.</p></section>:company.data?.currency_code!=='COP'?<section className="panel"><p>El módulo requiere moneda COP.</p></section>:<>
 <FinancialHero eyebrow="FISCAL CONTROL" title="Obligaciones visibles. Soportes trazables." description="Deducciones, pagos registrados y contabilización interna en COP. Verifica externamente las fechas y autoridades." current={tab} steps={tabs.map(([id,label])=>({id,label,href:href(id)}))} stats={[{label:'Registros de la consulta',value:rowsQ.count},{label:'Registros cargados',value:rows.length,detail:'Página actual'}]} action={{href:'/finance/ledger?'+new URLSearchParams({org,tab:'sources'}),label:'Consultar contabilización'}}/>
 <section className="panel"><p className="muted">Alcance inicial: compras directas sin ajustes manuales previos. Las fechas y entidades recaudadoras deben verificarse externamente. No se envían pagos ni declaraciones desde este módulo.</p>{!rows.length&&<p>No hay registros en esta consulta.</p>}
 {tab==='candidates'&&(rows as Candidate[]).map(r=><details className="op-record" key={r.assessment_id}><summary>{labels[r.tax_kind]} · {names[r.supplier_id]??r.supplier_id.slice(0,8)} · {money(r.amount)} · {readiness[r.readiness]}</summary><p>Fecha de evaluación {r.business_date} · Jurisdicción {r.jurisdiction} · Saldo productor {money(r.producer_due)}</p>{r.readiness==='ready'&&<DeductionForm org={org} candidate={r} authorities={authorities} today={today}/>}</details>)}
 {tab==='obligations'&&(rows as FiscalBalance[]).map(r=>{const review=reviews.find(x=>x.id===r.obligation_id);return <details className="op-record nx-op-record" key={r.obligation_id}><FinancialSummary title={labels[r.tax_kind]??r.tax_kind} subtitle={(names[r.authority_party_id]??r.authority_party_id.slice(0,8))+' · Vence '+r.due_date} status={r.status} statusLabel={states[r.status]}/><div className="nx-op-record-body"><MoneyCards currency="COP" items={[{label:'Obligación reconocida',value:r.amount},{label:'Pagado',value:r.remitted},{label:'Saldo pendiente',value:r.amount_due,tone:'primary'}]}/><FinancialStatus status={r.posted?'posted':'pending'} label={r.posted?'Contabilizada':'Sin contabilizar'}/><p>Reconocido {r.business_date} · Vence {r.due_date} · {r.jurisdiction}</p><p>Pagado {money(r.remitted)} · Pendiente {money(r.amount_due)} · {r.posted?'Contabilizada':'Sin contabilizar'} {r.status==='approved'&&Number(r.amount_due??0)>0&&r.due_date<today?' · Vencida':''}</p><p>Soporte {review?.evidence_reference??'—'}</p>{review?.review_note&&<p>{review.review_note}</p>}{r.status==='draft'&&review&&<div className="op-grid"><FinanceTransition org={org} id={r.obligation_id} action="fiscal.approve" label="Aprobar deducción" disabled={review.created_by===userId}/><FinanceTransition org={org} id={r.obligation_id} action="fiscal.reject" label="Rechazar" reason disabled={review.created_by===userId}/></div>}{r.status==='approved'&&r.posted&&Number(r.amount_due??0)>0&&<RemittanceForm org={org} obligation={r} accounts={accounts} today={today}/>}</div></details>})}
 {tab==='posting'&&(rows as Posting[]).map(r=><details className="op-record" key={r.obligation_id}><summary>{r.business_date} · {labels[r.tax_kind]} · {money(r.amount)}</summary><p>Entidad {names[r.authority_party_id]??r.authority_party_id.slice(0,8)} · {r.jurisdiction}</p><SourceVoucher org={org} sourceKind="fiscal_obligation" sourceId={r.obligation_id}/><p className="muted">Aprueba el borrador en Contabilidad general. Los pagos registrados aparecen en la cola de tesorería contable.</p></details>)}
 {tab==='summary'&&<><NexusDataTable label="Obligaciones por mes de origen"  scope="Página actual; el saldo corresponde al estado actual de las obligaciones." columns={[{"label":"Mes de origen"},{"label":"Concepto"},{"label":"Entidad"},{"label":"Jurisdicción"},{"label":"Por aprobar","numeric":true},{"label":"Sin contabilizar","numeric":true},{"label":"Reconocido","numeric":true},{"label":"Pagado acumulado","numeric":true},{"label":"Saldo actual","numeric":true}]} rows={(rows as Summary[]).map(r=>({id:r.month_start+r.tax_kind+r.jurisdiction+r.authority_party_id,search:[r.month_start,labels[r.tax_kind],names[r.authority_party_id],r.jurisdiction].join(' '),cells:[r.month_start.slice(0,7),labels[r.tax_kind],names[r.authority_party_id]??r.authority_party_id.slice(0,8),r.jurisdiction,r.draft_count,r.unposted_count,money(r.recognized_amount),money(r.remitted_amount),money(r.outstanding_amount)]}))}/><p className="muted">Agrupa por mes de reconocimiento; los pagos y saldos son acumulados actuales, no saldos históricos de cierre ni declaraciones oficiales.</p></>}
 </section><section className="panel"><div className="op-buttons">{page>1&&<Link href={href(tab,page-1)}>Anterior</Link>}<span>Página {page} · {rowsQ.count??0} registros</span>{page*size<(rowsQ.count??0)&&<Link href={href(tab,page+1)}>Siguiente</Link>}</div></section></>}</main></div>
}
