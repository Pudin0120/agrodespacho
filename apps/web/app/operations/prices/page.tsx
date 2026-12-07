import Link from 'next/link'
import {redirect} from 'next/navigation'
import {supabase} from '../../../lib/supabase'
import {PriceForm} from '../../../features/analytics/price-form'
import {EcosystemHero,ControlStatus,InspectionFacts,ReviewCoverage} from '../../../features/design/nexus-ecosystem'
import {NexusDataTable} from '../../../features/design/nexus-data-table'
import '../operations.css'
export const dynamic='force-dynamic'
const kinds:Record<string,string>={purchase:'Compra negociada',sale:'Venta negociada',reference:'Referencia externa'}
export default async function DailyPrices({searchParams}:{searchParams:Promise<{org?:string;page?:string;product?:string}>}){
 const params=await searchParams,client=await supabase(),{data:{user}}=await client.auth.getUser()
 if(!user)redirect('/')
 const {data:members,error:membershipError}=await client.from('memberships').select('organization_id,role').eq('user_id',user.id).eq('active',true).in('role',['owner','admin','commercial','accountant'])
 if(membershipError)return <main className="workspace"><p role="alert">No se pudieron verificar permisos.</p><Link href="/">Volver</Link></main>
 const member=members?.find(m=>m.organization_id===params.org)||(!params.org?members?.[0]:undefined)
 if(!member)redirect('/')
 const org=member.organization_id,canWrite=member.role!=='accountant'
 const page=Math.max(1,Math.min(10000,Number.isSafeInteger(Number(params.page))?Number(params.page):1)),size=50
 const product=params.product&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(params.product)?params.product:''
 let query=client.from('daily_prices').select('id,product_id,presentation_id,market,price_date,price_type,amount,currency_code,source,created_at',{count:'exact'}).eq('organization_id',org)
 if(product)query=query.eq('product_id',product)
 const [company,products,presentations,history]=await Promise.all([client.from('organizations').select('name,timezone,currency_code').eq('id',org).single(),client.from('products').select('id,name,active').eq('organization_id',org).order('name').limit(1000),client.from('presentations').select('id,product_id,name,unit,active').eq('organization_id',org).order('name').limit(1000),query.order('price_date',{ascending:false}).order('created_at',{ascending:false}).order('id',{ascending:false}).range((page-1)*size,page*size-1)])
 const errors=[company,products,presentations,history].some(q=>q.error)
 const names=Object.fromEntries((products.data??[]).map(p=>[p.id,p.name])),presNames=Object.fromEntries((presentations.data??[]).map(p=>[p.id,p.name]))
 const parts=company.data?new Intl.DateTimeFormat('en-CA',{timeZone:company.data.timezone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()):[]
 const today=['year','month','day'].map(k=>parts.find(p=>p.type===k)?.value).join('-')
 const href=(p:number)=>'/operations/prices?'+new URLSearchParams({org,product,page:String(p)})
 return <div className="shell"><aside><span className="brand">AGRODESPACHO</span><small>OBSERVACIONES COMERCIALES</small><nav><Link href={'/operations?org='+org}>Operaciones</Link><Link href={'/operations/prices?org='+org}>Precios diarios</Link><Link href={'/operations/sipsa?org='+org}>Referencias SIPSA</Link>{member.role!=='commercial'&&<Link href={'/analytics?org='+org+'&tab=prices'}>Análisis de precios</Link>}</nav></aside><main className="workspace"><header><div><small>{company.data?.name}</small><h1>Precios diarios</h1><p className="muted">Precios observados, negociados y de referencia</p></div></header>{errors?<section className="panel"><p role="alert">No se pudieron consultar los datos. Registro deshabilitado.</p></section>:<>
 <EcosystemHero area="market" eyebrow="PRICE JOURNAL" title="El precio cambia. La trazabilidad permanece." description="Observaciones negociadas y referencias externas por producto, presentación, mercado y moneda." metrics={[{label:'Registros de la consulta',value:history.count},{label:'Compra en página',value:(history.data??[]).filter(r=>r.price_type==='purchase').length},{label:'Venta en página',value:(history.data??[]).filter(r=>r.price_type==='sale').length}]} action={{href:'/operations/sipsa?org='+org,label:'Referencias SIPSA'}}/>
 {canWrite&&company.data&&<section className="panel"><h2>Registrar observación</h2><PriceForm org={org} today={today} currency={company.data.currency_code} products={(products.data??[]).filter(p=>p.active)} presentations={(presentations.data??[]).filter(p=>p.active)}/></section>}
 <section className="panel"><h2>Historial de observaciones y revisiones</h2><form method="get" action="/operations/prices" className="op-grid"><input type="hidden" name="org" value={org}/><label>Producto<select name="product" defaultValue={product}><option value="">Todos</option>{(products.data??[]).map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label><button>Filtrar</button></form><NexusDataTable label="Historial de precios" scope="Página actual de observaciones y revisiones; no agrupa monedas." columns={[{label:'Fecha observada'},{label:'Producto'},{label:'Presentación'},{label:'Mercado'},{label:'Tipo'},{label:'Valor',numeric:true},{label:'Fuente'},{label:'Registrado'}]} rows={(history.data??[]).map(r=>({id:r.id,search:[r.price_date,names[r.product_id]??r.product_id,presNames[r.presentation_id]??r.presentation_id,r.market,kinds[r.price_type],r.currency_code,r.source].join(' '),cells:[r.price_date,names[r.product_id]??r.product_id.slice(0,8),presNames[r.presentation_id]??r.presentation_id.slice(0,8),r.market,kinds[r.price_type]??r.price_type,new Intl.NumberFormat('es-CO',{style:'currency',currency:r.currency_code,maximumFractionDigits:4}).format(Number(r.amount)),r.source??'—',new Intl.DateTimeFormat('es-CO',{timeZone:company.data?.timezone,dateStyle:'short',timeStyle:'short'}).format(new Date(r.created_at))]}))}/>{!history.data?.length&&<p>No hay observaciones registradas.</p>}<div className="op-buttons">{page>1&&<Link href={href(page-1)}>Anterior</Link>}<span>Página {page} · {history.count??0} registros</span>{page*size<(history.count??0)&&<Link href={href(page+1)}>Siguiente</Link>}</div><p className="muted">Los registros anteriores se conservan para auditoría. Los catálogos auxiliares muestran hasta 1000 registros.</p></section></>}</main></div>
}
