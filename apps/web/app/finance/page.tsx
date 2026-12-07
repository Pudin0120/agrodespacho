import Link from 'next/link'
import {NexusDataTable} from '../../features/design/nexus-data-table'
import {redirect} from 'next/navigation'
import {supabase} from '../../lib/supabase'
import {AgreementForm,FinanceTransition,CalculateForm,CashForm} from '../../features/finance/forms'
import type {Contract,Balance,Trip,Stop,Beneficiary,VehicleOwner,CashEntry,Adjustment} from '../../features/finance/types'
import {FinancialHero,FinancialSummary,MoneyCards} from '../../features/finance/nexus-finance'
import '../operations/operations.css'
export const dynamic='force-dynamic'
const statuses:Record<string,string>={draft:'Borrador',authorized:'Autorizado',settlement_draft:'Liquidación por aprobar',settled:'Liquidación aprobada',cancelled:'Cancelado'}
const units:Record<string,string>={trip:'viaje',bag:'bulto',crate:'canastilla',unit:'unidad',kg:'kg',tonne:'tonelada'}
const bases:Record<string,string>={shipped:'Despachado',accepted:'Aceptado',presented:'Aceptado + rechazado'}
const kinds:Record<string,string>={advance:'Anticipo',payment:'Pago',refund:'Reintegro'}
const concepts:Record<string,string>={loading:'Cargue',toll:'Peaje',waiting:'Espera',extra_service:'Servicio adicional',discount:'Descuento',damage:'Daño',other:'Otro'}
function money(v:number|null|undefined,currency:string){return v==null?'—':new Intl.NumberFormat('es-CO',{style:'currency',currency,minimumFractionDigits:2,maximumFractionDigits:2}).format(v)}
export default async function FinancePage({searchParams}:{searchParams:Promise<{org?:string;status?:string}>}){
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
 const parts=new Intl.DateTimeFormat('en-CA',{timeZone:company.timezone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date())
 const today=['year','month','day'].map(k=>parts.find(p=>p.type===k)?.value).join('-')
 const status=params.status&&Object.hasOwn(statuses,params.status)?params.status:'all'
 let query=client.from('transport_contracts').select('id,dispatch_id,stop_id,beneficiary_id,kind,currency_code,rate_unit,quantity_basis,unit_rate,estimated_quantity,estimated_amount,status,created_by,calculated_by,final_quantity,final_amount,base_amount,adjustment_total',{count:'exact'}).eq('organization_id',org)
 if(status!=='all')query=query.eq('status',status)
 const [contractQuery,tripQuery,partyQuery,roleQuery,ownerQuery]=await Promise.all([
 query.order('created_at',{ascending:false}).limit(100),
 client.from('dispatches').select('id,driver_id,vehicle_id,driver_name_snapshot,vehicle_plate_snapshot,status,scheduled_date,reference').eq('organization_id',org).order('created_at',{ascending:false}).limit(500),
 client.from('parties').select('id,display_name').eq('organization_id',org).eq('active',true).order('display_name').limit(500),
 client.from('party_roles').select('party_id,role').eq('organization_id',org).limit(2000),
 client.from('vehicles').select('id,owner_party_id').eq('organization_id',org).limit(500)
 ])
 const contracts=(contractQuery.data??[]) as Contract[],trips=(tripQuery.data??[]) as Trip[],owners=(ownerQuery.data??[]) as VehicleOwner[]
 const parties:Beneficiary[]=(partyQuery.data??[]).map(p=>({...p,roles:(roleQuery.data??[]).filter(r=>r.party_id===p.id).map(r=>r.role)}))
 const contractIds=contracts.map(c=>c.id),tripIds=trips.map(t=>t.id)
 const [balanceQuery,cashQuery,adjustmentQuery,stopQuery]=await Promise.all([
 contractIds.length?client.from('transport_balances').select('contract_id,advances,payments,refunds,net_paid,amount_due,amount_recoverable').eq('organization_id',org).in('contract_id',contractIds):Promise.resolve({data:[],error:null}),
 contractIds.length?client.from('transport_cash_entries').select('id,contract_id,kind,amount,method,external_reference,business_date').eq('organization_id',org).in('contract_id',contractIds).order('created_at',{ascending:false}).limit(1000):Promise.resolve({data:[],error:null}),
 contractIds.length?client.from('transport_adjustments').select('id,contract_id,concept,amount,reason').eq('organization_id',org).in('contract_id',contractIds).limit(1000):Promise.resolve({data:[],error:null}),
 tripIds.length?client.from('dispatch_stops').select('id,dispatch_id,sequence_no,destination,unloading_rate,unloading_unit').eq('organization_id',org).in('dispatch_id',tripIds).limit(1000):Promise.resolve({data:[],error:null})
 ])
 const error=[contractQuery,tripQuery,partyQuery,roleQuery,ownerQuery,balanceQuery,cashQuery,adjustmentQuery,stopQuery].some(q=>q.error)
 const balances=(balanceQuery.data??[]) as Balance[],cash=(cashQuery.data??[]) as CashEntry[],adjustments=(adjustmentQuery.data??[]) as Adjustment[],stops=(stopQuery.data??[]) as Stop[]
 return <div className="shell"><aside><span className="brand">AGRODESPACHO</span><small>GESTIÓN FINANCIERA</small><nav><Link href={'/?org='+org}>Resumen</Link><Link href={'/operations?org='+org}>Operaciones</Link><Link aria-current="page" href={'/finance?org='+org}>Liquidación de transporte</Link><Link href={'/operations/transport-costs?org='+org}>Costos eficientes y fletes</Link><Link href={'/finance/producers?org='+org}>Liquidaciones de productores</Link><Link href={'/finance/treasury?org='+org}>Tesorería y cartera</Link></nav></aside><main className="workspace"><header><div><small>{company.name} · {company.currency_code}</small><h1>Liquidaciones de transporte</h1><p className="muted">Acuerdos, aprobación, anticipos y saldos</p></div><Link href={'/?org='+org}>Volver al panel</Link></header>
 {error?<section className="panel"><p role="alert" className="error">No se pudieron cargar los registros financieros. Las operaciones están deshabilitadas.</p></section>:<>
 <FinancialHero eyebrow="TRANSPORT SETTLEMENTS" title="Del viaje a la liquidación." description="Acuerdos de flete y descargue, anticipos, aprobación independiente y saldos por pagar o recuperar." stats={[{label:'Acuerdos consultados',value:contractQuery.count},{label:'Acuerdos cargados',value:contracts.length,detail:'Hasta 100 recientes'},{label:'Por aprobar en lista',value:contracts.filter(c=>c.status==='settlement_draft').length}]} action={{href:'/finance/treasury?org='+org,label:'Abrir tesorería'}}/>
 <section className="panel"><h2>Nuevo acuerdo económico</h2><AgreementForm key={org} org={org} trips={trips} stops={stops} parties={parties} owners={owners}/></section>
 <section className="panel"><h2>Control de liquidaciones</h2><div className="companies"><Link className={status==='all'?'selected':''} href={'/finance?org='+org}>Todas</Link>{Object.entries(statuses).map(([k,v])=><Link key={k} className={status===k?'selected':''} href={'/finance?org='+org+'&status='+k}>{v}</Link>)}</div><p className="muted">{contracts.length} de {contractQuery.count??contracts.length} acuerdos consultados.</p>
 {!contracts.length&&<p>No existen acuerdos en este estado.</p>}
 {contracts.map(c=>{const balance=balances.find(b=>b.contract_id===c.id),trip=trips.find(t=>t.id===c.dispatch_id),stop=stops.find(s=>s.id===c.stop_id),party=parties.find(p=>p.id===c.beneficiary_id)
 const complete=['delivered','delivered_with_exceptions'].includes(trip?.status??'')
 const canceled=trip?.status==='cancelled'
 const net=Number(balance?.net_paid??0)
 return <details key={c.id} className="op-record nx-op-record"><FinancialSummary title={(c.kind==='freight'?'Flete':'Descargue')+' · '+(party?.display_name??c.beneficiary_id.slice(0,8))} subtitle={trip?.vehicle_plate_snapshot??c.dispatch_id.slice(0,8)} status={c.status} statusLabel={statuses[c.status]??c.status}/><div className="nx-op-record-body"><p>{trip?.reference??c.dispatch_id.slice(0,8)}{stop?' · '+stop.destination:''} · {money(c.unit_rate,c.currency_code)} / {units[c.rate_unit]??c.rate_unit} · Base: {bases[c.quantity_basis]}</p><MoneyCards currency={c.currency_code} items={[{label:'Estimado',value:c.estimated_amount,detail:c.estimated_quantity+' '+units[c.rate_unit]},{label:'Liquidación',value:c.final_amount,detail:c.final_quantity==null?'Pendiente':c.final_quantity+' '+units[c.rate_unit]},{label:'Saldo por pagar',value:balance?.amount_due,tone:'primary'},{label:'Por recuperar',value:balance?.amount_recoverable}]}/>
 <div className="op-grid"><p>Anticipos: {money(balance?.advances,c.currency_code)}</p><p>Pagos: {money(balance?.payments,c.currency_code)}</p><p>Reintegros: {money(balance?.refunds,c.currency_code)}</p></div>
 {c.status==='draft'&&<div className="op-grid"><div>{user.id===c.created_by&&<p className="muted">Otro usuario debe autorizar.</p>}<FinanceTransition org={org} id={c.id} action="transport.authorize" label="Autorizar acuerdo" disabled={user.id===c.created_by||canceled}/></div><FinanceTransition org={org} id={c.id} action="transport.cancel" label="Cancelar borrador" reason/></div>}
 {c.status==='authorized'&&!canceled&&<><section className="op-stop"><h3>Anticipos registrados</h3><CashForm org={org} contract={c} kind="advance" today={today} max={Math.max(0,Number(c.estimated_amount)-net)}/></section>{complete?<section className="op-stop"><h3>Liquidación final</h3><CalculateForm org={org} id={c.id}/></section>:<p className="muted">La liquidación se habilita cuando finalice el despacho.</p>}</>}
 {c.status==='authorized'&&canceled&&<section className="op-stop">{net>0?<CashForm org={org} contract={c} kind="refund" today={today} max={net}/>:<FinanceTransition org={org} id={c.id} action="transport.cancel" label="Cancelar acuerdo" reason/>}</section>}
 {c.status==='settlement_draft'&&<section className="op-stop"><h3>Aprobación independiente</h3>{user.id===c.calculated_by&&<p className="muted">Otro usuario debe aprobar la liquidación.</p>}<FinanceTransition org={org} id={c.id} action="transport.approve" label="Aprobar liquidación" disabled={user.id===c.calculated_by}/></section>}
 {c.status==='settled'&&<section className="op-stop"><h3>Registro de movimientos</h3>{Number(balance?.amount_due??0)>0?<CashForm org={org} contract={c} kind="pay" today={today} max={Number(balance?.amount_due)}/>:Number(balance?.amount_recoverable??0)>0?<CashForm org={org} contract={c} kind="refund" today={today} max={Number(balance?.amount_recoverable)}/>:<p className={balance?.amount_due==null||balance?.amount_recoverable==null?"muted":"success"}>{balance?.amount_due==null||balance?.amount_recoverable==null?"Saldo no disponible; consulta tesorería.":"Sin saldo pendiente."}</p>}</section>}
 {adjustments.some(a=>a.contract_id===c.id)&&<section className="op-stop"><h3>Conceptos de ajuste</h3>{adjustments.filter(a=>a.contract_id===c.id).map(a=><p key={a.id}>{concepts[a.concept]??a.concept} · {money(a.amount,c.currency_code)} · {a.reason}</p>)}</section>}
 <section className="op-stop"><h3>Historial de movimientos registrados</h3><NexusDataTable label="Movimientos del contrato"  scope="Movimientos cargados para el contrato seleccionado." columns={[{"label":"Fecha"},{"label":"Concepto"},{"label":"Valor","numeric":true},{"label":"Medio"},{"label":"Referencia"}]} rows={cash.filter(e=>e.contract_id===c.id).map(e=>({id:e.id,search:[e.business_date,kinds[e.kind]??e.kind,e.method,e.external_reference].join(' '),cells:[e.business_date,kinds[e.kind]??e.kind,money(e.amount,c.currency_code),e.method,e.external_reference]}))}/></section>
 </div></details>})}</section></>}</main></div>
}
