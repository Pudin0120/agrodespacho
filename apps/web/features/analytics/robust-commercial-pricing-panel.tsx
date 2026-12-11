'use client'
import {useState,type FormEvent} from 'react'
import {analyzeRobustCommercialPricing,type RobustCommercialPricing,type CommercialStressResult} from './commercial-volume-stress.mjs'
import type {LogisticsEfficiency} from './logistics-efficiency.mjs'
import {JointCommercialPricingPanel} from './joint-commercial-pricing-panel'
import {NexusDataTable} from '../design/nexus-data-table'
const adjustment=(v:number|null)=>v===null?'—':(v/100).toFixed(2)+' %'
const reason:Record<string,string>={logistics_limit:'Costo logístico superior al máximo',target_unreachable:'Contribución insuficiente incluso al precio máximo'}
export function RobustCommercialPricingPanel({source,stress}:{source:LogisticsEfficiency;stress:CommercialStressResult}){
 const [included,setIncluded]=useState<string[]>(()=>stress.cases.map(c=>c.key)),[low,setLow]=useState('-10000'),[high,setHigh]=useState('30000'),[points,setPoints]=useState('0,500,1000,2000')
 const [result,setResult]=useState<RobustCommercialPricing|null>(null),[detail,setDetail]=useState<number|null>(null),[message,setMessage]=useState('')
 const fmt=(v:string|null|undefined)=>v==null?'—':v+' '+source.currency_code
 function reset(){setResult(null);setDetail(null);setMessage('')}
 function run(e:FormEvent<HTMLFormElement>){
  e.preventDefault();reset()
  try{
   if(!/^-?\d{1,5}$/.test(low)||! /^-?\d{1,5}$/.test(high))throw Error('bounds')
   const tokens=points.trim()?points.split(',').map(v=>v.trim()):[]
   if(tokens.length>12||tokens.some(v=>! /^-?\d{1,5}$/.test(v)))throw Error('points')
   const scenarios=stress.cases.filter(c=>included.includes(c.key)).map(c=>{const {sales_price_bps,...s}=c.assumptions;return s})
   const {fixed_logistics_share_bps,minimum_contribution,maximum_logistics_cost}=stress.policy
   const output=analyzeRobustCommercialPricing(source,{fixed_logistics_share_bps,minimum_contribution,maximum_logistics_cost,minimum_price_bps:Number(low),maximum_price_bps:Number(high),price_points:tokens.map(Number),scenarios})
   setResult(output);setDetail(output.minimum_common_price_bps??output.candidates.at(-1)?.price_bps??null)
  }catch{setMessage('Selecciona al menos dos escenarios y verifica que los límites y puntos de precio sean enteros, distintos y estén dentro del intervalo.')}
 }
 function save(){
  if(!result)return
  const url=URL.createObjectURL(new Blob([JSON.stringify(result,null,2)],{type:'application/json'})),a=document.createElement('a')
  a.href=url;a.download='agrodespacho-precio-robusto-'+source.scope.to+'.json';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000)
 }
 const names=(keys:string[])=>keys.map(k=>result?.scenario_thresholds.find(s=>s.key===k)?.label??k).join(' / ')
 const chosen=result?.candidates.find(c=>c.price_bps===detail)
 return <section className="panel"><h3>Política de precio robusta</h3><p>Encuentra un ajuste común de precio de venta propia que conserve la contribución objetivo en todas las condiciones seleccionadas. Se sustituyen los ajustes individuales de precio; los cambios de volumen, comisión, pérdidas y costos se mantienen en cada escenario. No se asignan probabilidades ni se garantiza una respuesta de demanda.</p>
 {stress.cases.length<2?<p>Agrega y calcula al menos dos alternativas comerciales para habilitar la evaluación conjunta.</p>:<>
 <form method="post" className="operation-form" onSubmit={run}><fieldset><legend>Condiciones que debe resistir el mismo precio</legend>{stress.cases.map(c=><label className="confirm" key={c.key}><input type="checkbox" checked={included.includes(c.key)} onChange={e=>{const checked=e.target.checked;setIncluded(v=>checked?[...v,c.key]:v.filter(k=>k!==c.key));reset()}}/>{c.label}</label>)}</fieldset>
 <div className="op-grid"><label>Ajuste inferior de precio (pb)<input required type="number" min={-10000} max={30000} step={1} value={low} onChange={e=>{setLow(e.target.value);reset()}}/></label><label>Ajuste superior de precio (pb)<input required type="number" min={-10000} max={30000} step={1} value={high} onChange={e=>{setHigh(e.target.value);reset()}}/></label><label>Puntos adicionales de evaluación (pb, separados por comas)<input maxLength={90} value={points} onChange={e=>{setPoints(e.target.value);reset()}}/></label></div>
 <p>Contribución mínima en cada escenario: {fmt(stress.policy.minimum_contribution)} · Costo logístico máximo: {stress.policy.maximum_logistics_cost===null?'Sin límite':fmt(stress.policy.maximum_logistics_cost)}. El motor verifica el límite inferior, superior, hasta doce puntos adicionales y el umbral común con su punto anterior cuando exista.</p><button type="submit" disabled={included.length<2}>Calcular precio común robusto</button></form>
 {message&&<p role="alert">{message}</p>}
 {result&&<>{result.status==='blocked'?<p role="alert">La cobertura comercial no permite calcular el umbral.</p>:<>
 <p>Menor ajuste común factible dentro del intervalo: <strong>{adjustment(result.minimum_common_price_bps)}</strong>. {result.minimum_common_price_bps===null?'No hay un precio común que satisfaga todas las restricciones declaradas.':'Escenarios que determinan ese umbral: '+names(result.binding_scenarios)+'.'}</p>
 <NexusDataTable label="Restricciones por escenario" columns={[{label:'Escenario'},{label:'Ajuste mínimo'},{label:'Contribución límite inferior',numeric:true},{label:'Contribución límite superior',numeric:true},{label:'Logística',numeric:true},{label:'Estado'}]} rows={result.scenario_thresholds.map(s=>({id:s.key,search:s.label,cells:[s.label,adjustment(s.minimum_price_bps),fmt(s.contribution_at_lower_bound),fmt(s.contribution_at_upper_bound),fmt(s.logistics_cost),(s.reason?reason[s.reason]??s.reason:'Factible')+(s.price_sensitive?'':' · sin venta propia sensible')]}))}/>
 <NexusDataTable label="Precio común frente al peor escenario" columns={[{label:'Ajuste de precio'},{label:'Peor contribución',numeric:true},{label:'Mayor costo logístico',numeric:true},{label:'Escenario de menor contribución'},{label:'Cumple en todos'}]} rows={result.candidates.map(c=>({id:String(c.price_bps),search:String(c.price_bps),cells:[adjustment(c.price_bps),fmt(c.worst_contribution),fmt(c.maximum_logistics_cost),names(c.worst_scenario_keys),c.feasible?'Sí':'No']}))}/>
 {chosen&&<><label>Detalle del ajuste común<select value={chosen.price_bps} onChange={e=>setDetail(Number(e.target.value))}>{result.candidates.map(c=><option key={c.price_bps} value={c.price_bps}>{adjustment(c.price_bps)}</option>)}</select></label>
 <NexusDataTable label="Impacto y brecha en cada condición" columns={[{label:'Escenario'},{label:'Peso kg',numeric:true},{label:'Venta propia',numeric:true},{label:'Comisión',numeric:true},{label:'Contribución',numeric:true},{label:'Brecha de contribución',numeric:true},{label:'Exceso logístico',numeric:true},{label:'Estado'}]} rows={chosen.rows.map(r=>({id:r.key,search:r.label,cells:[r.label,r.totals.weight_kg,fmt(r.totals.direct_sales),fmt(r.totals.commissions),fmt(r.totals.contribution),fmt(r.contribution_shortfall),fmt(r.logistics_excess),r.feasible?'Cumple':'Incumple']}))}/></>}
 <p>La factibilidad se limita a las hipótesis seleccionadas. No sustituye la negociación, la verificación de demanda ni una evaluación de flujo de caja.</p></>}<button type="button" className="secondary" onClick={save}>Exportar evaluación robusta JSON</button>{result.status==='calculated'&&<JointCommercialPricingPanel key={JSON.stringify(result.policy)} source={source} robust={result}/>}</>}
 </>}
 </section>
}
