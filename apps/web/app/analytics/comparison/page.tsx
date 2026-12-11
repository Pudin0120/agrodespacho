import Link from 'next/link'
import {redirect} from 'next/navigation'
import {supabase} from '../../../lib/supabase'
import {compareOperationalPeriods,validateOperationalComparisonScope,type OperationalComparison,type OperationalCoverage} from '../../../features/analytics/period-comparison.mjs'
import {NexusDataTable} from '../../../features/design/nexus-data-table'
import {FinancialHero} from '../../../features/finance/nexus-finance'
import type {Report} from '../../../features/analytics/types'
import '../../operations/operations.css'
import '../analytics.css'
export const dynamic='force-dynamic'
const dimensions:Record<string,string>={product:'Producto',supplier:'Productor / proveedor',customer:'Cliente',dispatch:'Despacho',vehicle:'Vehículo',destination:'Destino',branch:'Sucursal'}
const labels:Record<string,string>={direct_sales:'Venta propia',third_party_sales:'Mercancía de terceros comercializada',commissions:'Comisiones conocidas',approved_logistics_cost:'Costo logístico aprobado',known_contribution:'Contribución conocida',complete_inputs_contribution:'Contribución con insumos completos',items:'Partidas terminadas',dispatches:'Despachos terminados',incomplete_items:'Partidas incompletas',unvalued_items:'Partidas sin contribución calculable'}
const states:Record<string,string>={both:'Presente en ambos',not_present_alternative:'Sin partidas en alternativa',not_present_reference:'Sin partidas en referencia',alternative_not_loaded:'Alternativa no cargada',reference_not_loaded:'Referencia no cargada'}
const day=86400000
function shift(date:string,n:number){return new Date(Date.parse(date+'T00:00:00Z')+n*day).toISOString().slice(0,10)}
function Coverage({title,c}:{title:string;c:OperationalCoverage}){
 return <article className="nx-eco-card"><h3>{title}</h3><dl className="nx-eco-facts"><div><dt>Partidas sin marca de incompletitud</dt><dd>{c.complete_inputs} / {c.items}</dd></div><div><dt>Partidas sin contribución</dt><dd>{c.unvalued_items}</dd></div><div><dt>Grupos consultados</dt><dd>{c.loaded_groups} / {c.groups}</dd></div><div><dt>Partidas en grupos consultados</dt><dd>{c.loaded_items} / {c.items}</dd></div><div><dt>Partidas de otras monedas excluidas</dt><dd>{c.other_currency_items}</dd></div></dl><p>{c.complete_groups?'Cobertura de grupos completa.':'Cobertura parcial de grupos: no se reconstruyen totales a partir de las filas visibles.'}</p></article>
}
function Results({r,org}:{r:OperationalComparison;org:string}){
 // Report decimals are preserved rather than coercing large amounts through Number.
 const fmt=(v:string|null)=>v===null?'—':r.currency_code+' '+v
 const href=(from:string,to:string)=>'/analytics?'+new URLSearchParams({org,tab:'profit',from,to,dimension:r.scope.dimension})
 return <>
 <section className="panel"><h2>Desempeño operativo comparado</h2><p>Referencia: {r.scope.reference_from} — {r.scope.reference_to} · Alternativa: {r.scope.alternative_from} — {r.scope.alternative_to}. Ambos intervalos incluyen {r.scope.days} días y se consultan al {r.as_of}. <Link href={href(r.scope.reference_from,r.scope.reference_to)}>Ver referencia</Link> · <Link href={href(r.scope.alternative_from,r.scope.alternative_to)}>Ver alternativa</Link>.</p>
 <NexusDataTable label="Comparación de resultados operativos" columns={[{label:'Indicador'},{label:'Referencia',numeric:true},{label:'Alternativa',numeric:true},{label:'Variación',numeric:true}]} rows={[...Object.entries(r.overview.counts).map(([k,v])=>({id:k,search:labels[k],cells:[labels[k],v.reference,v.alternative,v.delta]})),...Object.entries(r.overview.money).map(([k,v])=>({id:k,search:labels[k],cells:[labels[k],fmt(v.reference),fmt(v.alternative),fmt(v.delta)]}))]}/>
 <p>La variación es alternativa menos referencia. La mercancía comercializada por cuenta de terceros no es ingreso propio. Los resultados representan contribución operativa provisional, no utilidad neta, efectivo cobrado ni estados contables cerrados.</p></section>
 <section className="panel"><h2>Cobertura y comparabilidad</h2><div className="nx-eco-card-grid"><Coverage title="Referencia" c={r.reference_coverage}/><Coverage title="Alternativa" c={r.alternative_coverage}/></div><p>Las diferencias pueden depender de cambios en la cobertura de costos, liquidaciones y resolución de novedades. Los importes proceden de los informes operativos consultados; la precisión de números JSON en origen no se certifica independientemente.</p></section>
 <section className="panel"><h2>Contribución por {dimensions[r.scope.dimension]}</h2><p>Se cruzan los identificadores de grupos, no los nombres visibles. Las filas presentes solo en un período conservan importes desconocidos en el otro. No se interpreta ausencia o truncamiento como cero.</p><NexusDataTable label="Variación por dimensión operativa" columns={[{label:'Grupo'},{label:'Cobertura'},{label:'Partidas referencia'},{label:'Partidas alternativa'},{label:'Contribución referencia',numeric:true},{label:'Contribución alternativa',numeric:true},{label:'Variación conocida',numeric:true},{label:'Variación con insumos completos',numeric:true},{label:'Incompletas ref. / alt.'}]} rows={r.groups.map(g=>({id:g.key,search:g.label+' '+g.key,cells:[g.label,states[g.status],g.reference_items??'—',g.alternative_items??'—',fmt(g.values.known_contribution.reference),fmt(g.values.known_contribution.alternative),fmt(g.values.known_contribution.delta),fmt(g.values.complete_inputs_contribution.delta),(g.reference_incomplete??'—')+' / '+(g.alternative_incomplete??'—')]}))}/>
 <details><summary>Desglose de ingresos, comisiones y logística</summary><NexusDataTable label="Variaciones operativas detalladas" columns={[{label:'Grupo'},{label:'Venta propia Δ',numeric:true},{label:'Comisiones Δ',numeric:true},{label:'Venta terceros Δ',numeric:true},{label:'Costo logístico Δ',numeric:true},{label:'Sin contribución ref. / alt.'},{label:'Cobertura'}]} rows={r.groups.map(g=>({id:g.key,search:g.label,cells:[g.label,fmt(g.values.direct_sales.delta),fmt(g.values.commissions.delta),fmt(g.values.third_party_sales.delta),fmt(g.values.approved_logistics_cost.delta),(g.reference_unvalued??'—')+' / '+(g.alternative_unvalued??'—'),states[g.status]]}))}/></details>
 <p>La comparación no reconstruye posiciones históricas de caja, cartera ni inventario. Para resultados contables y apertura de escenarios consulta <Link href={'/finance/intelligence?org='+org}>Financial Intelligence 360</Link>.</p></section>
 </>
}
export default async function OperationalComparisonPage({searchParams}:{searchParams:Promise<Record<string,string|string[]|undefined>>}){
 const raw=await searchParams,q=new URLSearchParams()
 for(const [k,v] of Object.entries(raw)){if(Array.isArray(v))for(const item of v)q.append(k,item);else if(typeof v==='string')q.append(k,v)}
 const client=await supabase(),{data:{user},error}=await client.auth.getUser()
 if(error||!user)redirect('/')
 const members=await client.from('memberships').select('organization_id').eq('user_id',user.id).eq('active',true).in('role',['owner','admin','accountant'])
 if(members.error)return <main className="workspace"><p role="alert">No se pudieron verificar permisos.</p></main>
 const orgParam=q.get('org'),member=orgParam?members.data?.find(m=>m.organization_id===orgParam):members.data?.length===1?members.data[0]:undefined
 if(!member||q.getAll('org').length>1)return <main className="workspace"><h1>Selecciona una empresa autorizada</h1><Link href="/">Mis empresas</Link></main>
 const org=member.organization_id,company=await client.from('organizations').select('name,timezone,currency_code').eq('id',org).single()
 if(company.error||!company.data)return <main className="workspace"><p role="alert">No se pudo consultar la empresa.</p></main>
 const parts=new Intl.DateTimeFormat('en-CA',{timeZone:company.data.timezone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()),today=['year','month','day'].map(k=>parts.find(p=>p.type===k)?.value).join('-')
 const defaults={reference_from:shift(today,-59),reference_to:shift(today,-30),alternative_from:shift(today,-29),alternative_to:today,dimension:'product'}
 const filters=Object.fromEntries(Object.entries(defaults).map(([k,v])=>[k,q.get(k)??v]))
 let result:OperationalComparison|null=null,failed=false
 try{
  if(Object.keys(defaults).some(k=>q.getAll(k).length>1)||q.getAll('compare').length>1)throw Error('scope')
  const scope=validateOperationalComparisonScope(new URLSearchParams(filters),today)
  if(q.get('compare')==='1'){
   const args={org,dimension:scope.dimension,horizon:30}
   const [a,b]=await Promise.all([client.rpc('bi_report',{...args,from_day:scope.reference_from,to_day:scope.reference_to}),client.rpc('bi_report',{...args,from_day:scope.alternative_from,to_day:scope.alternative_to})])
   if(a.error||b.error||!a.data||!b.data)throw Error('source')
   result=compareOperationalPeriods(a.data as Report,b.data as Report,scope,company.data.currency_code,today)
  }
 }catch{failed=true}
 return <div className="shell"><aside><span className="brand">AGRODESPACHO</span><small>INTELIGENCIA EMPRESARIAL</small><nav><Link href={'/analytics?org='+org}>Tablero ejecutivo</Link><Link href={'/analytics?org='+org+'&tab=profit'}>Rentabilidad</Link><Link aria-current="page" href={'/analytics/comparison?org='+org}>Comparación operativa</Link><Link href={'/analytics/concentration?org='+org}>Concentración comercial</Link><Link href={'/finance/intelligence?org='+org}>Financial Intelligence 360</Link><Link href={'/?org='+org}>Centro de operaciones</Link></nav></aside><main className="workspace"><header><div><small>{company.data.name}</small><h1>Comparación de desempeño operativo</h1><p>Identifica variaciones entre períodos de despachos terminados.</p></div></header>
 <FinancialHero eyebrow="NEXUS / OPERATING PERFORMANCE" title="Compara resultados con el mismo horizonte." description="Examina contribución conocida, ingresos, costos logísticos y cobertura de partidas. Mantiene separados los resultados de operación y los estados financieros." stats={[{label:'Días por período',value:result?.scope.days??null},{label:'Grupos cruzados',value:result?.groups.length??null},{label:'Moneda',value:company.data.currency_code}]}/>
 <section className="panel"><h2>Intervalos y dimensión</h2><form method="get"><input type="hidden" name="org" value={org}/><input type="hidden" name="compare" value="1"/><div className="op-grid">{(['reference_from','reference_to','alternative_from','alternative_to'] as const).map(k=><label key={k}>{{reference_from:'Referencia desde',reference_to:'Referencia hasta',alternative_from:'Alternativa desde',alternative_to:'Alternativa hasta'}[k]}<input type="date" name={k} required max={today} defaultValue={filters[k]}/></label>)}<label>Agrupación<select name="dimension" defaultValue={filters.dimension}>{Object.entries(dimensions).map(([k,label])=><option key={k} value={k}>{label}</option>)}</select></label></div><p>Selecciona intervalos de igual duración, sin superposición y con la referencia anterior a la alternativa. Máximo 366 días por intervalo.</p><button>Comparar desempeño</button></form>{failed&&<p role="alert">No se pudo comparar. Verifica que las fechas sean válidas, ambos intervalos tengan la misma duración y los datos estén disponibles.</p>}</section>
 {result&&<Results r={result} org={org}/>}
 </main></div>
}
