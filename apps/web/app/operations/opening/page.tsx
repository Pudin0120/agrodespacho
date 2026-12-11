import {OperationalPagination} from '../../../features/operations/operational-pagination'
import {filterText,filterChoice,filterUUID} from '../../../features/operations/query-filters'
import Link from 'next/link'
import {EcosystemHero,ControlStatus,InspectionFacts} from '../../../features/design/nexus-ecosystem'
import {NexusDataTable} from '../../../features/design/nexus-data-table'
import {redirect} from 'next/navigation'
import {supabase} from '../../../lib/supabase'
import '../../operations/operations.css'
export const dynamic='force-dynamic'
const labels:Record<string,string>={posted:'Contabilizado · utilizable',draft:'Pendiente de contabilización',rejected:'Comprobante rechazado',missing:'Sin comprobante'}
export default async function OpeningInventory({searchParams}:{searchParams:Promise<{org?:string;page?:string;q?:string;state?:string;branch?:string;batch?:string}>}){
 const params=await searchParams,client=await supabase(),{data:{user}}=await client.auth.getUser()
 if(!user)redirect('/')
 const {data:members,error}=await client.from('memberships').select('organization_id,role').eq('user_id',user.id).eq('active',true).in('role',['owner','admin','accountant'])
 if(error)return <main className="workspace"><p role="alert">No se pudo verificar el acceso.</p></main>
 const member=members?.find(m=>m.organization_id===params.org)||(!params.org?members?.[0]:undefined)
 if(!member)redirect('/')
 const org=member.organization_id,n=Number(params.page),page=Number.isSafeInteger(n)&&n>0?Math.min(n,10000):1,size=25
 const q=filterText(params.q),state=filterChoice(params.state,['posted','draft','rejected','missing'] as const),branch=filterUUID(params.branch),batch=filterUUID(params.batch)
 const href=(p=1)=>'/operations/opening?'+new URLSearchParams({org,page:String(p),q,state,branch,batch})
 let lotList=client.from('opening_inventory_status').select('*',{count:'exact'}).eq('organization_id',org)
 if(q)lotList=lotList.ilike('external_reference','%'+q+'%')
 if(state)lotList=lotList.eq('accounting_status',state)
 if(branch)lotList=lotList.eq('branch_id',branch)
 if(batch)lotList=lotList.eq('opening_batch_id',batch)
 const [lots,products,presentations,branches]=await Promise.all([
 lotList.order('opening_batch_id').order('opening_row_no').range((page-1)*size,page*size-1),
 client.from('products').select('id,name').eq('organization_id',org).limit(1000),
 client.from('presentations').select('id,name').eq('organization_id',org).limit(1000),
 client.from('branches').select('id,name').eq('organization_id',org).limit(1000)
 ])
 const failed=[lots,products,presentations,branches].some(r=>r.error),count=lots.count
 const names=new Map([...(products.data??[]),...(presentations.data??[]),...(branches.data??[])].map(r=>[r.id,r.name]))
 return <div className="shell"><aside><span className="brand">AGRODESPACHO</span><small>INVENTARIO DE APERTURA</small><nav><Link href={'/admin/opening?'+new URLSearchParams({org})}>Cortes de apertura</Link><Link href={'/operations?'+new URLSearchParams({org,tab:'stock'})}>Existencias</Link><Link href={'/finance/ledger/inventory?'+new URLSearchParams({org})}>Contabilidad de inventarios</Link></nav></aside><main className="workspace"><header><div><h1>Existencias heredadas</h1><p>Origen, valorización inicial y autorización contable de lotes.</p></div><Link href={href(page)}>Actualizar</Link></header>
 <section className="panel"><p>Los lotes proceden de un corte conciliado, no de una compra. El valor inicial se registra contra patrimonio de apertura; solo los lotes con capitalización contabilizada admiten movimientos posteriores.</p><p>Para regenerar un comprobante rechazado utiliza los orígenes pendientes de contabilidad de inventarios. No se debe volver a aplicar el corte.</p></section>
 {failed?<section className="panel"><p role="alert">No se pudo consultar el inventario.</p></section>:<><EcosystemHero area="inventory" eyebrow="OPENING INVENTORY" title="Existencias heredadas, origen conservado." description="Consulta lotes de apertura y estado de capitalización. Solo la contabilización confirmada habilita los movimientos correspondientes." metrics={[{label:'Lotes de la consulta',value:count},{label:'Página',value:page}]} action={{href:'/finance/ledger/inventory?org='+org,label:'Contabilidad de inventario'}}/><section className="panel"><h2>Lotes incorporados ({count??'—'})</h2><form method="get" className="op-grid" action="/operations/opening"><input type="hidden" name="org" value={org}/>{batch&&<input type="hidden" name="batch" value={batch}/>}<label>Referencia externa<input type="search" name="q" maxLength={120} defaultValue={q}/></label><label>Sucursal<select name="branch" defaultValue={branch}><option value="">Todas</option>{branch&&!(branches.data??[]).some(b=>b.id===branch)&&<option value={branch}>Sucursal seleccionada</option>}{(branches.data??[]).map(b=><option key={b.id} value={b.id}>{b.name}</option>)}</select></label><label>Estado contable<select name="state" defaultValue={state}><option value="">Todos</option>{Object.entries(labels).map(([k,l])=><option key={k} value={k}>{l}</option>)}</select></label><button>Consultar</button><Link href={'/operations/opening?'+new URLSearchParams({org})}>Limpiar filtros</Link></form><NexusDataTable label="Inventario heredado" scope="Página actual; importes en la moneda de cada lote." columns={[{label:'Referencia'},{label:'Producto'},{label:'Sucursal'},{label:'Cantidad inicial'},{label:'Existencia actual'},{label:'Costo inicial',numeric:true},{label:'Estado'},{label:'Comprobante'}]} rows={(lots.data??[]).map(l=>({id:l.lot_id,search:[l.external_reference,l.lot_code,names.get(l.product_id),names.get(l.presentation_id),names.get(l.branch_id),labels[l.accounting_status]].join(' '),cells:[<>{l.external_reference}<p><code>{l.lot_code}</code></p><Link href={'/operations/warehouse?'+new URLSearchParams({org,id:l.lot_id})}>Consultar lote</Link><p><Link href={'/admin/opening?'+new URLSearchParams({org,id:l.opening_batch_id})}>Corte de origen</Link></p></>,(names.get(l.product_id)??l.product_id)+' · '+(names.get(l.presentation_id)??l.presentation_id),names.get(l.branch_id)??l.branch_id,l.received_qty+' · '+l.received_kg+' kg',l.on_hand_qty+' · '+l.on_hand_kg+' kg',new Intl.NumberFormat('es-CO',{style:'currency',currency:l.currency_code}).format(Number(l.amount)),<ControlStatus label={labels[l.accounting_status]??l.accounting_status}/>,l.voucher_id??'—']}))}/>{count===0&&<p>No hay lotes de apertura en esta consulta.</p>}<OperationalPagination page={page} size={size} count={count} loaded={lots.data?.length??0} href={p=>href(p)}/></section></>}
 </main></div>
}
