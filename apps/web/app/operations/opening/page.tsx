import Link from 'next/link'
import {EcosystemHero,ControlStatus,InspectionFacts} from '../../../features/design/nexus-ecosystem'
import {NexusDataTable} from '../../../features/design/nexus-data-table'
import {redirect} from 'next/navigation'
import {supabase} from '../../../lib/supabase'
import '../../operations/operations.css'
export const dynamic='force-dynamic'
const labels:Record<string,string>={posted:'Contabilizado · utilizable',draft:'Pendiente de contabilización',rejected:'Comprobante rechazado',missing:'Sin comprobante'}
export default async function OpeningInventory({searchParams}:{searchParams:Promise<{org?:string;page?:string}>}){
 const params=await searchParams,client=await supabase(),{data:{user}}=await client.auth.getUser()
 if(!user)redirect('/')
 const {data:members,error}=await client.from('memberships').select('organization_id,role').eq('user_id',user.id).eq('active',true).in('role',['owner','admin','accountant'])
 if(error)return <main className="workspace"><p role="alert">No se pudo verificar el acceso.</p></main>
 const member=members?.find(m=>m.organization_id===params.org)||(!params.org?members?.[0]:undefined)
 if(!member)redirect('/')
 const org=member.organization_id,n=Number(params.page),page=Number.isSafeInteger(n)&&n>0?Math.min(n,10000):1,size=25
 const href=(p=1)=>'/operations/opening?'+new URLSearchParams({org,page:String(p)})
 const [lots,products,presentations,branches]=await Promise.all([
 client.from('opening_inventory_status').select('*',{count:'exact'}).eq('organization_id',org).order('opening_batch_id').order('opening_row_no').range((page-1)*size,page*size-1),
 client.from('products').select('id,name').eq('organization_id',org).limit(1000),
 client.from('presentations').select('id,name').eq('organization_id',org).limit(1000),
 client.from('branches').select('id,name').eq('organization_id',org).limit(1000)
 ])
 const failed=[lots,products,presentations,branches].some(r=>r.error),count=lots.count??0
 const names=new Map([...(products.data??[]),...(presentations.data??[]),...(branches.data??[])].map(r=>[r.id,r.name]))
 return <div className="shell"><aside><span className="brand">AGRODESPACHO</span><small>INVENTARIO DE APERTURA</small><nav><Link href={'/admin/opening?'+new URLSearchParams({org})}>Cortes de apertura</Link><Link href={'/operations?'+new URLSearchParams({org,tab:'stock'})}>Existencias</Link><Link href={'/finance/ledger/inventory?'+new URLSearchParams({org})}>Contabilidad de inventarios</Link></nav></aside><main className="workspace"><header><div><h1>Existencias heredadas</h1><p>Origen, valorización inicial y autorización contable de lotes.</p></div><Link href={href(page)}>Actualizar</Link></header>
 <section className="panel"><p>Los lotes proceden de un corte conciliado, no de una compra. El valor inicial se registra contra patrimonio de apertura; solo los lotes con capitalización contabilizada admiten movimientos posteriores.</p><p>Para regenerar un comprobante rechazado utiliza los orígenes pendientes de contabilidad de inventarios. No se debe volver a aplicar el corte.</p></section>
 {failed?<section className="panel"><p role="alert">No se pudo consultar el inventario.</p></section>:<><EcosystemHero area="inventory" eyebrow="OPENING INVENTORY" title="Existencias heredadas, origen conservado." description="Consulta lotes de apertura y estado de capitalización. Solo la contabilización confirmada habilita los movimientos correspondientes." metrics={[{label:'Lotes de la consulta',value:count},{label:'Página',value:page}]} action={{href:'/finance/ledger/inventory?org='+org,label:'Contabilidad de inventario'}}/><section className="panel"><h2>Lotes incorporados ({count})</h2><NexusDataTable label="Inventario heredado" scope="Página actual; importes en la moneda de cada lote." columns={[{label:'Referencia'},{label:'Producto'},{label:'Sucursal'},{label:'Cantidad inicial'},{label:'Existencia actual'},{label:'Costo inicial',numeric:true},{label:'Estado'},{label:'Comprobante'}]} rows={(lots.data??[]).map(l=>({id:l.lot_id,search:[l.external_reference,l.lot_code,names.get(l.product_id),names.get(l.presentation_id),names.get(l.branch_id),labels[l.accounting_status]].join(' '),cells:[<>{l.external_reference}<p><code>{l.lot_code}</code></p></>,(names.get(l.product_id)??l.product_id)+' · '+(names.get(l.presentation_id)??l.presentation_id),names.get(l.branch_id)??l.branch_id,l.received_qty+' · '+l.received_kg+' kg',l.on_hand_qty+' · '+l.on_hand_kg+' kg',new Intl.NumberFormat('es-CO',{style:'currency',currency:l.currency_code}).format(Number(l.amount)),<ControlStatus label={labels[l.accounting_status]??l.accounting_status}/>,l.voucher_id??'—']}))}/>{!count&&<p>No hay lotes de apertura registrados.</p>}<div className="op-buttons">{page>1&&<Link href={href(page-1)}>Anterior</Link>}<span>Página {page}</span>{page*size<count&&<Link href={href(page+1)}>Siguiente</Link>}</div></section></>}
 </main></div>
}
