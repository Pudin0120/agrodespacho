import Link from 'next/link'
import {filterText,filterChoice} from '../../../features/operations/query-filters'
import {OperationalPagination} from '../../../features/operations/operational-pagination'
import {EcosystemHero,ControlStatus,InspectionFacts} from '../../../features/design/nexus-ecosystem'
import {NexusDataTable} from '../../../features/design/nexus-data-table'
import {redirect} from 'next/navigation'
import {supabase} from '../../../lib/supabase'
import {OpeningStage,OpeningDecision} from '../../../features/admin/opening-forms'
import {LegacyActivate} from '../../../features/admin/legacy-forms'
import '../../operations/operations.css'
export const dynamic='force-dynamic'
const kinds:Record<string,string>={cash:'Caja y bancos',inventory:'Inventario inicial',receivable:'Cartera heredada',payable:'Obligaciones heredadas'}
const states:Record<string,string>={draft:'Por revisar',reviewed:'Conciliado',rejected:'Rechazado',cancelled:'Cancelado',applied:'Incorporado'}
const fields='id,kind,cutoff_date,source_name,declared_amount,calculated_amount,declared_kg,calculated_kg,amount_difference,kg_difference,row_count,status,revision,created_by,review_note,posted_count'
type Batch={id:string;kind:string;cutoff_date:string;source_name:string;declared_amount:number;calculated_amount:number;declared_kg:number|null;calculated_kg:number|null;amount_difference:number;kg_difference:number|null;row_count:number;status:string;revision:number;created_by:string;review_note:string|null;posted_count:number}
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const money=(v:number|string)=>new Intl.NumberFormat('es-CO',{maximumFractionDigits:2,minimumFractionDigits:2}).format(Number(v))
export default async function Opening({searchParams}:{searchParams:Promise<{org?:string;id?:string;page?:string;q?:string;kind?:string;state?:string}>}){
 const params=await searchParams,client=await supabase(),{data:{user}}=await client.auth.getUser()
 if(!user)redirect('/')
 const {data:members,error:memberError}=await client.from('memberships').select('organization_id,role').eq('user_id',user.id).eq('active',true).in('role',['owner','admin','accountant'])
 if(memberError)return <main className="workspace"><p role="alert">No se pudo verificar el acceso.</p></main>
 const member=members?.find(m=>m.organization_id===params.org)||(!params.org?members?.[0]:undefined)
 if(!member)redirect('/')
 const org=member.organization_id,admin=['owner','admin'].includes(member.role),id=params.id&&uuid.test(params.id)?params.id:'',n=Number(params.page),page=Number.isSafeInteger(n)&&n>0?Math.min(n,10000):1,size=25
 const q=filterText(params.q,120),kind=filterChoice(params.kind,['cash','inventory','receivable','payable'] as const),state=filterChoice(params.state,['draft','reviewed','rejected','cancelled','applied'] as const)
 const href=(p=1,detail='')=>'/admin/opening?'+new URLSearchParams({org,page:String(p),q,kind,state,...(detail?{id:detail}:{})})
 let batchList=client.from('opening_batch_status').select(fields,{count:'exact'}).eq('organization_id',org)
 if(q)batchList=batchList.ilike('source_name','%'+q+'%')
 if(kind)batchList=batchList.eq('kind',kind)
 if(state)batchList=batchList.eq('status',state)
 const [setup,company,batches,selected,accounts,parties,branches,products,presentations]=await Promise.all([
 client.rpc('opening_cutoff',{org}),
 client.from('organizations').select('currency_code').eq('id',org).single(),
 batchList.order('created_at',{ascending:false}).order('id').range((page-1)*size,page*size-1),
 id?client.from('opening_batch_status').select(fields).eq('organization_id',org).eq('id',id).maybeSingle():Promise.resolve({data:null,error:null}),
 client.from('cash_accounts').select('id,name').eq('organization_id',org).eq('active',true).order('name').limit(1000),
 client.from('parties').select('id,display_name').eq('organization_id',org).eq('active',true).order('display_name').limit(1000),
 client.from('branches').select('id,name').eq('organization_id',org).eq('active',true).order('name').limit(1000),
 client.from('products').select('id,name,sku').eq('organization_id',org).eq('active',true).order('name').limit(1000),
 client.from('presentations').select('id,product_id,name').eq('organization_id',org).eq('active',true).order('name').limit(1000)
 ])
 const productMap=new Map((products.data??[]).map(p=>[String(p.id),p.name+' · '+p.sku]))
 const options={accounts:(accounts.data??[]).map(r=>({id:r.id,label:r.name})),parties:(parties.data??[]).map(r=>({id:r.id,label:r.display_name})),branches:(branches.data??[]).map(r=>({id:r.id,label:r.name})),presentations:(presentations.data??[]).filter(r=>productMap.has(r.product_id)).map(r=>({id:r.id,label:productMap.get(r.product_id)+' · '+r.name}))}
 const labels=new Map([...options.accounts,...options.parties,...options.branches,...options.presentations].map(r=>[r.id,r.label]))
 const j=selected.data as Batch|null
 const [rows,events]=await Promise.all([j?client.from('opening_rows').select('row_no,external_reference,account_id,party_id,branch_id,presentation_id,quantity,weight_kg,original_date,due_date,amount,note,treasury_event_id,ledger_voucher_id').eq('organization_id',org).eq('batch_id',j.id).order('row_no'):Promise.resolve({data:[],error:null}),j?client.from('opening_events').select('id,kind,note,occurred_at,actor_id').eq('organization_id',org).eq('batch_id',j.id).order('id',{ascending:false}).limit(100):Promise.resolve({data:[],error:null})])
 const cutoff=typeof setup.data==='string'?setup.data:''
 const failed=[setup,company,batches,selected,accounts,parties,branches,products,presentations,rows,events].some(r=>r.error),count=batches.count,currency=company.data?.currency_code??'COP'
 return <div className="shell"><aside><span className="brand">AGRODESPACHO</span><small>SALDOS DE APERTURA</small><nav><Link href={'/admin/setup?'+new URLSearchParams({org})}>Puesta en marcha</Link><Link href={'/admin/imports?'+new URLSearchParams({org})}>Importación de catálogos</Link><Link href={'/finance/treasury?'+new URLSearchParams({org})}>Tesorería</Link><Link href={'/finance/ledger?'+new URLSearchParams({org})}>Contabilidad</Link><Link href={href()}>Saldos iniciales</Link><Link href={'/finance/legacy?'+new URLSearchParams({org})}>Cartera y obligaciones históricas</Link><Link href={'/operations/opening?'+new URLSearchParams({org})}>Inventario de apertura</Link></nav></aside><main className="workspace"><header><div><h1>Conciliación de apertura</h1><p>Registro de corte, revisión independiente y aplicación controlada.</p></div><Link href={href(page,id)}>Actualizar</Link></header>
 <section className="panel"><p>Se admite un lote vigente por categoría, máximo 100 registros. Caja y bancos pueden incorporarse a cuentas sin movimientos y generar comprobantes en borrador. Cartera y obligaciones pueden incorporarse a su submayor histórico. El inventario inicial se incorpora como lotes propios de apertura, sin compras ficticias. No constituye un cierre contable completo.</p></section>
 {failed?<section className="panel"><p role="alert">No se pudo comprobar la información. Operaciones deshabilitadas.</p></section>:<>
 <EcosystemHero area="admin" eyebrow="OPENING RECONCILIATION" title="Un punto de partida conciliado." description="Cortes de apertura con revisión independiente. Los registros iniciales no constituyen compras ni cierre contable ficticio." metrics={[{label:'Cortes registrados',value:count},{label:'Fecha de corte configurada',value:cutoff||'Sin configurar'},{label:'Moneda',value:currency}]} action={{href:'/admin/setup?org='+org,label:'Preparación empresarial'}}/>{cutoff?<OpeningStage key={org+cutoff} org={org} cutoff={cutoff} options={options}/>:<section className="panel"><p>Configura primero una fecha de inicio y la modalidad de migración histórica. <Link href={'/admin/setup?'+new URLSearchParams({org})}>Preparación empresarial</Link>. La parametrización corresponde a administradores.</p></section>}
 <section className="panel"><h2>Cortes registrados ({count??'—'})</h2><form method="get" action="/admin/opening" className="op-grid"><input type="hidden" name="org" value={org}/><label>Documento de origen<input name="q" type="search" defaultValue={q} maxLength={120}/></label><label>Categoría<select name="kind" defaultValue={kind}><option value="">Todas</option>{Object.entries(kinds).map(([k,l])=><option key={k} value={k}>{l}</option>)}</select></label><label>Estado<select name="state" defaultValue={state}><option value="">Todos</option>{Object.entries(states).map(([k,l])=><option key={k} value={k}>{l}</option>)}</select></label><button>Consultar</button><Link href={'/admin/opening?'+new URLSearchParams({org})}>Limpiar filtros</Link></form><NexusDataTable label="Cortes registrados" scope="Página actual de lotes de apertura; no agrega categorías." columns={[{label:'Categoría'},{label:'Fecha de corte'},{label:'Total declarado',numeric:true},{label:'Diferencia',numeric:true},{label:'Estado'},{label:'Detalle'}]} rows={((batches.data??[]) as Batch[]).map(b=>({id:b.id,search:[kinds[b.kind],b.cutoff_date,states[b.status]].join(' '),cells:[kinds[b.kind],b.cutoff_date,money(b.declared_amount)+' '+currency,money(b.amount_difference),<ControlStatus label={states[b.status]??b.status}/>,<Link href={href(page,b.id)}>Consultar</Link>]}))}/>{count===0&&<p>No hay cortes registrados.</p>}<OperationalPagination page={page} size={size} count={count} loaded={batches.data?.length??0} href={p=>href(p)}/></section>
 {j&&<section className="panel" key={j.id+':'+j.revision}><h2>{kinds[j.kind]} · {states[j.status]}</h2><Link href={href(page)}>Cerrar expediente</Link><p>{j.source_name} · {j.cutoff_date} · {j.row_count} registros</p><p>Declarado {money(j.declared_amount)} {currency} · Calculado {money(j.calculated_amount)} · Diferencia {money(j.amount_difference)}</p>{j.kind==='inventory'&&<p>Peso declarado {j.declared_kg} kg · Calculado {j.calculated_kg} kg · Diferencia {j.kg_difference} kg</p>}{j.review_note&&<p>Revisión: {j.review_note}</p>}
 {j.status==='draft'&&admin&&j.created_by!==user.id&&<OpeningDecision org={org} id={j.id} revision={j.revision} action="opening.review"/>}
 {j.status==='draft'&&(!admin||j.created_by===user.id)&&<p>Se requiere otro administrador para revisar este corte.</p>}
 {j.status==='reviewed'&&j.kind==='cash'&&admin&&j.created_by!==user.id&&<OpeningDecision org={org} id={j.id} revision={j.revision} action="opening.apply_cash"/>}
 {j.status==='reviewed'&&['receivable','payable'].includes(j.kind)&&admin&&j.created_by!==user.id&&<LegacyActivate org={org} id={j.id} revision={j.revision}/>}{j.status==='reviewed'&&j.kind==='inventory'&&admin&&j.created_by!==user.id&&<OpeningDecision org={org} id={j.id} revision={j.revision} action="opening.inventory"/>}{j.status==='applied'&&j.kind==='inventory'&&<p><Link href={'/operations/opening?'+new URLSearchParams({org,batch:j.id})}>Consultar lotes de este corte y comprobantes</Link></p>}
 {j.status==='applied'&&j.kind==='cash'&&<p>Comprobantes contabilizados: {j.posted_count}/{j.row_count}. Los borradores requieren aprobación contable independiente.</p>}{j.status==='applied'&&['receivable','payable'].includes(j.kind)&&<p><Link href={'/finance/legacy?'+new URLSearchParams({org,kind:j.kind})}>Consultar saldos y comprobantes históricos</Link></p>}
 {admin&&['draft','reviewed'].includes(j.status)&&<details><summary>Cancelar corte</summary><OpeningDecision org={org} id={j.id} revision={j.revision} action="opening.cancel"/></details>}
 <h3>Registros del corte</h3><NexusDataTable label="Detalle del corte de apertura" scope="Filas del lote seleccionado, con referencias de origen y aplicación." columns={[{"label":"Referencia"},{"label":"Origen"},{"label":"Valor","numeric":true},{"label":"Cantidad / fechas"},{"label":"Vínculo operativo"}]} rows={(rows.data??[]).map(r=>({id:String(r.row_no),search:[r.external_reference,r.note,...[r.account_id,r.party_id,r.branch_id,r.presentation_id].filter(Boolean).map(k=>labels.get(k)??k),r.treasury_event_id,r.ledger_voucher_id].join(' '),cells:[<>{r.external_reference}{r.note&&<p>{r.note}</p>}</>,[r.account_id,r.party_id,r.branch_id,r.presentation_id].filter(Boolean).map(k=>labels.get(k)??k).join(' · '),money(r.amount)+' '+currency,r.quantity!==null?r.quantity+' · '+r.weight_kg+' kg':r.original_date?r.original_date+' / '+r.due_date:'—',r.treasury_event_id?<><p>Tesorería: {r.treasury_event_id}</p><p>Comprobante: {r.ledger_voucher_id}</p></>:'Sin aplicación']}))}/>
 <h3>Historial de decisiones</h3>{(events.data??[]).map(e=><div className="op-record" key={e.id}><strong>{e.kind}</strong><p>{e.occurred_at} · {e.actor_id===user.id?'Mi cuenta':'Usuario autorizado'}</p>{e.note&&<p>{e.note}</p>}</div>)}</section>}
 </>}
 </main></div>
}
