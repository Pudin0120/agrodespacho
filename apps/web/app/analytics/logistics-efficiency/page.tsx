import Link from 'next/link'
import {redirect} from 'next/navigation'
import {supabase} from '../../../lib/supabase'
import {FinancialHero} from '../../../features/finance/nexus-finance'
import {LogisticsEfficiencyResults} from '../../../features/analytics/logistics-efficiency-results'
import {efficiencyReadLimit,efficiencyDimensions,parseEfficiencyScope,loadLogisticsEfficiency,type LogisticsEfficiency,type EfficiencyDimension} from '../../../features/analytics/logistics-efficiency.mjs'
import {compareLogisticsEfficiency,type LogisticsEfficiencyComparison} from '../../../features/analytics/logistics-efficiency-comparison.mjs'
import '../../operations/operations.css'
import '../analytics.css'
export const dynamic='force-dynamic'
const catalogs:Record<EfficiencyDimension,{table:string;label:string}>={product:{table:'products',label:'name'},presentation:{table:'presentations',label:'name'},vehicle:{table:'vehicles',label:'plate'},branch:{table:'branches',label:'name'},supplier:{table:'parties',label:'display_name'},customer:{table:'parties',label:'display_name'}}
async function readNames(client:Awaited<ReturnType<typeof supabase>>,org:string,dimension:EfficiencyDimension,ids:string[]){
 const def=catalogs[dimension],keys=[...new Set(ids)].filter(k=>k!=='unassigned').slice(0,1200),labels:Record<string,string>={}
 // Bound URL lengths and never resolve names outside the selected company.
 for(let i=0;i<keys.length;i+=240){
  const batches=Array.from({length:4},(_,j)=>keys.slice(i+j*60,i+(j+1)*60)).filter(b=>b.length>0)
  const results=await Promise.all(batches.map(batch=>client.from(def.table).select('id,'+def.label).eq('organization_id',org).in('id',batch)))
  for(const q of results){if(q.error)continue
  for(const row of (q.data??[]) as unknown as Record<string,unknown>[]){
   const id=row.id,name=row[def.label]
   if(typeof id==='string'&&typeof name==='string')labels[id]=name
  }}
 }
 return labels
}
export default async function LogisticsEfficiencyPage({searchParams}:{searchParams:Promise<Record<string,string|string[]|undefined>>}){
 const raw=await searchParams,q=new URLSearchParams()
 for(const [key,v] of Object.entries(raw)){if(Array.isArray(v))for(const item of v)q.append(key,item);else if(typeof v==='string')q.append(key,v)}
 const client=await supabase(),{data:{user},error}=await client.auth.getUser()
 if(error||!user)redirect('/')
 const members=await client.from('memberships').select('organization_id').eq('user_id',user.id).eq('active',true).in('role',['owner','admin','accountant'])
 if(members.error)return <main className="workspace"><p role="alert">No se pudieron verificar los permisos.</p></main>
 const requested=q.get('org'),member=requested?members.data?.find(m=>m.organization_id===requested):members.data?.length===1?members.data[0]:undefined
 if(!member||q.getAll('org').length!==1&&requested!==null)return <main className="workspace"><h1>Selecciona una empresa autorizada</h1><Link href="/">Mis empresas</Link></main>
 const org=member.organization_id,company=await client.from('organizations').select('name,timezone,currency_code').eq('id',org).single()
 if(company.error||!company.data)return <main className="workspace"><p role="alert">No se pudo consultar la empresa.</p></main>
 const parts=new Intl.DateTimeFormat('en-CA',{timeZone:company.data.timezone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()),today=['year','month','day'].map(k=>parts.find(p=>p.type===k)?.value).join('-')
 const filters={from:q.get('from')??today.slice(0,7)+'-01',to:q.get('to')??today,dimension:q.get('dimension')??'vehicle'},refFrom=q.get('reference_from')??'',refTo=q.get('reference_to')??''
 let result:LogisticsEfficiency|null=null,comparison:LogisticsEfficiencyComparison|null=null,failed=false,comparisonFailed=false,names:Record<string,string>={},presentationNames:Record<string,string>={}
 try{
  if(Object.keys(filters).some(k=>q.getAll(k).length>1))throw Error('scope')
  const scope=parseEfficiencyScope(new URLSearchParams(filters),today)
  result=await loadLogisticsEfficiency(client,org,scope,company.data.currency_code,today)
 }catch{failed=true}
 if(result&&(refFrom||refTo))try{
  if(['reference_from','reference_to'].some(k=>q.getAll(k).length>1))throw Error('scope')
  const scope=parseEfficiencyScope(new URLSearchParams({...result.scope,from:refFrom,to:refTo}),today)
  if(scope.to>=result.scope.from||Date.parse(scope.to)-Date.parse(scope.from)!==Date.parse(result.scope.to)-Date.parse(result.scope.from))throw Error('scope')
  comparison=compareLogisticsEfficiency(await loadLogisticsEfficiency(client,org,scope,company.data.currency_code,today),result)
 }catch{comparisonFailed=true}
 if(result){
  const groups=[...result.groups.map(g=>g.key),...(comparison?.groups.map(g=>g.key)??[])]
  ;[names,presentationNames]=await Promise.all([readNames(client,org,result.scope.dimension,groups),readNames(client,org,'presentation',result.units.map(u=>u.presentation_id))])
 }
 return <div className="shell"><aside><span className="brand">AGRODESPACHO</span><small>INTELIGENCIA EMPRESARIAL</small><nav><Link href={'/analytics?org='+org}>Tablero ejecutivo</Link><Link href={'/analytics?org='+org+'&tab=delivery'}>Entregas</Link><Link aria-current="page" href={'/analytics/logistics-efficiency?org='+org}>Eficiencia logística</Link><Link href={'/analytics/logistics-efficiency/evidence?'+new URLSearchParams({org,...filters})}>Evidencia de partidas</Link><Link href={'/analytics/comparison?org='+org}>Comparación operativa</Link><Link href={'/finance/intelligence?org='+org}>Financial Intelligence 360</Link><Link href={'/?org='+org}>Centro de operaciones</Link></nav></aside><main className="workspace"><header><div><small>{company.data.name}</small><h1>Eficiencia logística y economía unitaria</h1><p>Costos registrados, peso despachado y entregas por presentación.</p></div></header>
 <FinancialHero eyebrow="NEXUS / LOGISTICS ECONOMICS" title="Mide el costo con su peso correspondiente." description="Analiza la eficiencia operativa con partidas comparables y conserva la cobertura de datos. No se imputan pesos ni costos faltantes." stats={[{label:'Partidas de la moneda activa',value:result?.coverage.active_currency_rows??null},{label:'Partidas revisadas',value:result?.summary?.reviewed_items??null},{label:'Costo por kg',value:result?.summary?.cost_per_kg??null}]}/>
 <section className="panel"><h2>Período y agrupación</h2><form method="get"><input type="hidden" name="org" value={org}/><div className="op-grid"><label>Desde<input name="from" type="date" required max={today} defaultValue={filters.from}/></label><label>Hasta<input name="to" type="date" required max={today} defaultValue={filters.to}/></label><label>Agrupar por<select name="dimension" defaultValue={filters.dimension}>{Object.entries(efficiencyDimensions).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label></div><p>Hasta 366 días y {efficiencyReadLimit.toLocaleString('es-CO')} partidas por período, consultadas en lotes. Las cifras no se publican si la lectura no cubre todas las filas. Las etiquetas de catálogo se resuelven hasta 1.200 identificadores por agrupación; los restantes mantienen su identificador original.</p><button>Consultar eficiencia</button></form>{failed&&<p role="alert">No se pudo consultar el análisis. Verifica el intervalo y las fuentes operativas.</p>}</section>
 {result&&<><section className="panel"><h2>Comparar contra período anterior</h2><form method="get"><input type="hidden" name="org" value={org}/>{Object.entries(result.scope).map(([k,v])=><input key={k} type="hidden" name={k} value={v}/>)}<div className="op-grid"><label>Referencia desde<input name="reference_from" type="date" required max={result.scope.from} defaultValue={refFrom}/></label><label>Referencia hasta<input name="reference_to" type="date" required max={result.scope.from} defaultValue={refTo}/></label></div><p>La referencia debe ser anterior, disjunta y de igual duración.</p><button>Comparar costos unitarios</button></form>{comparisonFailed&&<p role="alert">No se pudo comparar el período de referencia.</p>}</section><LogisticsEfficiencyResults r={result} comparison={comparison} names={names} presentationNames={presentationNames}/></>}
 </main></div>
}
