import {filterText,filterUUID,filterChoice,filterRange} from '../../../features/operations/query-filters'
import {TransformationHistory} from '../../../features/operations/transformation-history'
import {OperationalPagination} from '../../../features/operations/operational-pagination'
import Link from 'next/link'
import {EcosystemHero,ControlStatus} from '../../../features/design/nexus-ecosystem'
import {NexusDataTable} from '../../../features/design/nexus-data-table'
import {redirect} from 'next/navigation'
import {supabase} from '../../../lib/supabase'
import {LotSplit,LotMerge,type TransformLot} from '../../../features/operations/transform-forms'
import '../operations.css'
export const dynamic='force-dynamic'
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export default async function Transformations({searchParams}:{searchParams:Promise<{org?:string;lot?:string;page?:string;root?:string;filter?:string;q?:string;branch?:string;product?:string;historyPage?:string;historyKind?:string;historyFrom?:string;historyTo?:string}>}){
 const params=await searchParams,client=await supabase(),{data:{user}}=await client.auth.getUser()
 if(!user)redirect('/')
 const {data:members,error:memberError}=await client.from('memberships').select('organization_id,role').eq('user_id',user.id).eq('active',true).in('role',['owner','admin','accountant'])
 if(memberError)return <main className="workspace"><p role="alert">No se pudieron verificar los permisos.</p></main>
 const member=members?.find(m=>m.organization_id===params.org)||(!params.org?members?.[0]:undefined)
 if(!member)redirect('/')
 const org=member.organization_id,admin=['owner','admin'].includes(member.role),id=params.lot&&uuid.test(params.lot)?params.lot:'',root=params.root&&uuid.test(params.root)?params.root:'',filter=params.filter==='all'?'all':'stock'
 const n=Number(params.page),page=Number.isSafeInteger(n)&&n>0?Math.min(n,10000):1,size=25
 const search=filterText(params.q,100),branch=filterUUID(params.branch),product=filterUUID(params.product)
 const href=(p=1,lot='',r=root,f=filter)=>'/operations/transformations?'+new URLSearchParams({org,page:String(p),filter:f,q:search,branch,product,...(lot?{lot}:{}),...(r?{root:r}:{})})
 let q=client.from('lot_transformation_status').select('*',{count:'exact'}).eq('organization_id',org)
 if(root)q=q.eq('root_lot_id',root)
 if(search)q=q.ilike('lot_code','%'+search+'%')
 if(branch)q=q.eq('branch_id',branch)
 if(product)q=q.eq('product_id',product)
 if(filter==='stock')q=q.gt('on_hand_qty',0)
 const empty=Promise.resolve({data:[],error:null})
 const [rows,selected,products,branches,presentations]=await Promise.all([
 q.order('lot_code').order('lot_id').range((page-1)*size,page*size-1),
 id?client.from('lot_transformation_status').select('*').eq('organization_id',org).eq('lot_id',id).maybeSingle():Promise.resolve({data:null,error:null}),
 client.from('products').select('id,name').eq('organization_id',org).limit(1000),
 client.from('branches').select('id,name').eq('organization_id',org).limit(1000),
 client.from('presentations').select('id,name,unit').eq('organization_id',org).limit(1000)
 ])
 const j=selected.data as TransformLot|null
 const hn=Number(params.historyPage),historyPage=Number.isSafeInteger(hn)&&hn>0?Math.min(hn,10000):1,historyKind=filterChoice(params.historyKind,['split','merge'] as const),historyPeriod=filterRange(params.historyFrom,params.historyTo)
 const [choices,valuation,selectedUnit]=await Promise.all([
 j?client.from('lot_transformation_status').select('*').eq('organization_id',org).eq('root_lot_id',j.root_lot_id).eq('branch_id',j.branch_id).eq('operable',true).eq('capitalized',true).eq('reserved_qty',0).gt('on_hand_qty',0).order('lot_code').order('lot_id').limit(500):empty,
 j?client.from('lot_valuation').select('lot_id,unit_cost,stock_value,currency_code').eq('organization_id',org).eq('lot_id',j.lot_id).maybeSingle():Promise.resolve({data:null,error:null}),
 j?client.from('presentations').select('unit').eq('organization_id',org).eq('id',j.presentation_id).maybeSingle():Promise.resolve({data:null,error:null})
 ])
 const candidates=(choices.data??[]) as TransformLot[],ids=[...new Set([...(j?[j.lot_id]:[]),...candidates.map(l=>l.lot_id)])],chunks=Array.from({length:Math.ceil(ids.length/100)},(_,i)=>ids.slice(i*100,i*100+100))
 const [grades,balances]=await Promise.all([Promise.all(chunks.map(ids=>client.from('lot_quality_status').select('lot_id,grade').eq('organization_id',org).in('lot_id',ids))),Promise.all(chunks.map(ids=>client.from('stock_lots').select('id,reserved_kg').eq('organization_id',org).in('id',ids)))])
 const gradeMap=new Map(grades.flatMap(r=>r.data??[]).map(r=>[r.lot_id,r.grade])),balanceMap=new Map(balances.flatMap(r=>r.data??[]).map(r=>[r.id,r.reserved_kg]))
 const enrich=(l:TransformLot)=>({...l,grade:gradeMap.get(l.lot_id),reserved_kg:balanceMap.get(l.lot_id)})
 const verified=j?enrich(j):null,compatible=candidates.map(enrich)
 const names=new Map([...(products.data??[]),...(branches.data??[]),...(presentations.data??[])].map(r=>[r.id,r.name]))
 const failed=[rows,selected,products,branches,presentations,choices,valuation,selectedUnit].some(r=>r.error),count=rows.count
 const unit=selectedUnit.data?.unit??'',candidateError=[...grades,...balances].some(r=>r.error)||!!j&&(!gradeMap.has(j.lot_id)||!balanceMap.has(j.lot_id))
 return <div className="shell"><aside><span className="brand">AGRODESPACHO</span><small>GENEALOGÍA DE INVENTARIO</small><nav><Link href={href(1,'','','stock')}>Existencias transformables</Link><Link href={href(1,'','','all')}>Todos los lotes</Link><Link href={'/operations/warehouse?'+new URLSearchParams({org})}>Almacenes y traslados</Link><Link href={'/operations/quality?'+new URLSearchParams({org})}>Calidad agrícola</Link><Link href={'/finance/ledger/inventory?'+new URLSearchParams({org})}>Contabilidad de inventario</Link></nav></aside><main className="workspace"><header><div><h1>División y consolidación de lotes</h1><p>Genealogía de existencias propias y costo compartido por origen.</p></div><Link href={href(page,id)}>Actualizar</Link></header>
 <section className="panel"><p>Solo se permiten transformaciones de inventario propio con capitalización confirmada, sin reservas, costos adicionales activos ni operaciones pendientes. La consolidación exige origen común; no mezcla compras diferentes ni consignaciones. Un nuevo lote no genera una nueva compra o capitalización. Las valorizaciones individuales pueden redondearse a centavos; la contabilización de consumos se distribuye sobre el origen común.</p>{root&&<p>Filtro por origen: <code>{root}</code> · <Link href={href(1,'','',filter)}>Quitar filtro</Link></p>}</section>
 {failed?<section className="panel"><p role="alert">No se pudo verificar el inventario. Operaciones deshabilitadas.</p></section>:<>
 <EcosystemHero area="inventory" eyebrow="LOT GENEALOGY" title="Cada transformación conserva su origen." description="División y consolidación de lotes propios con trazabilidad física y capitalización confirmada." metrics={[{label:'Lotes de la consulta',value:count},{label:'Derivados en página',value:(rows.data??[]).filter(r=>r.derived).length},{label:'Capitalizados en página',value:(rows.data??[]).filter(r=>r.capitalized).length}]} action={{href:'/operations/warehouse?org='+org,label:'Almacenes'}}/><section className="panel"><h2>Lotes ({count??'—'})</h2><form method="get" action="/operations/transformations" className="op-grid"><input type="hidden" name="org" value={org}/><input type="hidden" name="filter" value={filter}/>{root&&<input type="hidden" name="root" value={root}/>}<label>Código de lote<input name="q" type="search" defaultValue={search} maxLength={100}/></label><label>Sucursal<select name="branch" defaultValue={branch}><option value="">Todas</option>{(branches.data??[]).map(b=><option key={b.id} value={b.id}>{b.name}</option>)}</select></label><label>Producto<select name="product" defaultValue={product}><option value="">Todos</option>{(products.data??[]).map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label><button>Consultar</button><Link href={'/operations/transformations?'+new URLSearchParams({org,filter,...(root?{root}:{})})}>Limpiar filtros</Link></form><NexusDataTable key={[org,page,root,filter,search,branch,product].join(':')} label="Genealogía de lotes" scope="Página actual; el vínculo de origen conserva el filtro del servidor." columns={[{label:'Lote'},{label:'Origen'},{label:'Producto'},{label:'Sucursal'},{label:'Saldo físico'},{label:'Capitalización'},{label:'Operación'}]} rows={((rows.data??[]) as TransformLot[]).map(l=>({id:l.lot_id,search:[l.lot_code,l.root_lot_code,l.derived?'Derivado':'',names.get(l.product_id),names.get(l.presentation_id),names.get(l.branch_id),l.capitalized?'Confirmada':'Pendiente'].join(' '),cells:[l.lot_code+(l.derived?' · Derivado':''),<Link href={href(1,'',l.root_lot_id,'all')}>{l.root_lot_code}</Link>,(names.get(l.product_id)??l.product_id)+' · '+(names.get(l.presentation_id)??l.presentation_id),names.get(l.branch_id)??l.branch_id,l.on_hand_qty+' · '+l.on_hand_kg+' kg',<ControlStatus label={l.capitalized?'Confirmada':'Pendiente o no aplicable'} tone={l.capitalized?'success':'neutral'}/>,<Link href={href(page,l.lot_id)}>Consultar</Link>]}))}/>{count===0&&<p>No hay lotes en esta consulta.</p>}<OperationalPagination page={page} size={size} count={rows.count} loaded={rows.data?.length??0} href={p=>href(p)}/></section>
 {id&&!j&&<section className="panel"><p>Lote no disponible.</p></section>}
 {j&&<section className="panel" key={j.lot_id+':'+j.on_hand_qty+':'+j.on_hand_kg}><h2>{j.lot_code}</h2><Link href={href(page)}>Cerrar expediente</Link><p>Origen contable: <Link href={href(1,j.root_lot_id,j.root_lot_id,'all')}>{j.root_lot_code}</Link> · {j.on_hand_qty} unidades · {j.on_hand_kg} kg · {j.reserved_qty} reservadas.</p>
 {valuation.data&&<p>Costo unitario de referencia: {valuation.data.unit_cost===null?'Sin confirmar':Number(valuation.data.unit_cost).toLocaleString('es-CO',{maximumFractionDigits:6})} {valuation.data.currency_code} · Valor del saldo: {valuation.data.stock_value===null?'Sin confirmar':new Intl.NumberFormat('es-CO',{style:'currency',currency:valuation.data.currency_code}).format(Number(valuation.data.stock_value))}</p>}
 <div className="op-buttons"><Link href={'/operations/warehouse?'+new URLSearchParams({org,id:j.lot_id})}>Consultar o trasladar lote</Link><Link href={'/operations/quality?'+new URLSearchParams({org,lot:j.lot_id})}>Inspección de calidad</Link><Link href={href(1,'',j.root_lot_id,'all')}>Todos los descendientes del origen</Link></div>
 {j.quality_state==='review_overdue'&&<p>El lote requiere una revisión de calidad antes de volver a operar.</p>}
 {candidateError&&<p role="alert">No se pudieron verificar las reservas y clasificación de los lotes. No se habilitan transformaciones.</p>}{admin&&verified&&!candidateError&&unit&&j.capitalized&&j.operable&&Number(j.reserved_qty)===0&&Number(verified.reserved_kg)===0&&Number(j.on_hand_qty)>0&&<><details><summary>Dividir lote para traslado parcial o separación física</summary><LotSplit org={org} lot={verified} unit={unit}/></details><details><summary>Consolidar existencias del mismo origen</summary><LotMerge org={org} lot={verified} choices={compatible} unit={unit}/><p className="muted">Hasta 500 candidatos del mismo origen y sucursal; solo se habilitan los que tienen clasificación y reservas verificadas. Las reglas definitivas se comprueban al confirmar.</p></details></>}
 <TransformationHistory org={org} rootId={j.root_lot_id} lotId={j.lot_id} unit={unit} page={historyPage} kind={historyKind} period={historyPeriod} returnUrl={href(page,j.lot_id)}/></section>}
 </>}
 </main></div>
}
