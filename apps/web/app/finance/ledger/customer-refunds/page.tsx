import Link from 'next/link'
import {EcosystemHero,ControlStatus,InspectionFacts,ComplianceBoundary} from '../../../../features/design/nexus-ecosystem'
import {NexusDataTable} from '../../../../features/design/nexus-data-table'
import {formatFinancialAmount} from '../../../../features/finance/financial-model.mjs'
import {redirect} from 'next/navigation'
import {supabase} from '../../../../lib/supabase'
import {RefundPayment,RefundReview} from '../../../../features/ledger/customer-refund-forms'
import '../../../operations/operations.css'
export const dynamic='force-dynamic'
const money=(x:number|string)=>new Intl.NumberFormat('es-CO',{style:'currency',currency:'COP',minimumFractionDigits:2,maximumFractionDigits:2}).format(Number(x))
const labels:Record<string,string>={draft:'Pendiente de revisión',approved:'Registrada y contabilizada',rejected:'Rechazada'}
export default async function Refunds({searchParams}:{searchParams:Promise<{org?:string;page?:string;tab?:string}>}){
 const p=await searchParams,client=await supabase(),{data:{user}}=await client.auth.getUser()
 if(!user)redirect('/')
 const members=await client.from('memberships').select('organization_id,role').eq('user_id',user.id).eq('active',true).in('role',['owner','admin','accountant'])
 if(members.error)return <main className="workspace"><p role="alert">No se pudieron verificar permisos.</p></main>
 const member=members.data?.find(m=>m.organization_id===p.org)||(!p.org?members.data?.[0]:undefined)
 if(!member)redirect('/')
 const org=member.organization_id,tab=p.tab==='history'?'history':'pending',n=Number(p.page),page=Number.isSafeInteger(n)&&n>0?Math.min(n,10000):1,size=25
 const href=(t=tab,pg=1)=>'/finance/ledger/customer-refunds?'+new URLSearchParams({org,tab:t,page:String(pg)})
 const empty={data:[],error:null,count:0}
 const [company,positions,history,cash,maps,rule]=await Promise.all([
 client.from('organizations').select('timezone,currency_code').eq('id',org).single(),
 tab==='pending'?client.from('customer_refund_balances').select('*',{count:'exact'}).eq('organization_id',org).gt('amount_due',0).order('business_date').order('posting_id').range((page-1)*size,page*size-1):empty,
 tab==='history'?client.from('customer_refund_review_queue').select('*',{count:'exact'}).eq('organization_id',org).order('created_at',{ascending:false}).order('id').range((page-1)*size,page*size-1):empty,
 client.from('cash_account_balances').select('account_id,name,balance').eq('organization_id',org).eq('currency_code','COP').order('name').limit(500),
 client.from('ledger_cash_maps').select('cash_account_id').eq('organization_id',org).limit(500),
 client.from('ledger_rules').select('account_id').eq('organization_id',org).eq('purpose','customer_refund_ap').maybeSingle()
 ])
 const parties=[...new Set<string>([...(positions.data??[]),...(history.data??[])].map(x=>x.customer_id))]
 const namesQ=parties.length?await client.from('parties').select('id,display_name').eq('organization_id',org).in('id',parties):empty
 const names=Object.fromEntries((namesQ.data??[]).map(x=>[x.id,x.display_name]))
 const accounts=(cash.data??[]).filter(a=>(maps.data??[]).some(m=>m.cash_account_id===a.account_id)).map(a=>({id:a.account_id,name:a.name,balance:a.balance}))
 const failed=[company,positions,history,cash,maps,rule,namesQ].some(q=>q.error)||!company.data
 const parts=company.data?new Intl.DateTimeFormat('en-CA',{timeZone:company.data.timezone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()):[],today=['year','month','day'].map(k=>parts.find(x=>x.type===k)?.value).join('-')
 const count=(tab==='pending'?positions.count:history.count)??0
 return <div className="shell"><aside><span className="brand">AGRODESPACHO</span><small>DEVOLUCIONES A CLIENTES</small><nav><Link href={href('pending')}>Obligaciones pendientes</Link><Link href={href('history')}>Registros y revisión</Link><Link href={'/finance/ledger/sales-tax?org='+org}>Notas fiscales y contabilidad</Link><Link href={'/finance/liquidity?org='+org}>Programación y liquidez</Link><Link href={'/finance/treasury?org='+org}>Tesorería</Link></nav></aside><main className="workspace"><header><div><h1>Devoluciones monetarias a clientes</h1><p>Pasivos derivados de notas crédito contabilizadas.</p></div><Link href={href(tab,page)}>Actualizar</Link></header>
 {failed?<section className="panel"><p role="alert">No se pudo consultar la información. Operaciones deshabilitadas.</p></section>:<>
 <EcosystemHero area="fiscal" eyebrow="CUSTOMER REFUNDS" title="Devoluciones con soporte y revisión." description="Obligaciones reconocidas por notas crédito. El registro no ejecuta transferencias." metrics={[{label:'Registros de la consulta',value:count},{label:'Vista',value:tab==='pending'?'Pendientes':'Historial'},{label:'Cuenta contable',value:rule.data?'Configurada':'Pendiente'}]} action={{href:'/finance/treasury?org='+org,label:'Tesorería'}}/><section className="panel"><p>El importe que excede la cartera pendiente se reconoce como obligación, no como saldo negativo. La devolución se registra contra una cuenta de tesorería vinculada al mayor, después de revisar el pago realizado. No se efectúan transferencias ni se modifica inventario. Los borradores reservan el importe de la obligación, no el dinero de la cuenta.</p>{!rule.data&&<p role="alert">Configura la cuenta de devoluciones pendientes a clientes.</p>}</section>
 <section className="panel"><h2>{tab==='pending'?'Devoluciones pendientes':'Historial y revisión'} ({count})</h2>
 {tab==='pending'&&(positions.data??[]).map(r=><details className="op-record" key={r.posting_id}><summary>{r.internal_reference} · {names[r.customer_id]??r.customer_id.slice(0,8)} · Pendiente {money(r.amount_due)}</summary><InspectionFacts items={[{label:'Obligación reconocida',value:formatFinancialAmount(r.refund_amount,'COP')},{label:'Devuelto',value:formatFinancialAmount(r.paid,'COP')},{label:'En revisión',value:formatFinancialAmount(r.pending_amount,'COP')},{label:'Pendiente',value:formatFinancialAmount(r.amount_due,'COP')}]}/><p>Fecha del ajuste: {r.business_date}</p>{Number(r.amount_due)>Number(r.pending_amount)&&<RefundPayment org={org} posting={r.posting_id} accounts={accounts} available={Math.round((Number(r.amount_due)-Number(r.pending_amount))*100)/100} date={r.business_date} today={today}/>}<Link href={href('history')}>Consultar revisión de pagos</Link></details>)}
 {tab==='history'&&(history.data??[]).map(r=><details className="op-record" key={r.id+':'+r.status}><summary>{r.internal_reference} · {names[r.customer_id]??r.customer_id.slice(0,8)} · {money(r.amount)} · {labels[r.status]}</summary><ControlStatus label={labels[r.status]??r.status} tone={r.status==='approved'?'success':r.status==='rejected'?'danger':'warning'}/><p>{r.business_date} · Referencia {r.external_reference} · Soporte {r.evidence_reference}</p><p>Cuenta {accounts.find(a=>a.id===r.account_id)?.name??r.account_id.slice(0,8)} · Saldo actual de obligación {money(r.amount_due)}</p>{r.review_note&&<p>Revisión: {r.review_note}</p>}{r.status==='draft'&&(r.created_by===user.id?<p>Requiere otro usuario financiero.</p>:<div className="op-grid"><RefundReview org={org} id={r.id} decision="approved"/><RefundReview org={org} id={r.id} decision="rejected"/></div>)}</details>)}
 {!count&&<p>Sin registros.</p>}<div className="op-buttons">{page>1&&<Link href={href(tab,page-1)}>Anterior</Link>}<span>Página {page}</span>{page*size<count&&<Link href={href(tab,page+1)}>Siguiente</Link>}</div></section></>}
 </main></div>
}
