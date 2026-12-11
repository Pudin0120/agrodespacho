import type {SectorComparisonRow} from './sector-benchmark.mjs'
const pct=(v:string|null)=>v===null?'—':v+' %'
export function SectorPosition({row}:{row:SectorComparisonRow}){
 const median=Number(row.median),actual=row.company===null?null:Number(row.company),lower=row.p25===null?null:Number(row.p25),upper=row.p75===null?null:Number(row.p75)
 const values=[median,actual,lower,upper].filter((v):v is number=>v!==null&&Number.isFinite(v))
 const min=Math.min(...values),max=Math.max(...values)
 const x=(v:number)=>max===min?160:24+(v-min)/(max-min)*272
 return <article className="nx-eco-card"><h3>{row.label}</h3><div><span className="muted">Empresa</span><div className="nx-eco-big">{pct(row.company)}</div></div>
 {actual!==null&&Number.isFinite(actual)&&<svg viewBox="0 0 320 66" width="100%" aria-hidden="true" focusable="false">
 <path d="M24 33H296" stroke="var(--line)" strokeWidth="2"/>
 {lower!==null&&upper!==null&&<><path d={'M'+x(lower)+' 33H'+x(upper)} stroke="var(--accent)" strokeWidth="12" strokeLinecap="round" opacity=".22"/><path d={'M'+x(lower)+' 25V41 M'+x(upper)+' 25V41'} stroke="var(--accent)" strokeWidth="2"/></>}
 <path d={'M'+x(median)+' 17V49'} stroke="currentColor" strokeWidth="2" strokeDasharray="4 3"/>
 <path d={'M'+x(actual)+' 33V10'} stroke="var(--accent)" strokeWidth="2"/><circle cx={x(actual)} cy="10" r="5" fill="var(--accent)"/>
 </svg>}
 <dl className="nx-eco-facts"><div><dt>Mediana</dt><dd>{pct(row.median)}</dd></div><div><dt>Rango P25 a P75</dt><dd>{row.p25!==null&&row.p75!==null?pct(row.p25)+' a '+pct(row.p75):'No publicado'}</dd></div><div><dt>Diferencia a mediana</dt><dd>{row.delta_median_pp===null?'—':row.delta_median_pp+' pp'}</dd></div><div><dt>Empresas en muestra</dt><dd>{new Intl.NumberFormat('es-CO').format(row.sample_count)}</dd></div></dl>
 {row.company===null&&<p>Indicador no calculable para la empresa en el período.</p>}
 </article>
}
