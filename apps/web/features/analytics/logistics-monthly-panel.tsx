import Link from 'next/link'
import type {LogisticsEfficiency} from './logistics-efficiency.mjs'
import {NexusDataTable} from '../design/nexus-data-table'
import {LogisticsPagedTable} from './logistics-paged-table'
export function LogisticsMonthlyPanel({r,names}:{r:LogisticsEfficiency;names:Record<string,string>}){
 if(!r.summary)return null
 const fmt=(v:string|null,suffix='')=>v===null?'—':v+suffix
 const money=(v:string|null)=>fmt(v,' '+r.currency_code)
 const rate=(v:string|null)=>fmt(v,' '+r.currency_code+'/kg')
 const evidence=(filters:Record<string,string>)=>'/analytics/logistics-efficiency/evidence?'+new URLSearchParams({org:r.organization_id,...r.scope,...filters})
 const name=(k:string)=>k==='unassigned'?'Sin asignar':names[k]??k
 const values=r.months.map(m=>m.reviewed_cost_per_kg===null?null:Number(m.reviewed_cost_per_kg))
 const finite=values.filter((v):v is number=>v!==null&&Number.isFinite(v))
 const lo=Math.min(0,...finite),hi=Math.max(0,...finite)
 const x=(i:number)=>r.months.length===1?350:40+620*i/(r.months.length-1)
 const y=(v:number)=>hi===lo?90:12+145*(hi-v)/(hi-lo)
 const s=r.summary
 return <>
 <section className="panel"><h2>Evolución mensual de economía logística</h2><p>Los meses sin peso y costo revisados coincidentes se conservan sin indicador. Los meses parciales se identifican explícitamente; sus volúmenes no se extrapolan. Cada razón se calcula a partir de los importes y pesos del mismo mes.</p>
 {finite.length>0&&<div className="nx-eco-chart"><svg viewBox="0 0 700 195" role="img" aria-label="Costo logístico por kilogramo con insumos revisados; los valores exactos aparecen en la tabla"><path d={'M40 '+y(0)+'H660'} stroke="var(--muted)" strokeDasharray="4 4" fill="none"/>{values.map((v,i)=>v===null||!Number.isFinite(v)?null:<g key={r.months[i].month_start}>{i>0&&values[i-1]!==null&&Number.isFinite(Number(values[i-1]))&&<path d={'M'+x(i-1)+' '+y(values[i-1]!)+'L'+x(i)+' '+y(v)} stroke="var(--accent)" strokeWidth="2" fill="none" strokeDasharray={r.months[i].partial_calendar_month||r.months[i-1].partial_calendar_month?'4 4':undefined}/>}<circle cx={x(i)} cy={y(v)} r="3.5" fill={r.months[i].partial_calendar_month?'var(--muted)':'var(--accent)'}/></g>)}{r.months.map((m,i)=>i===0||i===r.months.length-1||i%3===0?<text key={m.month_start} x={x(i)} y="182" fill="var(--muted)" textAnchor="middle" fontSize="11">{m.month_start.slice(0,7)}</text>:null)}</svg><p>Escala: {lo.toFixed(2)} a {hi.toFixed(2)} {r.currency_code}/kg. Trazos discontinuos: intervalos que incluyen un mes parcial.</p></div>}
 <NexusDataTable label="Indicadores logísticos mensuales" columns={[{label:'Mes'},{label:'Cobertura temporal'},{label:'Partidas'},{label:'Peso conocido',numeric:true},{label:'Costo conocido',numeric:true},{label:'Costo/kg coincidente',numeric:true},{label:'Costo/kg revisado',numeric:true},{label:'Contribución/kg',numeric:true},{label:'Cobertura revisada'},{label:'Evidencia'}]} rows={r.months.map(m=>({id:m.month_start,search:m.month_start,cells:[m.month_start.slice(0,7),m.partial_calendar_month?'Parcial':'Mes calendario completo',m.items,fmt(m.known_weight_kg,' kg'),money(m.known_cost),rate(m.cost_per_kg),rate(m.reviewed_cost_per_kg),rate(m.contribution_per_kg),m.reviewed_paired_items+' / '+m.items,<Link href={evidence({month:m.month_start,reason:'all'})}>Ver partidas</Link>]}))}/>
 <p>El costo unitario de todo el período no es el promedio de los ratios mensuales.</p></section>
 <section className="panel"><h2>Calidad de los datos de costo y peso</h2><p><Link href={evidence({reason:'flagged'})}>Consultar partidas con observaciones →</Link></p><dl className="nx-eco-facts"><div><dt>Sin peso positivo</dt><dd>{s.missing_weight_items}</dd></div><div><dt>Sin costo conocido</dt><dd>{s.missing_cost_items}</dd></div><div><dt>Sin ambos</dt><dd>{s.missing_both_items}</dd></div><div><dt>Costos con signo negativo</dt><dd>{s.negative_cost_items}</dd></div><div><dt>Sin revisión completa</dt><dd>{s.unreviewed_items}</dd></div><div><dt>Costo conocido sin peso positivo</dt><dd>{money(s.unpaired_known_cost)}</dd></div></dl><p>Las categorías de calidad pueden superponerse. Los costos negativos se conservan como ajustes registrados; no se corrigen ni eliminan automáticamente. El costo conocido sin peso queda fuera del costo por kg.</p>
 <LogisticsPagedTable label="Cobertura por grupo" columns={[{label:'Grupo'},{label:'Partidas'},{label:'Sin peso'},{label:'Sin costo'},{label:'Sin ambos'},{label:'Costo negativo'},{label:'Sin revisión'},{label:'Costo conocido sin peso',numeric:true},{label:'Evidencia'}]} rows={r.groups.map(g=>({id:g.key,search:name(g.key)+' '+g.key,cells:[name(g.key),g.items,g.missing_weight_items,g.missing_cost_items,g.missing_both_items,g.negative_cost_items,g.unreviewed_items,money(g.unpaired_known_cost),<Link href={evidence({group:g.key,reason:'flagged'})}>Ver observaciones</Link>]}))}/></section>
 </>
}
