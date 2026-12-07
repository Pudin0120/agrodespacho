import Link from 'next/link'
import {EcosystemHero,ControlStatus,InspectionFacts,ComplianceBoundary} from '../../../features/design/nexus-ecosystem'
import {NexusDataTable} from '../../../features/design/nexus-data-table'
import {formatFinancialAmount} from '../../../features/finance/financial-model.mjs'
import {redirect} from 'next/navigation'
import {supabase} from '../../../lib/supabase'
import {LegacySettle,LegacyReissue} from '../../../features/admin/legacy-forms'
import '../../operations/operations.css'
export const dynamic='force-dynamic'
const fields='id,kind,party_id,external_reference,cutoff_date,original_date,due_date,amount,paid,amount_due,currency_code,accounting_status,voucher_id'
const states:Record<string,string>={draft:'Borrador contable',posted:'Contabilizado',rejected:'Comprobante rechazado',missing:'Sin comprobante'}
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const money=(v:number|string,c:string)=>new Intl.NumberFormat('es-CO',{style:'currency',currency:c,minimumFractionDigits:2}).format(Number(v))
type Position={id:string;kind:string;party_id:string;external_reference:string;cutoff_date:string;original_date:string;due_date:string;amount:number;paid:number;amount_due:number;currency_code:string;accounting_status:string;voucher_id:string|null}
export default async function Legacy({searchParams}:{searchParams:Promise<{org?:string;id?:string;kind?:string;filter?:string;page?:string}>}){
 const params=await searchParams,client=await supabase(),{data:{user}}=await client.auth.getUser()
 if(!user)redirect('/')
 const {data:members,error:memberError}=await client.from('memberships').select('organization_id,role').eq('user_id',user.id).eq('active',true).in('role',['owner','admin','accountant'])
 if(memberError)return <main className="workspace"><p role="alert">No se pudo comprobar el acceso.</p></main>
 const member=members?.find(m=>m.organization_id===params.org)||(!params.org?members?.[0]:undefined)
 if(!member)redirect('/')
 const org=member.organization_id,kind=params.kind==='payable'?'payable':'receivable',filter=params.filter==='all'||params.filter==='paid'?params.filter:'due',id=params.id&&uuid.test(params.id)?params.id:''
 const n=Number(params.page),page=Number.isSafeInteger(n)&&n>0?Math.min(n,10000):1,size=25
 const href=(k=kind,f=filter,p=1,detail='')=>'/finance/legacy?'+new URLSearchParams({org,kind:k,filter:f,page:String(p),...(detail?{id:detail}:{})})
 let q=client.from('legacy_position_balances').select(fields,{count:'exact'}).eq('organization_id',org).eq('kind',kind)
 if(filter==='due')q=q.gt('amount_due',0)
 if(filter==='paid')q=q.eq('amount_due',0)
 const [company,rows,selected,accounts]=await Promise.all([
 client.from('organizations').select('timezone').eq('id',org).single(),
 q.order('due_date').order('id').range((page-1)*size,page*size-1),
 id?client.from('legacy_position_balances').select(fields).eq('organization_id',org).eq('id',id).maybeSingle():Promise.resolve({data:null,error:null}),
 client.from('cash_accounts').select('id,name,currency_code').eq('organization_id',org).eq('active',true).order('name').limit(1000)
 ])
 const j=selected.data as Position|null,items=(rows.data??[]) as Position[],ids=Array.from(new Set([...items.map(r=>r.party_id),...(j?[j.party_id]:[])]))
 const [parties,history,maps]=await Promise.all([
 ids.length?client.from('parties').select('id,display_name').eq('organization_id',org).in('id',ids):Promise.resolve({data:[],error:null}),
 j?client.from('legacy_settlement_status').select('id,treasury_event_id,amount,business_date,external_reference,accounting_status,voucher_id').eq('organization_id',org).eq('position_id',j.id).order('business_date',{ascending:false}).order('id').limit(100):Promise.resolve({data:[],error:null}),
 client.from('ledger_cash_maps').select('cash_account_id').eq('organization_id',org).limit(1000)
 ])
 const names=new Map((parties.data??[]).map(r=>[r.id,r.display_name])),mapped=new Set((maps.data??[]).map(r=>r.cash_account_id))
 const failed=[company,rows,selected,accounts,parties,history,maps].some(r=>r.error)||!company.data,count=rows.count??0
 const today=new Intl.DateTimeFormat('en-CA',{timeZone:company.data?.timezone??'America/Bogota',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date())
 const ledger='/finance/ledger?'+new URLSearchParams({org})
 return <div className="shell"><aside><span className="brand">AGRODESPACHO</span><small>SUBMAYOR HISTÓRICO</small><nav><Link href={'/finance/treasury?'+new URLSearchParams({org})}>Tesorería</Link><Link href={'/admin/opening?'+new URLSearchParams({org})}>Cortes de apertura</Link><Link href={href('receivable','due')}>Cartera histórica</Link><Link href={href('payable','due')}>Obligaciones históricas</Link><Link href={ledger}>Contabilidad</Link></nav></aside><main className="workspace"><header><div><h1>{kind==='receivable'?'Cartera histórica':'Obligaciones históricas'}</h1><p>Saldos migrados, cobros y pagos vinculados al libro contable.</p></div><Link href={href(kind,filter,page,id)}>Actualizar</Link></header>
 <section className="panel"><p>Los saldos históricos son independientes de ventas, compras y liquidaciones nuevas. Los movimientos de cobro y pago se reflejan en tesorería; su comprobante requiere revisión contable. No se realizan transferencias bancarias.</p><nav className="op-buttons">{[['due','Pendientes'],['paid','Liquidados'],['all','Todos']].map(([k,v])=><Link key={k} href={href(kind,k)} aria-current={k===filter?'page':undefined}>{v}</Link>)}</nav></section>
 {failed?<section className="panel"><p role="alert">No se pudo comprobar la información. Operaciones deshabilitadas.</p></section>:<>
 <EcosystemHero area="fiscal" eyebrow="LEGACY SUBLEDGER" title="Los saldos históricos conservan su trazabilidad." description="Cobros y pagos de partidas migradas, separados de operaciones nuevas." metrics={[{label:'Partidas del filtro',value:count},{label:'Vencidas en página',value:items.filter(r=>Number(r.amount_due)>0&&r.due_date<today).length},{label:'Tipo',value:kind==='receivable'?'Cartera':'Obligaciones'}]} action={{href:ledger,label:'Contabilidad'}}/><section className="panel"><h2>Partidas ({count})</h2><NexusDataTable label="Partidas históricas" scope="Página actual; cada partida conserva su moneda." columns={[{label:'Referencia'},{label:'Tercero'},{label:'Vencimiento'},{label:'Saldo original',numeric:true},{label:'Liquidado',numeric:true},{label:'Pendiente',numeric:true},{label:'Contabilidad'},{label:'Detalle'}]} rows={items.map(r=>({id:r.id,search:[r.external_reference,names.get(r.party_id)??r.party_id,r.due_date,states[r.accounting_status],r.currency_code,Number(r.amount_due)>0&&r.due_date<today?'Vencido':''].join(' '),cells:[r.external_reference,names.get(r.party_id)??r.party_id,<>{r.due_date}{Number(r.amount_due)>0&&r.due_date<today&&<p><ControlStatus label="Vencido" tone="warning"/></p>}</>,formatFinancialAmount(r.amount,r.currency_code),formatFinancialAmount(r.paid,r.currency_code),formatFinancialAmount(r.amount_due,r.currency_code),<ControlStatus label={states[r.accounting_status]??r.accounting_status} tone={r.accounting_status==='posted'?'success':'neutral'}/>,<Link href={href(kind,filter,page,r.id)}>Consultar</Link>]}))}/>{!items.length&&<p>No hay partidas en esta consulta.</p>}<div className="op-buttons">{page>1&&<Link href={href(kind,filter,page-1)}>Anterior</Link>}<span>Página {page}</span>{page*size<count&&<Link href={href(kind,filter,page+1)}>Siguiente</Link>}</div></section>
 {j&&<section className="panel" key={j.id+':'+j.amount_due+':'+j.accounting_status}><h2>{j.external_reference} · {names.get(j.party_id)??j.party_id}</h2><p>{j.kind==='receivable'?'Cuenta por cobrar':'Cuenta por pagar'} · Fecha original {j.original_date} · Corte {j.cutoff_date} · Vencimiento {j.due_date}</p><InspectionFacts items={[{label:'Original',value:formatFinancialAmount(j.amount,j.currency_code)},{label:'Liquidado',value:formatFinancialAmount(j.paid,j.currency_code)},{label:'Pendiente',value:formatFinancialAmount(j.amount_due,j.currency_code)}]}/><p>Apertura: {states[j.accounting_status]} · {j.voucher_id&&<code>{j.voucher_id}</code>} · <Link href={ledger}>Consultar contabilidad</Link></p>
 {j.accounting_status==='rejected'&&<LegacyReissue org={org} sourceKind="legacy_opening" sourceId={j.id}/>}
 {j.accounting_status==='posted'&&Number(j.amount_due)>0&&<LegacySettle org={org} id={j.id} kind={j.kind} cutoff={j.cutoff_date} today={today} accounts={(accounts.data??[]).filter(a=>a.currency_code===j.currency_code&&mapped.has(a.id))}/>}
 {j.accounting_status!=='posted'&&<p>La apertura debe estar contabilizada antes de registrar cobros o pagos.</p>}
 <h3>Liquidaciones registradas (últimas 100)</h3>{(history.data??[]).map(s=><div className="op-record" key={s.id}><strong>{s.external_reference} · {money(s.amount,j.currency_code)}</strong><p>{s.business_date} · {states[s.accounting_status]} · Movimiento <code>{s.treasury_event_id}</code></p>{s.accounting_status==='rejected'&&<LegacyReissue org={org} sourceKind="treasury" sourceId={s.treasury_event_id}/>}</div>)}
 {!(history.data??[]).length&&<p>Sin liquidaciones registradas.</p>}</section>}
 </>}
 </main></div>
}
