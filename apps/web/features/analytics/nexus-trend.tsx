'use client'
import {useId,useMemo,useState} from 'react'
import type {Daily} from './types'
import {barGeometry,signedScale,trendRows,type TrendMetric} from './dashboard-model.mjs'

const metrics:Record<TrendMetric,{label:string;detail:string}>={
 known_contribution:{label:'Contribución',detail:'Contribución conocida; no representa utilidad neta.'},
 direct_sales:{label:'Ventas propias',detail:'Valor aceptado de mercancía propia, no necesariamente recaudado.'},
 commissions:{label:'Comisiones',detail:'Ingresos de intermediación aprobados.'}
}
export function NexusTrend({daily,currency}:{daily:Daily[];currency:string}){
 const id=useId()
 const [metric,setMetric]=useState<TrendMetric>('known_contribution')
 const [limit,setLimit]=useState(30)
 const [selected,setSelected]=useState<string|null>(null)
 const rows=useMemo(()=>trendRows(daily,metric,limit),[daily,metric,limit])
 const scale=signedScale(rows)
 const money=(n:number|null)=>n===null?'Sin valor':new Intl.NumberFormat('es-CO',{style:'currency',currency,maximumFractionDigits:2}).format(n)
 const active=rows.find(r=>r.date===selected)
 const dateLabel=(day:string)=>new Intl.DateTimeFormat('es-CO',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'}).format(new Date(day+'T00:00:00Z'))
 return <section className="nx-bi-card nx-bi-chart" aria-labelledby={id+'-title'}>
  <div className="nx-bi-heading"><div><span className="nx-bi-eyebrow">SERIE TEMPORAL</span><h2 id={id+'-title'}>Pulso del negocio</h2></div><label className="nx-bi-range">Registros<select value={limit} onChange={e=>{setLimit(Number(e.target.value));setSelected(null)}}><option value={7}>Últimos 7</option><option value={14}>Últimos 14</option><option value={30}>Últimos 30</option><option value={60}>Últimos 60</option><option value={90}>Últimos 90</option></select></label></div>
  <div className="nx-bi-switch" role="group" aria-label="Indicador de tendencia">{(Object.keys(metrics) as TrendMetric[]).map(key=><button type="button" key={key} aria-pressed={metric===key} onClick={()=>{setMetric(key);setSelected(null)}}>{metrics[key].label}</button>)}</div>
  <p className="muted">{metrics[metric].detail} Días con operaciones dentro del filtro, no días consecutivos.</p>
  {rows.length?<><div className="nx-bi-axis" aria-hidden="true"><span>{scale.negative?money(-scale.negative):'0'}</span><span>{scale.positive?money(scale.positive):'0'}</span></div>
   <div className="nx-bi-series" role="group" aria-label="Valores diarios; selecciona un día para destacarlo">{rows.map(row=>{
    const geometry=barGeometry(row.value,scale)
    return <button type="button" className="nx-bi-row" key={row.date} aria-pressed={active?.date===row.date} aria-label={dateLabel(row.date)+': '+money(row.value)} onClick={()=>setSelected(active?.date===row.date?null:row.date)}><span className="nx-bi-date">{row.date.slice(5)}</span><span className="nx-bi-track" aria-hidden="true"><span className="nx-bi-zero" style={{left:geometry.zero+'%'}}/>{row.value===null?<span className="nx-bi-missing">—</span>:<span className={'nx-bi-bar '+(row.value<0?'is-negative':'is-positive')+(row.value===0?' is-zero':'')} style={{left:geometry.start+'%',width:geometry.width+'%'}}/>}</span><span className="nx-bi-row-value">{money(row.value)}</span></button>
   })}</div>
   <p className="nx-bi-selection" role="status">{active?dateLabel(active.date)+' · '+money(active.value):'Selecciona una fila para consultar el valor exacto.'}</p>
   <details className="nx-bi-data"><summary>Consultar tabla de datos</summary><div className="table-wrap" tabIndex={0} role="region" aria-label="Serie temporal en tabla"><table><thead><tr><th scope="col">Fecha</th><th scope="col">{metrics[metric].label}</th></tr></thead><tbody>{rows.map(r=><tr key={r.date}><td>{r.date}</td><td>{money(r.value)}</td></tr>)}</tbody></table></div></details>
  </>:<div className="nx-bi-empty"><span aria-hidden="true">—</span><p>Sin despachos terminados en el período.</p><small>Amplía el intervalo de fechas para consultar otros registros.</small></div>}
 </section>
}
