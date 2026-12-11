import Link from 'next/link'
import {redirect} from 'next/navigation'
import {supabase} from '../../../../lib/supabase'
import {loadHistoricalForecast,parseForecastOptions,forecastTargets,forecastModels,type HistoricalForecast,type ForecastScore,type ForecastOptions} from '../../../../features/financial-intelligence/historical-forecast.mjs'
import {monthWindow} from '../../../../features/financial-intelligence/historical-series.mjs'
import {moneyToMinor} from '../../../../features/financial-intelligence/foundation.mjs'
import {FinancialHero,MoneyCards} from '../../../../features/finance/nexus-finance'
import {formatFinancialAmount} from '../../../../features/finance/financial-model.mjs'
import {NexusDataTable} from '../../../../features/design/nexus-data-table'
import '../../../operations/operations.css'
export const dynamic='force-dynamic'
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const defaults:ForecastOptions={target:'operating_revenue',history_months:36,horizon:6}
const blockers:Record<string,string>={insufficient_development_origins:'Se requieren al menos tres ventanas de desarrollo, además de la validación final. Amplía la historia o reduce el horizonte.',incomplete_months:'Faltan meses cerrados con clasificación aprobada.',multiple_or_unavailable_currencies:'No existe una moneda homogénea.',classification_or_continuity_changed:'Hay cambios de clasificación o discontinuidades contables.',unverified_source_revision:'No se pudieron verificar las revisiones de origen.'}
const states:Record<string,string>={approved:'Aprobado',no_close_snapshot:'Sin cierre',no_approved_classification:'Sin clasificación aprobada'}
const wape=(s:ForecastScore)=>s.weighted_absolute_percentage_error===null?'—':s.weighted_absolute_percentage_error+' %'
function ForecastChart({r}:{r:HistoricalForecast}){
 const a=r.analysis
 if(!a||!r.currency_code)return null
 const observed=r.source_months.slice(-12).map(m=>({month_start:m.month_start,value:moneyToMinor(m.value!)})),future=a.forecast.map(m=>({month_start:m.month_start,value:moneyToMinor(m.forecast),naive:moneyToMinor(m.naive)}))
 const all=[0n,...observed.map(m=>m.value),...future.flatMap(m=>[m.value,m.naive])]
 const min=all.reduce((x,y)=>x<y?x:y),max=all.reduce((x,y)=>x>y?x:y)
 const x=(i:number)=>36+i*648/Math.max(1,observed.length+future.length-1)
 const y=(v:bigint)=>min===max?90:18+Number((max-v)*144000n/(max-min))/1000
 const series=(points:{value:bigint}[],start:number)=>points.map((p,i)=>(i===0?'M':'L')+x(i+start)+' '+y(p.value)).join(' ')
 const boundary=x(observed.length-1)
 const labels=[...observed,...future]
 return <section className="panel"><h2>Trayectoria de la previsión</h2><p>Últimos doce meses aprobados y horizonte estimado. La línea de referencia mantiene el último valor observado. No se representa una banda de confianza.</p>
 <div className="nx-eco-chart"><svg viewBox="0 0 720 195" role="img" aria-label="Trayectoria histórica, previsión seleccionada y referencia constante. Valores exactos en las tablas.">
 <rect x={boundary} y="10" width={Math.max(0,684-boundary)} height="155" fill="var(--accent)" opacity=".07"/>
 <path d={'M36 '+y(0n)+'H684'} stroke="var(--muted)" strokeDasharray="4 4" fill="none"/>
 <path d={'M'+boundary+' 10V166'} stroke="var(--muted)" strokeDasharray="3 4" fill="none"/>
 <path d={series(observed,0)} stroke="currentColor" strokeWidth="2.5" fill="none"/>
 <path d={series([observed.at(-1)!,...future],observed.length-1)} stroke="var(--accent)" strokeWidth="3" fill="none"/>
 <path d={series([observed.at(-1)!,...future.map(m=>({value:m.naive}))],observed.length-1)} stroke="var(--muted)" strokeDasharray="6 4" strokeWidth="2" fill="none"/>
 {labels.map((m,i)=>i===0||i===observed.length-1||i===labels.length-1?<text key={m.month_start} x={x(i)} y="188" textAnchor="middle" fill="var(--muted)" fontSize="11">{m.month_start.slice(0,7)}</text>:null)}
 </svg><p className="muted">Histórico: línea del texto · Previsión: línea de acento · Referencia constante: línea discontinua. Área sombreada: meses futuros.</p></div></section>
}
function ForecastResults({r,version}:{r:HistoricalForecast;version:string|null}){
 const a=r.analysis,fmt=(v:string|null|undefined)=>v==null||!r.currency_code?'—':formatFinancialAmount(v,r.currency_code)
 const q=new URLSearchParams({org:r.organization_id,end:r.end_month,target:r.options.target,history:String(r.options.history_months),horizon:String(r.options.horizon),...(version?{version}:{})})
 return <>
 <section className="panel"><h2>Diseño de evaluación temporal</h2><dl className="nx-eco-facts"><div><dt>Entrenamiento mínimo</dt><dd>{r.design.minimum_training_months} meses</dd></div><div><dt>Ventanas de selección</dt><dd>{r.design.development_origins}</dd></div><div><dt>Último mes de desarrollo</dt><dd>{r.design.development_end_month.slice(0,7)}</dd></div><div><dt>Validación final reservada</dt><dd>{r.design.holdout_months} meses desde {r.design.holdout_start_month.slice(0,7)}</dd></div></dl>{r.blockers.map(b=><p key={b} role="alert">{blockers[b]??b}</p>)}<p>Los candidatos se seleccionan con ventanas de desarrollo que excluyen los últimos meses reservados. Las ventanas de desarrollo pueden solaparse; no son observaciones independientes.</p></section>
 {a&&<>
 <section className="panel"><h2>Modelo seleccionado por error histórico</h2><p><strong>{forecastModels[a.selected_model]}</strong>. Se eligió el menor error absoluto total en las mismas ventanas y plazos, con desempate por orden fijo de modelos. La validación final no interviene en esta elección.</p>
 <NexusDataTable label="Modelos candidatos" columns={[{label:'Orden'},{label:'Método'},{label:'Observaciones',numeric:true},{label:'MAE',numeric:true},{label:'Sesgo medio',numeric:true},{label:'Error máximo',numeric:true},{label:'WAPE',numeric:true}]} rows={a.candidates.map(c=>({id:c.model,search:forecastModels[c.model],cells:[c.rank,forecastModels[c.model],c.score.observations,fmt(c.score.mean_absolute_error),fmt(c.score.mean_signed_error),fmt(c.score.maximum_absolute_error),wape(c.score)]}))}/>
 <details><summary>Errores de desarrollo por plazo</summary><NexusDataTable label="Evaluación por plazo y método" columns={[{label:'Método'},{label:'Mes futuro',numeric:true},{label:'Observaciones',numeric:true},{label:'MAE',numeric:true},{label:'Sesgo medio',numeric:true},{label:'Error máximo',numeric:true}]} rows={a.candidates.flatMap(c=>c.by_lead.map(s=>({id:c.model+':'+s.lead,search:forecastModels[c.model],cells:[forecastModels[c.model],s.lead,s.observations,fmt(s.mean_absolute_error),fmt(s.mean_signed_error),fmt(s.maximum_absolute_error)]})))}/></details>
 <p>MAE: error absoluto medio. Sesgo: previsión menos observado. WAPE: suma del error absoluto dividida por suma de los valores absolutos observados; no se calcula con denominador cero.</p></section>
 <section className="panel"><h2>Validación final fuera de la selección</h2><MoneyCards currency={r.currency_code??'COP'} items={[{label:'MAE del modelo',value:a.holdout.selected_score.mean_absolute_error,tone:'primary'},{label:'MAE referencia constante',value:a.holdout.naive_score.mean_absolute_error},{label:'Sesgo del modelo',value:a.holdout.selected_score.mean_signed_error}]}/><p role="status">{a.holdout.comparison==='lower_absolute_error'?'El modelo seleccionado obtuvo menor error absoluto que la referencia en este bloque.':a.holdout.comparison==='higher_absolute_error'?'El modelo seleccionado obtuvo mayor error que la referencia constante. La evidencia no respalda una mejora en este bloque.':'Ambos métodos obtuvieron el mismo error absoluto en este bloque.'} Es una única trayectoria histórica reservada, no una garantía de precisión futura.</p>
 <NexusDataTable label="Meses reservados" columns={[{label:'Mes'},{label:'Observado',numeric:true},{label:'Previsión sin conocer el mes',numeric:true},{label:'Referencia constante',numeric:true},{label:'Error firmado',numeric:true}]} rows={a.holdout.rows.map(m=>({id:m.month_start,search:m.month_start,cells:[m.month_start.slice(0,7),fmt(m.actual),fmt(m.forecast),fmt(m.naive),fmt(m.signed_error)]}))}/></section>
 <ForecastChart r={r}/>
 <section className="panel"><h2>Previsión condicionada del indicador</h2><MoneyCards currency={r.currency_code??'COP'} items={[{label:'Total del horizonte',value:a.forecast_total,tone:'primary'},{label:'Total referencia constante',value:a.naive_total}]}/><p>El método elegido se recalcula con toda la historia disponible después de la validación. Los valores negativos se conservan; este indicador aislado no constituye un estado financiero proyectado conciliado.</p>
 <NexusDataTable label="Previsión mensual" columns={[{label:'Mes'},{label:'Modelo seleccionado',numeric:true},{label:'Referencia constante',numeric:true},{label:'Diferencia',numeric:true},{label:'Mínimo entre modelos',numeric:true},{label:'Máximo entre modelos',numeric:true},{label:'Evaluación del plazo'}]} rows={a.forecast.map(m=>({id:m.month_start,search:m.month_start,cells:[m.month_start.slice(0,7),fmt(m.forecast),fmt(m.naive),fmt(m.delta_naive),fmt(m.candidate_min),fmt(m.candidate_max),m.validated_lead?'Plazo evaluado históricamente':'Extrapolación sin validación al mismo plazo']}))}/><details><summary>Trayectorias de todos los métodos</summary><NexusDataTable label="Desacuerdo de modelos por período" columns={[{label:'Mes'},...a.candidate_forecasts.map(c=>({label:forecastModels[c.model],numeric:true}))]} rows={a.forecast.map((m,i)=>({id:m.month_start,search:m.month_start,cells:[m.month_start.slice(0,7),...a.candidate_forecasts.map(c=>fmt(c.values[i]))]}))}/><NexusDataTable label="Totales por método" columns={[{label:'Modelo'},{label:'Total del horizonte',numeric:true}]} rows={a.candidate_forecasts.map(c=>({id:c.model,search:forecastModels[c.model],cells:[forecastModels[c.model],fmt(c.total)]}))}/></details><p>El mínimo y máximo reflejan únicamente desacuerdo entre los métodos considerados, no un intervalo probabilístico ni límites de pérdidas. No se generan probabilidades, intervalos de confianza ni modificaciones automáticas del presupuesto. <Link href={'/finance/intelligence/scenarios?org='+r.organization_id}>Usar escenarios prospectivos para construir estados completos.</Link></p><p>Huella de entrada: <code>{a.input_sha256}</code></p></section>
 </>}
 <section className="panel"><h2>Fuentes contables y cobertura</h2><NexusDataTable label="Histórico de entrenamiento y validación" columns={[{label:'Mes'},{label:'Uso temporal'},{label:'Estado'},{label:'Valor',numeric:true},{label:'Versión'}]} rows={r.source_months.map(m=>({id:m.month_start,search:m.month_start+' '+states[m.status],cells:[m.month_start.slice(0,7),m.month_start>=r.design.holdout_start_month?'Validación final':'Desarrollo',states[m.status]??m.status,fmt(m.value),m.period_id&&m.classification_version_id?<Link href={'/finance/intelligence?'+new URLSearchParams({org:r.organization_id,period:m.period_id,version:m.classification_version_id})}>v{m.revision} · consultar</Link>:'—']}))}/><Link href={'/api/financial-intelligence/forecast?'+q}>Consultar datos, resultados y evaluación exactos (JSON)</Link></section>
 </>
}
export default async function ForecastPage({searchParams}:{searchParams:Promise<Record<string,string|string[]|undefined>>}){
 const raw=await searchParams,q=new URLSearchParams()
 for(const [k,v] of Object.entries(raw)){if(Array.isArray(v))for(const item of v)q.append(k,item);else if(typeof v==='string')q.append(k,v)}
 const client=await supabase(),{data:{user},error}=await client.auth.getUser()
 if(error||!user)redirect('/')
 const members=await client.from('memberships').select('organization_id').eq('user_id',user.id).eq('active',true).in('role',['owner','admin','accountant'])
 if(members.error)return <main className="workspace"><p role="alert">No se pudieron verificar permisos.</p></main>
 const requested=q.get('org'),member=requested?members.data?.find(m=>m.organization_id===requested):members.data?.length===1?members.data[0]:undefined
 if(!member||q.getAll('org').length>1)return <main className="workspace"><h1>Selecciona una empresa autorizada</h1><Link href="/">Mis empresas</Link></main>
 const org=member.organization_id
 const [company,closed]=await Promise.all([client.from('organizations').select('name').eq('id',org).single(),client.from('ledger_close_snapshots').select('month_start').eq('organization_id',org).order('month_start',{ascending:false}).limit(120)])
 const options=closed.data??[],end=q.get('end')??options[0]?.month_start??'',version=q.get('version')
 let policy=defaults,result:HistoricalForecast|null=null,failed=false
 try{
  if(company.error||closed.error||['end','version','evaluate'].some(k=>q.getAll(k).length>1))throw Error('source or scope')
  policy=parseForecastOptions(q)
  if(q.has('evaluate')){
   if(q.get('evaluate')!=='1'||!options.some(o=>o.month_start===end)||(version!==null&&!uuid.test(version)))throw Error('scope')
   monthWindow(end,policy.history_months)
   result=await loadHistoricalForecast(client,org,end,policy,version)
  }
 }catch{failed=true}
 return <div className="shell"><aside><span className="brand">AGRODESPACHO</span><small>FINANCIAL INTELLIGENCE 360</small><nav><Link href={'/finance/intelligence?org='+org}>Estados históricos</Link><Link href={'/finance/intelligence/benchmark?org='+org}>Benchmark histórico</Link><Link href={'/finance/intelligence/macro?org='+org}>Inteligencia macroeconómica</Link><Link aria-current="page" href={'/finance/intelligence/forecast?org='+org}>Modelos predictivos</Link><Link href={'/?org='+org}>Centro de operaciones</Link></nav></aside><main className="workspace"><header><div><small>{company.data?.name}</small><h1>Modelos predictivos financieros</h1><p>Previsión temporal de indicadores históricos aprobados.</p></div></header>
 <FinancialHero eyebrow="NEXUS / PREDICTIVE INTELLIGENCE" title="Proyecta con disciplina temporal." description="Compara métodos simples, separa selección y validación, y conserva la trazabilidad de las cifras. El modelo no sustituye los escenarios de partida doble." stats={[{label:'Historia',value:policy.history_months+' meses'},{label:'Horizonte',value:policy.horizon+' meses'},{label:'Modelo',value:result?.analysis?forecastModels[result.analysis.selected_model]:null}]}/>
 <section className="panel"><h2>Configurar previsión</h2>{options.length?<form method="get"><input type="hidden" name="org" value={org}/><input type="hidden" name="evaluate" value="1"/><div className="op-grid"><label>Último mes cerrado<select name="end" defaultValue={end} required>{options.map(m=><option key={m.month_start} value={m.month_start}>{m.month_start.slice(0,7)}</option>)}</select></label><label>Indicador<select name="target" defaultValue={policy.target}>{Object.entries(forecastTargets).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label><label>Meses históricos<select name="history" defaultValue={policy.history_months}>{[18,24,30,36].map(n=><option key={n} value={n}>{n}</option>)}</select></label><label>Horizonte de previsión<select name="horizon" defaultValue={policy.horizon}>{[1,3,6,12].map(n=><option key={n} value={n}>{n} meses</option>)}</select></label></div><button>Evaluar y proyectar</button></form>:<p>Completa los cierres contables para habilitar esta herramienta.</p>}<p>El plazo de evaluación es de hasta seis meses. Para horizontes de seis o doce meses se requieren al menos 26 meses comparables. Los plazos posteriores a seis meses se identifican como extrapolaciones.</p>{version&&<p>La consulta actual utiliza una versión fijada del último mes. Al aplicar filtros nuevos se seleccionará la versión aprobada predeterminada.</p>}{failed&&<p role="alert">No se pudo preparar el modelo solicitado. Verifica las fuentes y los filtros.</p>}</section>
 {result&&<ForecastResults r={result} version={version}/>}
 </main></div>
}
