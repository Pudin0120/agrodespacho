import Link from 'next/link'
import {redirect} from 'next/navigation'
import {supabase} from '../../../lib/supabase'
import {analyzeConcentration,parseConcentrationScope,concentrationDimensions,concentrationMetrics,type Concentration} from '../../../features/analytics/concentration.mjs'
import {compareConcentration,type ConcentrationComparison} from '../../../features/analytics/concentration-comparison.mjs'
import {ConcentrationComparisonPanel} from '../../../features/analytics/concentration-comparison-panel'
import {DependencyPolicyPanel} from '../../../features/analytics/dependency-policy-panel'
import {NexusDataTable} from '../../../features/design/nexus-data-table'
import {FinancialHero} from '../../../features/finance/nexus-finance'
import type {Report} from '../../../features/analytics/types'
import '../../operations/operations.css'
import '../analytics.css'
export const dynamic='force-dynamic'
const reasons:Record<string,string>={nonpositive_or_unknown_total:'Total nulo, desconocido o no positivo',unknown_group_amounts:'Importes de grupos desconocidos',negative_group_amounts:'Importes negativos: la participación no se interpreta como exposición positiva',incomplete_group_coverage:'Grupos o partidas no incluidos en el resultado',group_total_mismatch:'La suma de grupos no coincide con el agregado',other_currency_excluded:'Partidas excluidas por moneda',incomplete_operational_inputs:'Partidas con insumos incompletos o sin valoración'}
const fmtPercent=(v:string|null)=>v===null?'—':v+' %'
function Results({r,org}:{r:Concentration;org:string}){
 const metric=r.scope.metric,unit=metric==='items'?' partidas':metric==='shipped_kg'?' kg':' '+r.currency_code
 const fmt=(v:string|null)=>v===null?'—':v+unit
 const maximum=r.summary.top_1_percent
 return <>
 <section className="panel"><h2>Distribución de actividad</h2><p>{concentrationDimensions[r.scope.dimension]} · {concentrationMetrics[metric]} · {r.scope.from} a {r.scope.to}. <Link href={'/analytics?'+new URLSearchParams({org,tab:'profit',dimension:r.scope.dimension,from:r.scope.from,to:r.scope.to})}>Consultar informe de origen</Link>.</p>
 <div className="bi-kpis">{[['Total observado',fmt(r.total)],['Grupo principal',fmtPercent(maximum)],['Tres primeros grupos',fmtPercent(r.summary.top_3_percent)],['Cinco primeros grupos',fmtPercent(r.summary.top_5_percent)],['Índice de concentración (0–10000)',r.summary.hhi??'—']].map(([label,value])=><div className="bi-kpi" key={label}><small>{label}</small><strong>{value}</strong></div>)}</div>
 <p>El índice es 10000 multiplicado por la suma de participaciones al cuadrado. Describe la distribución de los grupos reportados, no una participación de mercado ni una calificación de riesgo crediticio. Un grupo sin identidad registrada no equivale a una contraparte individual.</p>
 {r.blockers.length>0&&<div role="status"><h3>Límites de cálculo</h3><ul>{r.blockers.map(b=><li key={b}>{reasons[b]??b}</li>)}</ul></div>}
 {r.summary.bounds&&<p>Intervalo matemático condicionado a los importes observados y {r.summary.bounds.omitted_groups} grupos omitidos: {r.summary.bounds.hhi_lower} a {r.summary.bounds.hhi_upper}. No se presupone la distribución individual del importe restante.</p>}
 </section>
 <section className="panel"><h2>Cobertura y procedencia</h2><dl className="nx-eco-facts"><div><dt>Grupos cargados / registrados</dt><dd>{r.coverage.loaded_groups} / {r.coverage.groups}</dd></div><div><dt>Partidas cargadas / registradas</dt><dd>{r.coverage.loaded_items} / {r.coverage.items}</dd></div><div><dt>Partidas incompletas</dt><dd>{r.coverage.incomplete_items}</dd></div><div><dt>Partidas sin contribución calculable</dt><dd>{r.coverage.unvalued_items}</dd></div><div><dt>Partidas de otras monedas</dt><dd>{r.coverage.other_currency_items}</dd></div><div><dt>Importe en grupos cargados</dt><dd>{fmt(r.loaded_amount)}</dd></div><div><dt>Importe restante derivado del agregado</dt><dd>{fmt(r.unloaded_amount)}</dd></div></dl><p>Datos revisables de los despachos terminados consultados al {r.as_of}. Las cifras de ventas propias, comisiones y mercancía de terceros son magnitudes diferentes y no se suman para estimar ingresos. El cálculo no certifica la precisión del número JSON en origen.</p></section>
 {r.groups.some(g=>g.share_percent!==null)&&<section className="panel"><h2>Participaciones observadas</h2><p>{r.status==='calculated'?'Primeros grupos por importe.':'Grupos visibles con participación calculable; pueden faltar grupos o datos.'}</p><div className="nx-eco-card-grid">{r.groups.filter(g=>g.share_percent!==null).slice(0,8).map(g=><article className="nx-eco-card" key={g.key}><h3>{g.label??'Grupo sin etiqueta'}</h3><strong>{fmtPercent(g.share_percent)}</strong><div role="img" aria-label={g.share_percent+' por ciento'} style={{height:8,borderRadius:4,background:'var(--line)',overflow:'hidden'}}><div style={{height:'100%',width:Math.min(100,Math.max(0,Number(g.share_percent)))+'%',background:'var(--accent)'}}/></div><p>{fmt(g.amount)}</p></article>)}</div></section>}
 <section className="panel"><h2>Detalle de grupos</h2><NexusDataTable label="Distribución de concentración" columns={[{label:'Posición'},{label:'Grupo'},{label:'Importe o cantidad',numeric:true},{label:'Participación',numeric:true},{label:'Acumulado',numeric:true},{label:'Partidas',numeric:true},{label:'Incompletas',numeric:true},{label:'Sin contribución',numeric:true}]} rows={r.groups.map(g=>({id:g.key,search:(g.label??'')+' '+g.key,cells:[g.rank??'—',g.label??'Grupo sin etiqueta',fmt(g.amount),fmtPercent(g.share_percent),fmtPercent(g.cumulative_percent),g.items,g.incomplete_items,g.unvalued_items]}))}/><p>Cuando la distribución completa no es verificable no se asignan posiciones ni acumulados globales.</p></section>
 <DependencyPolicyPanel key={JSON.stringify(r.scope)+':'+r.as_of} result={r}/>
 </>
}
export default async function ConcentrationPage({searchParams}:{searchParams:Promise<Record<string,string|string[]|undefined>>}){
 const raw=await searchParams,q=new URLSearchParams()
 for(const [k,v] of Object.entries(raw)){if(Array.isArray(v))for(const value of v)q.append(k,value);else if(typeof v==='string')q.append(k,v)}
 const client=await supabase(),{data:{user},error}=await client.auth.getUser()
 if(error||!user)redirect('/')
 const members=await client.from('memberships').select('organization_id').eq('user_id',user.id).eq('active',true).in('role',['owner','admin','accountant'])
 if(members.error)return <main className="workspace"><p role="alert">No se pudieron verificar los permisos.</p></main>
 const requested=q.get('org'),member=requested?members.data?.find(m=>m.organization_id===requested):members.data?.length===1?members.data[0]:undefined
 if(!member||q.getAll('org').length>1)return <main className="workspace"><h1>Selecciona una empresa autorizada</h1><Link href="/">Mis empresas</Link></main>
 const org=member.organization_id,company=await client.from('organizations').select('name,timezone,currency_code').eq('id',org).single()
 if(company.error||!company.data)return <main className="workspace"><p role="alert">No se pudo consultar la empresa.</p></main>
 const parts=new Intl.DateTimeFormat('en-CA',{timeZone:company.data.timezone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()),today=['year','month','day'].map(k=>parts.find(p=>p.type===k)?.value).join('-')
 const filters={from:q.get('from')??today.slice(0,7)+'-01',to:q.get('to')??today,dimension:q.get('dimension')??'customer',metric:q.get('metric')??'items'}
 const refFrom=q.get('reference_from')??'',refTo=q.get('reference_to')??''
 let result:Concentration|null=null,comparison:ConcentrationComparison|null=null,failed=false,comparisonFailed=false
 try{
  if(Object.keys(filters).some(k=>q.getAll(k).length>1))throw Error('scope')
  const scope=parseConcentrationScope(new URLSearchParams(filters),today)
  const source=await client.rpc('bi_report',{org,from_day:scope.from,to_day:scope.to,dimension:scope.dimension,horizon:30})
  if(source.error||!source.data)throw Error('source')
  result=analyzeConcentration(source.data as Report,scope,company.data.currency_code,today)
 }catch{failed=true}
 if(result&&(refFrom||refTo))try{
  if(['reference_from','reference_to'].some(k=>q.getAll(k).length>1))throw Error('scope')
  const scope=parseConcentrationScope(new URLSearchParams({...result.scope,from:refFrom,to:refTo}),today)
  if(scope.to>=result.scope.from||Date.parse(scope.to)-Date.parse(scope.from)!==Date.parse(result.scope.to)-Date.parse(result.scope.from))throw Error('scope')
  const source=await client.rpc('bi_report',{org,from_day:scope.from,to_day:scope.to,dimension:scope.dimension,horizon:30})
  if(source.error||!source.data)throw Error('source')
  comparison=compareConcentration(analyzeConcentration(source.data as Report,scope,company.data.currency_code,today),result)
 }catch{comparisonFailed=true}
 return <div className="shell"><aside><span className="brand">AGRODESPACHO</span><small>INTELIGENCIA EMPRESARIAL</small><nav><Link href={'/analytics?org='+org}>Tablero ejecutivo</Link><Link href={'/analytics/comparison?org='+org}>Comparación operativa</Link><Link aria-current="page" href={'/analytics/concentration?org='+org}>Concentración comercial</Link><Link href={'/finance/intelligence?org='+org}>Financial Intelligence 360</Link><Link href={'/?org='+org}>Centro de operaciones</Link></nav></aside><main className="workspace"><header><div><small>{company.data.name}</small><h1>Concentración comercial y operativa</h1><p>Identifica dependencia de grupos comerciales y distribución de actividad.</p></div></header>
 <FinancialHero eyebrow="NEXUS / COMMERCIAL DEPENDENCY" title="Conoce cómo se distribuye tu actividad." description="Analiza participaciones y concentración por cliente, productor, producto, destino, vehículo o sucursal. Los límites de cobertura se conservan explícitamente." stats={[{label:'Grupos registrados',value:result?.coverage.groups??null},{label:'Grupo principal',value:result?.summary.top_1_percent?result.summary.top_1_percent+' %':null},{label:'Cobertura',value:result?result.status==='calculated'?'Verificada para el indicador':'Limitada':null}]}/>
 <section className="panel"><h2>Período y medida</h2><form method="get"><input type="hidden" name="org" value={org}/><div className="op-grid"><label>Desde<input name="from" type="date" max={today} required defaultValue={filters.from}/></label><label>Hasta<input name="to" type="date" max={today} required defaultValue={filters.to}/></label><label>Agrupación<select name="dimension" defaultValue={filters.dimension}>{Object.entries(concentrationDimensions).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label><label>Medida de participación<select name="metric" defaultValue={filters.metric}>{Object.entries(concentrationMetrics).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label></div><p>Hasta 366 días inclusive. La concentración se calcula sobre la medida seleccionada, sin combinar unidades o importes de distinta naturaleza.</p><button>Consultar concentración</button></form>{failed&&<p role="alert">No se pudo consultar la distribución. Comprueba las fechas, la medida y la disponibilidad del informe.</p>}</section>
 {result&&<Results r={result} org={org}/>}
 {result&&<section className="panel"><h2>Comparar con un período anterior</h2><form method="get"><input type="hidden" name="org" value={org}/>{Object.entries(result.scope).map(([k,v])=><input type="hidden" key={k} name={k} value={v}/>)}<div className="op-grid"><label>Referencia desde<input type="date" name="reference_from" required defaultValue={refFrom} max={result.scope.from}/></label><label>Referencia hasta<input type="date" name="reference_to" required defaultValue={refTo} max={result.scope.from}/></label></div><p>Selecciona un intervalo anterior de igual duración, sin superposición, con la misma dimensión y medida.</p><button>Comparar dependencia comercial</button></form>{comparisonFailed&&<p role="alert">No se pudo comparar. Revisa los intervalos y la disponibilidad de datos.</p>}</section>}
 {comparison&&<ConcentrationComparisonPanel r={comparison}/>}
 </main></div>
}
