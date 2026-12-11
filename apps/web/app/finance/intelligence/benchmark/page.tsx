import Link from 'next/link'
import {redirect} from 'next/navigation'
import {supabase} from '../../../../lib/supabase'
import {loadHistoricalBenchmark,validateBenchmarkWindow,type BenchmarkComparison,type BenchmarkMonths,type HistoricalBenchmark,type BenchmarkPeriod} from '../../../../features/financial-intelligence/historical-benchmark.mjs'
import {FinancialHero} from '../../../../features/finance/nexus-finance'
import {formatFinancialAmount} from '../../../../features/finance/financial-model.mjs'
import {NexusDataTable} from '../../../../features/design/nexus-data-table'
import '../../../operations/operations.css'
export const dynamic='force-dynamic'
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const blockers:Record<string,string>={incomplete_continuity_window:'Faltan cierres o clasificaciones aprobadas en la ventana de continuidad.',currency_not_comparable:'No existe una moneda única comparable.',classification_or_continuity_changed:'Existen cambios de clasificación o discontinuidades contables.',unverified_source_revision:'No se pudo verificar la identidad de todas las revisiones.'}
const states:Record<string,string>={approved:'Aprobado',no_close_snapshot:'Sin cierre',no_approved_classification:'Sin clasificación aprobada'}
function Coverage({label,period,org}:{label:string;period:BenchmarkPeriod;org:string}){
 return <section className="panel"><h3>{label} · {period.start_month.slice(0,7)} — {period.end_month.slice(0,7)}</h3><p>{period.approved_months} de {period.expected_months} meses aprobados.</p><progress className="nx-eco-meter" value={period.approved_months} max={period.expected_months} aria-label={'Cobertura '+label}/><NexusDataTable label={'Fuentes '+label} columns={[{label:'Mes'},{label:'Estado'},{label:'Moneda'},{label:'Revisión'}]} rows={period.months.map(m=>({id:m.month_start,search:m.month_start+' '+states[m.status],cells:[m.month_start.slice(0,7),states[m.status]??m.status,m.currency_code??'—',m.period_id&&m.classification_version_id?<Link href={'/finance/intelligence?'+new URLSearchParams({org,period:m.period_id,version:m.classification_version_id})}>v{m.revision} · consultar</Link>:'—']}))}/></section>
}
export default async function BenchmarkPage({searchParams}:{searchParams:Promise<{org?:string;end?:string;months?:string;comparison?:string;version?:string}>}){
 const p=await searchParams,client=await supabase(),{data:{user},error}=await client.auth.getUser()
 if(error||!user)redirect('/')
 const m=await client.from('memberships').select('organization_id').eq('user_id',user.id).eq('active',true).in('role',['owner','admin','accountant'])
 if(m.error)return <main className="workspace"><p role="alert">No fue posible verificar los permisos.</p><Link href="/">Volver</Link></main>
 const member=p.org?m.data?.find(x=>x.organization_id===p.org):m.data?.length===1?m.data[0]:undefined
 if(!member)return <main className="workspace"><h1>Selecciona una empresa autorizada</h1><Link href="/">Mis empresas</Link></main>
 const org=member.organization_id
 const [company,closed]=await Promise.all([client.from('organizations').select('name').eq('id',org).single(),client.from('ledger_close_snapshots').select('month_start').eq('organization_id',org).order('month_start',{ascending:false}).limit(120)])
 if(company.error||!company.data||closed.error)return <main className="workspace"><p role="alert">No se pudieron consultar las fuentes contables.</p><Link href={'/finance/intelligence?org='+org}>Volver</Link></main>
 const options=closed.data??[],end=p.end??options[0]?.month_start??'',months=Number(p.months??'3') as BenchmarkMonths,comparison=(p.comparison??'previous') as BenchmarkComparison,version=p.version??null
 let result:HistoricalBenchmark|null=null,failed=false
 if(end)try{
  if(Object.values(p).some(Array.isArray)||!options.some(o=>o.month_start===end)||(version!==null&&!uuid.test(version)))throw Error('invalid filters')
  validateBenchmarkWindow(end,months,comparison)
  result=await loadHistoricalBenchmark(client,org,end,months,comparison,version)
 }catch{failed=true}
 const q=new URLSearchParams({org,end,months:String(months),comparison,...(version?{version}:{})})
 const fmt=(v:string|null,unit:string)=>v===null?'—':unit==='percent'?v+' %':result?.currency_code?formatFinancialAmount(v,result.currency_code):'—'
 const delta=(v:string|null,unit:string)=>v===null?'—':unit==='percent'?v+' pp':fmt(v,unit)
 return <div className="shell"><aside><span className="brand">AGRODESPACHO</span><small>FINANCIAL INTELLIGENCE 360</small><nav><Link href={'/finance/intelligence?org='+org}>Estados históricos</Link><Link aria-current="page" href={'/finance/intelligence/benchmark?'+q}>Benchmark histórico</Link><Link href={'/finance/intelligence/scenarios?org='+org}>Escenarios</Link><Link href={'/finance/intelligence/budgets?org='+org}>Presupuestos</Link><Link href={'/finance/intelligence/analysis?org='+org}>Decisiones</Link><Link href={'/?org='+org}>Centro de operaciones</Link></nav></aside><main className="workspace"><header><div><small>{company.data.name}</small><h1>Benchmark empresarial</h1><p>Comparación interna de períodos contables aprobados.</p></div></header>
 <FinancialHero eyebrow="NEXUS / PERFORMANCE INTELLIGENCE" title="Compara tu negocio consigo mismo." description="Separa movimientos acumulados, posiciones al cierre y márgenes. No se publican comparaciones si la continuidad, la clasificación o la moneda no son verificables." stats={[{label:'Meses verificados',value:result?.continuity.approved_months??null},{label:'Meses requeridos',value:result?.continuity.expected_months??null},{label:'Comparabilidad',value:result?.status==='comparable'?'Validada':'Pendiente'}]}/>
 <section className="panel"><h2>Horizonte de comparación</h2>{options.length?<form method="get"><input type="hidden" name="org" value={org}/><div className="op-grid"><label>Último mes del período<select name="end" defaultValue={end} required>{options.map(o=><option key={o.month_start} value={o.month_start}>{o.month_start.slice(0,7)}</option>)}</select></label><label>Duración de cada período<select name="months" defaultValue={String(months)}><option value="1">1 mes</option><option value="3">3 meses</option><option value="6">6 meses</option><option value="12">12 meses</option></select></label><label>Referencia<select name="comparison" defaultValue={comparison}><option value="previous">Período inmediatamente anterior</option><option value="prior_year">Mismos meses del año anterior</option></select></label></div><button type="submit">Comparar períodos</button></form>:<p>Completa los cierres contables y sus clasificaciones para iniciar el análisis.</p>}{version&&<p>Se solicitó una versión específica del último mes. Al volver a aplicar los filtros se utilizará la versión aprobada predeterminada.</p>}{failed&&<p role="alert">No se pudo preparar la comparación solicitada. Revisa los filtros y la disponibilidad del módulo.</p>}</section>
 {result&&<><section className="panel"><h2>Continuidad de las fuentes</h2><p>{result.continuity.approved_months} de {result.continuity.expected_months} meses aprobados entre {result.continuity.start_month.slice(0,7)} y {result.continuity.end_month.slice(0,7)}.</p>{result.blockers.map(b=><p key={b} role="alert">{blockers[b]??b}</p>)}{result.status==='blocked'&&<p>Las cifras comparativas permanecen bloqueadas hasta verificar todos los meses, incluidos los intermedios.</p>}</section>
 <div className="nx-eco-card-grid"><Coverage label="Referencia" period={result.reference} org={org}/><Coverage label="Actual" period={result.current} org={org}/></div>
 {result.metrics&&<section className="panel"><h2>Desempeño comparativo</h2><p>Los flujos se suman; los saldos corresponden al último mes de cada período. Los márgenes se calculan a partir de los totales, no del promedio de porcentajes mensuales.</p><NexusDataTable label="Comparación de indicadores" columns={[{label:'Indicador'},{label:'Referencia',numeric:true},{label:'Actual',numeric:true},{label:'Diferencia',numeric:true},{label:'Variación relativa',numeric:true}]} rows={result.metrics.map(r=>({id:r.key,search:r.label,cells:[r.label,fmt(r.reference,r.unit),fmt(r.actual,r.unit),delta(r.delta,r.unit),r.relative_change_percent===null?'—':r.relative_change_percent+' %']}))}/><p>La variación relativa solo se calcula para importes con referencia positiva. Las diferencias entre porcentajes se expresan en puntos porcentuales.</p></section>}
 <section className="panel"><h2>Fuente de análisis</h2><p>Comparación interna, no representa una posición frente a empresas externas ni modifica los libros contables.</p><Link href={'/api/financial-intelligence/benchmark?'+q}>Consultar resultado y revisiones exactas (JSON)</Link></section></>}
 </main></div>
}
