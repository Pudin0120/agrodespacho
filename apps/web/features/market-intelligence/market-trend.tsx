'use client'
import {useId,useState} from 'react'
import type {Point} from './engine.mjs'
import {NexusButton,NexusStatus} from '../design/primitives'
const number=(v:number|null)=>v===null?'No disponible':new Intl.NumberFormat('es-CO',{maximumFractionDigits:4}).format(v)
export function MarketTrend({points}:{points:Point[]}){
 const id=useId(),[selected,setSelected]=useState(''),[showMean,setShowMean]=useState(false)
 const active=points.find(p=>p.date===selected)??points.at(-1)
 if(!points.length||!active)return <p role="status">No hay observaciones para representar.</p>
 const values=points.flatMap(p=>[p.price,...(showMean&&p.ma7!==null?[p.ma7]:[])])
 const W=680,H=240,left=85,right=22,top=16,bottom=40,min=Math.min(...values),max=Math.max(...values),margin=Math.max((max-min)*.08,Math.abs(max)*.005,1)
 const lo=Math.max(0,min-margin),hi=max+margin,span=hi-lo
 const start=Date.parse(points[0].date+'T00:00:00Z'),end=Date.parse(points[points.length-1].date+'T00:00:00Z')
 const x=(date:string)=>start===end?(W+left-right)/2:left+(Date.parse(date+'T00:00:00Z')-start)/(end-start)*(W-left-right)
 const y=(n:number)=>H-bottom-(n-lo)/span*(H-top-bottom)
 return <section className="nx-market-trend" aria-labelledby={id+'-title'}>
  <div className="nx-bi-heading"><div><h3 id={id+'-title'}>Serie de precios observados</h3><p className="muted">COP/kg · No se rellenan fechas faltantes.</p></div><NexusButton variant="secondary" aria-pressed={showMean} onClick={()=>setShowMean(v=>!v)}>Media de 7 observaciones</NexusButton></div>
  <div className="nx-market-legend"><span><i/>Precio observado</span>{showMean&&<span><i className="mean"/>Media de 7 observaciones</span>}<span><i className="anomaly"/>Variación atípica</span></div>
  <svg role="img" aria-label="Evolución del precio observado en COP por kilogramo. Usa el selector inferior o la tabla para consultar valores." viewBox={'0 0 '+W+' '+H} width="100%">
   {Array.from({length:5},(_,i)=>{const v=lo+span*i/4;return <g key={i}><line x1={left} x2={W-right} y1={y(v)} y2={y(v)} stroke="currentColor" opacity=".15"/><text x={left-6} y={y(v)+4} textAnchor="end" fill="currentColor" fontSize="10">{number(v)}</text></g>})}
   {points.slice(1).map((p,i)=>p.gapDays===1?<g key={p.date}><line x1={x(points[i].date)} y1={y(points[i].price)} x2={x(p.date)} y2={y(p.price)} className="nx-eco-chart-line"/>{showMean&&p.ma7!==null&&points[i].ma7!==null&&<line x1={x(points[i].date)} y1={y(points[i].ma7!)} x2={x(p.date)} y2={y(p.ma7)} className="nx-market-mean-line"/>}</g>:null)}
   {showMean&&points.map(p=>p.ma7===null?null:<circle key={'mean'+p.date} cx={x(p.date)} cy={y(p.ma7)} r={2} className="nx-market-mean-point"/>)}
   {points.map(p=><circle key={p.date} cx={x(p.date)} cy={y(p.price)} r={p.anomaly?4:2.5} className="nx-eco-chart-point" data-anomaly={p.anomaly===true}><title>{p.date}: {number(p.price)} COP/kg</title></circle>)}
   <line x1={x(active.date)} x2={x(active.date)} y1={top} y2={H-bottom} className="nx-market-selected-line"/><circle cx={x(active.date)} cy={y(active.price)} r={6} className="nx-market-selected-point"/>
   <text x={left} y={H-10} fill="currentColor" fontSize="11">{points[0].date}</text>{points.length>1&&<text x={W-right} y={H-10} textAnchor="end" fill="currentColor" fontSize="11">{points.at(-1)?.date}</text>}
  </svg>
  <label>Observación seleccionada<select value={active.date} onChange={e=>setSelected(e.target.value)}>{[...points].reverse().map(p=><option key={p.date} value={p.date}>{p.date} · {number(p.price)} COP/kg</option>)}</select></label>
  <div className="nx-market-inspection" aria-live="polite"><div><small>Precio observado</small><strong>{number(active.price)} COP/kg</strong></div><div><small>Variación frente a la anterior</small><strong>{number(active.changePct)}{active.changePct===null?'':' %'}</strong></div><div><small>Media de 7 observaciones</small><strong>{number(active.ma7)}{active.ma7===null?'':' COP/kg'}</strong></div><div><small>Evaluación estadística</small><NexusStatus tone={active.anomaly?'warning':'neutral'}>{active.anomaly===null?'No evaluable':active.anomaly?'Atípica':'Sin alerta'}</NexusStatus></div></div>
  <p className="muted">Las líneas solo unen fechas consecutivas. La media se calcula sobre siete observaciones, no necesariamente siete días consecutivos. El punto seleccionado no es una predicción.</p>
 </section>
}
