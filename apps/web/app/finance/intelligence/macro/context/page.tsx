import Link from 'next/link'
import {redirect} from 'next/navigation'
import {supabase} from '../../../../../lib/supabase'
import {contextWindow,loadMacroContext,type ContextCount,type ContextSeries} from '../../../../../features/financial-intelligence/macro-context.mjs'
import {FinancialHero} from '../../../../../features/finance/nexus-finance'
import {NexusDataTable} from '../../../../../features/design/nexus-data-table'
import '../../../../operations/operations.css'
export const dynamic='force-dynamic'
const fmt=new Intl.NumberFormat('es-CO',{maximumFractionDigits:3})
const statuses:Record<string,string>={reported:'Publicado',not_reported:'Sin observación',missing_response_year:'Año ausente',source_unavailable:'Fuente no disponible'}
const value=(v:number|null,unit:ContextSeries['unit'])=>v===null?'—':fmt.format(v)+(unit==='percent'?' %':' COP/USD')
function ContextChart({s}:{s:ContextSeries}){
 const valid=s.observations.filter(o=>o.value!==null)
 if(!valid.length)return <p role="status">No existen valores para representar en el intervalo.</p>
 const width=640,height=176,min=Math.min(0,...valid.map(o=>o.value!)),max=Math.max(0,...valid.map(o=>o.value!))
 const x=(i:number)=>30+i*580/Math.max(1,s.observations.length-1)
 const y=(v:number)=>max===min?height/2:16+(max-v)*136/(max-min)
 const points=s.observations.map((o,i)=>o.value===null?null:{x:x(i),y:y(o.value)})
 const segments=points.flatMap((p,i)=>i>0&&p&&points[i-1]?[{key:i,a:points[i-1]!,b:p}]:[])
 return <div className="nx-eco-chart"><div className="nx-eco-head"><small>{value(max,s.unit)}</small><small>Observaciones anuales</small></div><svg viewBox={'0 0 '+width+' '+height} role="img" aria-label={s.label+'; consulta la tabla de datos para valores exactos.'}>
 <path d={'M30 '+y(0)+'H610'} stroke="var(--muted)" strokeWidth="1" strokeDasharray="4 4"/>
 {segments.map(l=><path key={l.key} d={'M'+l.a.x+' '+l.a.y+'L'+l.b.x+' '+l.b.y} fill="none" stroke="var(--accent)" strokeWidth="3"/>)}
 {points.map((p,i)=>p?<circle key={s.observations[i].year} cx={p.x} cy={p.y} r="4" fill="var(--accent)"/>:null)}
 {s.observations.map((o,i)=>i===0||i===s.observations.length-1||i%5===0?<text key={o.year} x={x(i)} y="171" fill="var(--muted)" textAnchor="middle" fontSize="12">{o.year}</text>:null)}
 </svg><small>{value(min,s.unit)} · Los años sin observación interrumpen la línea. Escala propia de cada serie.</small></div>
}
function ContextCard({s}:{s:ContextSeries}){
 return <article className="nx-eco-card"><div><span className="nx-bi-eyebrow">{s.code} · COLOMBIA</span><h2>{s.label}</h2></div><p>{s.detail}</p><div className="nx-eco-big">{value(s.latest?.value??null,s.unit)}</div><p>{s.latest?'Último año disponible dentro del filtro: '+s.latest.year:s.status==='source_unavailable'?'Fuente no disponible':'Sin observaciones publicadas'}</p>
 <dl className="nx-eco-facts"><div><dt>Cambio frente al año anterior</dt><dd>{s.change===null?'—':fmt.format(s.change)+(s.unit==='cop_per_usd'?' %':' pp')}</dd></div><div><dt>Actualización del conjunto</dt><dd>{s.dataset_updated_on??'No informada'}</dd></div><div><dt>Cobertura</dt><dd>{s.observations.filter(o=>o.status==='reported').length}/{s.observations.length} años</dd></div></dl>
 <ContextChart s={s}/><details><summary>Observaciones y disponibilidad</summary><NexusDataTable label={s.label} columns={[{label:'Año'},{label:'Valor',numeric:true},{label:'Estado'}]} rows={s.observations.map(o=>({id:String(o.year),search:String(o.year),cells:[o.year,value(o.value,s.unit),statuses[o.status]??o.status]}))}/></details>
 <div className="op-buttons"><a href={s.metadata_url} target="_blank" rel="noreferrer">Metadatos del indicador ↗</a><a href={s.source_url} target="_blank" rel="noreferrer">Consulta original ↗</a></div></article>
}
export default async function MacroContextPage({searchParams}:{searchParams:Promise<{org?:string;end?:string;years?:string}>}){
 const p=await searchParams,client=await supabase(),{data:{user},error}=await client.auth.getUser()
 if(error||!user)redirect('/')
 const members=await client.from('memberships').select('organization_id').eq('user_id',user.id).eq('active',true).in('role',['owner','admin','accountant'])
 if(members.error)return <main className="workspace"><p role="alert">No se pudieron verificar los permisos.</p></main>
 const member=p.org?members.data?.find(m=>m.organization_id===p.org):members.data?.length===1?members.data[0]:undefined
 if(!member)return <main className="workspace"><h1>Selecciona una empresa autorizada</h1><Link href="/">Mis empresas</Link></main>
 const org=member.organization_id,now=new Date(),latestYear=now.getUTCFullYear()-1,yearText=p.end??String(latestYear),countText=p.years??'10'
 const end=Number(yearText),count=Number(countText) as ContextCount
 const href=(extra:Record<string,string>={})=>'/finance/intelligence/macro/context?'+new URLSearchParams({org,...extra})
 try{
  if(Object.values(p).some(Array.isArray)||!/^\d{4}$/.test(yearText)||!['5','10','15','20'].includes(countText)||end>latestYear)throw Error('invalid filters')
  contextWindow(end,count)
 }catch{return <main className="workspace"><p role="alert">El intervalo solicitado no es válido.</p><Link href={href()}>Restablecer filtros</Link></main>}
 const result=await loadMacroContext(end,count,{now}),available=result.series.filter(s=>s.status==='available').length
 return <div className="shell"><aside><span className="brand">AGRODESPACHO</span><small>FINANCIAL INTELLIGENCE 360</small><nav><Link href={'/finance/intelligence?org='+org}>Estados históricos</Link><Link href={'/finance/intelligence/macro?org='+org}>Simulador macroeconómico</Link><Link aria-current="page" href={href({end:String(end),years:String(count)})}>Contexto económico de Colombia</Link><Link href={'/?org='+org}>Centro de operaciones</Link></nav></aside><main className="workspace"><header><div><h1>Contexto macroeconómico de Colombia</h1><p>Series públicas de World Development Indicators · Banco Mundial.</p></div></header>
 <FinancialHero eyebrow="NEXUS / ECONOMIC OBSERVATORY" title="El entorno, con datos verificables." description="Observaciones históricas anuales de fuentes externas. No se confunden con precios agrícolas diarios, previsiones, tasas contractuales ni hipótesis internas del ERP." stats={[{label:'Indicadores disponibles',value:available+' / '+result.series.length},{label:'Intervalo',value:result.start_year+' — '+result.end_year},{label:'Estado',value:result.status==='available'?'Disponible':result.status==='partial'?'Parcial':'No disponible'}]}/>
 <section className="panel"><h2>Período de observación</h2><form method="get"><input type="hidden" name="org" value={org}/><div className="op-grid"><label>Último año completo<input name="end" type="number" min={1964} max={latestYear} step={1} defaultValue={end} required/></label><label>Años<select name="years" defaultValue={String(count)}>{[5,10,15,20].map(n=><option key={n} value={n}>{n}</option>)}</select></label></div><button>Consultar series</button></form><p>La actualización del conjunto corresponde a los metadatos del proveedor, no a la fecha exacta de publicación de cada dato. Las series pueden revisarse y tener rezagos distintos. Consulta: {result.retrieved_at}.</p>{result.status!=='available'&&<p role="status">Algunas series no se pudieron consultar o no contienen observaciones. No se sustituyen por ceros ni estimaciones.</p>}</section>
 <div className="nx-eco-card-grid">{result.series.map(s=><ContextCard key={s.key} s={s}/>)}</div>
 <section className="panel"><h2>Utilizar el contexto en la planificación</h2><p>Estas cifras sirven como evidencia histórica. Para transformarlas en cambios futuros de precios, demanda, insumos o costos debes declarar explícitamente tus hipótesis y su transmisión a la empresa. No se extrapolan automáticamente.</p><div className="op-buttons"><Link href={'/finance/intelligence/macro?org='+org}>Abrir simulador macroeconómico →</Link><Link href={'/api/financial-intelligence/macro-context?'+new URLSearchParams({org,end:String(end),years:String(count)})}>Descargar vista exacta (JSON)</Link></div></section>
 </main></div>
}
