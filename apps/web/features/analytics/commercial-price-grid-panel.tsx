'use client'
import {useState,type FormEvent} from 'react'
import {analyzeCommercialPriceGrid,type CommercialPriceGrid,type CommercialStressResult} from './commercial-volume-stress.mjs'
import type {LogisticsEfficiency} from './logistics-efficiency.mjs'
import {NexusDataTable} from '../design/nexus-data-table'
const states={feasible:'Factible dentro del intervalo',logistics_limit:'Límite logístico incumplido',target_unreachable:'Meta no alcanzable en el intervalo'}
function adjustment(v:number|null){return v===null?'—':(v/100).toFixed(2)+' %'}
export function CommercialPriceGridPanel({source,stress}:{source:LogisticsEfficiency;stress:CommercialStressResult}){
 const [caseId,setCaseId]=useState(stress.cases[0]?.key??''),[volumes,setVolumes]=useState('-2000,-1000,0,1000,2000'),[low,setLow]=useState('-10000'),[high,setHigh]=useState('30000'),[result,setResult]=useState<CommercialPriceGrid|null>(null),[message,setMessage]=useState('')
 const fmt=(v:string|null|undefined,unit=' '+source.currency_code)=>v==null?'—':v+unit
 const reset=()=>{setResult(null);setMessage('')}
 function run(event:FormEvent<HTMLFormElement>){
  event.preventDefault();reset()
  try{
   const selected=stress.cases.find(c=>c.key===caseId)
   if(!selected||! /^-?\d{1,5}$/.test(low)||! /^-?\d{1,5}$/.test(high))throw Error('bounds')
   const tokens=volumes.split(',').map(v=>v.trim())
   if(tokens.length<1||tokens.length>12||tokens.some(v=>! /^-?\d{1,5}$/.test(v)))throw Error('volume')
   const {label,volume_bps,sales_price_bps,...assumptions}=selected.assumptions
   const {fixed_logistics_share_bps,minimum_contribution,maximum_logistics_cost}=stress.policy
   setResult(analyzeCommercialPriceGrid(source,{fixed_logistics_share_bps,minimum_contribution,maximum_logistics_cost,assumptions,volume_points:tokens.map(Number),minimum_price_bps:Number(low),maximum_price_bps:Number(high)}))
  }catch{setMessage('No se pudo calcular. Comprueba que los puntos sean distintos, enteros y estén entre −10000 y 30000 pb.')}
 }
 function save(){
  if(!result)return
  const url=URL.createObjectURL(new Blob([JSON.stringify(result,null,2)],{type:'application/json'})),a=document.createElement('a');a.href=url;a.download='agrodespacho-umbral-precio-'+source.scope.to+'.json';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000)
 }
 return <section className="panel"><h3>Umbral de precio según el volumen</h3><p>Calcula el menor ajuste entero de precio de venta propia que satisface la contribución mínima, para cada cambio de peso indicado. Se mantienen los demás ajustes de la alternativa seleccionada. No se estima elasticidad, demanda ni un precio de mercado.</p>
 <form method="post" className="operation-form" onSubmit={run}><div className="op-grid"><label>Hipótesis comunes de una alternativa<select value={caseId} onChange={e=>{setCaseId(e.target.value);reset()}}>{stress.cases.map(c=><option key={c.key} value={c.key}>{c.label}</option>)}</select></label><label>Cambios de volumen (pb separados por comas)<input required maxLength={90} value={volumes} onChange={e=>{setVolumes(e.target.value);reset()}}/></label><label>Ajuste mínimo de precio a explorar (pb)<input type="number" min={-10000} max={30000} step={1} required value={low} onChange={e=>{setLow(e.target.value);reset()}}/></label><label>Ajuste máximo de precio a explorar (pb)<input type="number" min={-10000} max={30000} step={1} required value={high} onChange={e=>{setHigh(e.target.value);reset()}}/></label></div><p>Hasta 12 puntos de volumen. El intervalo de precio es explícito; −10000 pb equivale a eliminar la venta propia y 30000 pb a multiplicar su precio por cuatro. Meta: {fmt(stress.policy.minimum_contribution)}. Costo logístico máximo: {stress.policy.maximum_logistics_cost===null?'Sin límite':fmt(stress.policy.maximum_logistics_cost)}.</p><button>Calcular umbrales</button></form>
 {message&&<p role="alert">{message}</p>}
 {result&&<>{result.status==='blocked'?<p role="alert">La base comercial no permite calcular umbrales con cobertura suficiente.</p>:<><NexusDataTable label="Umbral de precio por cambio de volumen" columns={[{label:'Cambio volumen'},{label:'Peso proyectado',numeric:true},{label:'Costo logístico',numeric:true},{label:'Contribución en precio mínimo',numeric:true},{label:'Contribución en precio máximo',numeric:true},{label:'Menor ajuste factible'},{label:'Contribución en umbral',numeric:true},{label:'Contribución en pb anterior',numeric:true},{label:'Estado'}]} rows={result.rows.map(row=>({id:String(row.volume_bps),search:String(row.volume_bps),cells:[adjustment(row.volume_bps),fmt(row.weight_kg,' kg'),fmt(row.logistics_cost),fmt(row.contribution_at_lower_bound),fmt(row.contribution_at_upper_bound),adjustment(row.minimum_feasible_price_bps),fmt(row.totals?.contribution),fmt(row.previous_price_contribution),states[row.status]+(row.price_sensitive?'':' · sin ventas propias sensibles al precio')]}))}/><p>Cuando el límite inferior ya cumple, se devuelve ese límite; no se afirma que sea el mínimo fuera de la búsqueda. Cuando el umbral es interior, el punto inmediatamente anterior no alcanza la meta. En operaciones de comisión sin venta propia, el ajuste de precio no cambia los ingresos de comisión.</p></>}<button type="button" className="secondary" onClick={save}>Exportar umbrales y supuestos JSON</button></>}
 </section>
}
