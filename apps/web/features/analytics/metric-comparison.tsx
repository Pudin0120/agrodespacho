'use client'
import {useId,useMemo,useState} from 'react'
import {finiteNumber,signedScale,barGeometry} from './dashboard-model.mjs'
import {NexusButton} from '../design/primitives'
export type ComparisonMetric={key:string;label:string;unit:'money'|'number'|'percent'|'kg'|'days';detail?:string}
export type ComparisonRow={id:string;label:string;detail?:string;values:Record<string,number|string|null|undefined>}
type Sort='source'|'low'|'high'
export function MetricComparison({title,description,rows,metrics,currency='COP'}:{title:string;description:string;rows:ComparisonRow[];metrics:ComparisonMetric[];currency?:string}){
 const id=useId(),[metricKey,setMetricKey]=useState(metrics[0]?.key??''),[sort,setSort]=useState<Sort>('source'),[query,setQuery]=useState(''),[size,setSize]=useState(15),[selected,setSelected]=useState<string|null>(null)
 const metric=metrics.find(m=>m.key===metricKey)??metrics[0]
 const normalize=(s:string)=>s.normalize('NFD').replace(/\p{Diacritic}/gu,'').toLocaleLowerCase('es-CO')
 const all=useMemo(()=>{
  const terms=normalize(query).trim().split(/\s+/).filter(Boolean)
  const filtered=rows.filter(r=>terms.every(t=>normalize(r.label+' '+(r.detail??'')).includes(t))).map(r=>({...r,value:finiteNumber(r.values[metricKey])}))
  if(sort==='source')return filtered
  return filtered.sort((a,b)=>a.value===null?b.value===null?0:1:b.value===null?-1:sort==='low'?a.value-b.value:b.value-a.value)
 },[rows,metricKey,sort,query])
 if(!metric)return null
 const shown=all.slice(0,size),scale=signedScale(all.map(r=>({date:r.id,value:r.value}))),active=shown.find(r=>r.id===selected)
 const format=(n:number|null)=>n===null?'Sin dato':metric.unit==='money'?new Intl.NumberFormat('es-CO',{style:'currency',currency,maximumFractionDigits:4}).format(n):new Intl.NumberFormat('es-CO',{maximumFractionDigits:4}).format(n)+(metric.unit==='percent'?' %':metric.unit==='kg'?' kg':metric.unit==='days'?' días':'')
 return <section className="nx-bi-card nx-metric-comparison" aria-labelledby={id+'-title'}>
  <div className="nx-bi-heading"><div><span className="nx-bi-eyebrow">COMPARACIÓN DE REGISTROS</span><h3 id={id+'-title'}>{title}</h3><p className="muted">{description}</p></div></div>
  {metrics.length>1&&<div className="nx-bi-switch" role="group" aria-label="Indicador comparado">{metrics.map(m=><NexusButton key={m.key} variant="secondary" aria-pressed={metric.key===m.key} onClick={()=>{setMetricKey(m.key);setSelected(null)}}>{m.label}</NexusButton>)}</div>}
  <div className="nx-comparison-controls"><label>Buscar grupo<input type="search" value={query} maxLength={100} onChange={e=>{setQuery(e.target.value);setSelected(null)}} placeholder="Nombre o referencia"/></label><label>Orden<select value={sort} onChange={e=>{setSort(e.target.value as Sort);setSelected(null)}}><option value="source">Orden del informe</option><option value="low">Menor valor</option><option value="high">Mayor valor</option></select></label><label>Mostrar<select value={size} onChange={e=>{setSize(Number(e.target.value));setSelected(null)}}>{[15,30,60].map(n=><option key={n} value={n}>{n} registros</option>)}</select></label></div>
  <p className="muted" role="status">{shown.length} de {all.length} coincidencias · {rows.length} registros cargados. {metric.detail}</p>
  {shown.length?<><div className="nx-bi-axis" aria-hidden="true"><span>{format(-scale.negative)}</span><span>{format(scale.positive)}</span></div><div className="nx-bi-series nx-comparison-series" role="group" aria-label={metric.label}>{shown.map(r=>{const g=barGeometry(r.value,scale);return <button type="button" key={r.id} className="nx-bi-row" aria-pressed={active?.id===r.id} onClick={()=>setSelected(active?.id===r.id?null:r.id)} aria-label={r.label+': '+format(r.value)}><span className="nx-comparison-label">{r.label}{r.detail&&<small>{r.detail}</small>}</span><span className="nx-bi-track" aria-hidden="true"><span className="nx-bi-zero" style={{left:g.zero+'%'}}/>{r.value===null?<span className="nx-bi-missing">—</span>:<span className={'nx-bi-bar '+(r.value<0?'is-negative':'is-positive')+(r.value===0?' is-zero':'')} style={{left:g.start+'%',width:g.width+'%'}}/>}</span><span className="nx-bi-row-value">{format(r.value)}</span></button>})}</div><p className="nx-bi-selection" role="status">{active?active.label+' · '+metric.label+': '+format(active.value):'Selecciona un registro para consultar su valor.'}</p><p className="muted">La escala utiliza todos los registros coincidentes; un dato ausente no se representa como cero.</p><details className="nx-bi-data"><summary>Valores de los registros mostrados</summary><div className="table-wrap" role="region" aria-label={title} tabIndex={0}><table><thead><tr><th scope="col">Grupo</th><th scope="col">{metric.label}</th></tr></thead><tbody>{shown.map(r=><tr key={r.id}><th scope="row">{r.label}{r.detail?' · '+r.detail:''}</th><td>{format(r.value)}</td></tr>)}</tbody></table></div></details></>:<div className="nx-bi-empty"><p>{rows.length?'No hay coincidencias con la búsqueda.':'No hay registros para comparar.'}</p>{query&&<NexusButton variant="secondary" onClick={()=>setQuery('')}>Limpiar búsqueda</NexusButton>}</div>}
 </section>
}
