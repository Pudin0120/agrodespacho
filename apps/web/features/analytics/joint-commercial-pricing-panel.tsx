'use client'
import {useState,type FormEvent} from 'react'
import {analyzeJointCommercialPricing,type JointCommercialPricing,type RobustCommercialPricing} from './commercial-volume-stress.mjs'
import type {LogisticsEfficiency} from './logistics-efficiency.mjs'
import {NexusDataTable} from '../design/nexus-data-table'
const adjustment=(v:number|null)=>v===null?'—':(v/100).toFixed(2)+' %'
const reasons:Record<string,string>={logistics_limit:'Excede el límite logístico',target_unreachable:'No alcanza la contribución al precio máximo'}
export function JointCommercialPricingPanel({source,robust}:{source:LogisticsEfficiency;robust:RobustCommercialPricing}){
 const [points,setPoints]=useState('-1000,0,500,1000,2000'),[result,setResult]=useState<JointCommercialPricing|null>(null),[detail,setDetail]=useState<number|null>(null),[message,setMessage]=useState('')
 const fmt=(v:string|null)=>v===null?'—':v+' '+source.currency_code
 const names=(keys:string[])=>keys.map(k=>robust.scenario_thresholds.find(s=>s.key===k)?.label??k).join(' / ')
 function run(e:FormEvent<HTMLFormElement>){
  e.preventDefault();setResult(null);setDetail(null);setMessage('')
  try{
   const tokens=points.split(',').map(v=>v.trim())
   if(tokens.length<1||tokens.length>8||tokens.some(v=>! /^-?\d{1,5}$/.test(v)))throw Error('points')
   const output=analyzeJointCommercialPricing(source,{robust_policy:{...robust.policy,price_points:[]},commission_points:tokens.map(Number)})
   setResult(output);setDetail(output.frontier[0]??output.rows[0]?.commission_bps??null)
  }catch{setMessage('Introduce hasta ocho ajustes enteros distintos, entre −10000 y 30000 pb.')}
 }
 function save(){
  if(!result)return
  const url=URL.createObjectURL(new Blob([JSON.stringify(result,null,2)],{type:'application/json'})),a=document.createElement('a');a.href=url;a.download='agrodespacho-precio-comision-robustos-'+source.scope.to+'.json';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000)
 }
 const chosen=result?.rows.find(r=>r.commission_bps===detail)
 return <section className="panel"><h3>Frontera conjunta de precio y comisión</h3><p>Conserva los mismos escenarios, intervalo de precio y restricciones. Para cada ajuste adicional de comisión, calcula el menor ajuste de precio propio común que satisface todas las condiciones. La comisión adicional se multiplica sobre la comisión ya ajustada por cada escenario; no se suman puntos básicos. La frontera minimiza ambos ajustes firmados dentro de las combinaciones exploradas.</p>
 <form method="post" className="operation-form" onSubmit={run}><label>Ajustes adicionales de comisión (pb separados por comas)<input required maxLength={60} value={points} onChange={e=>{setPoints(e.target.value);setResult(null);setDetail(null);setMessage('')}}/></label><button>Calcular combinaciones</button></form>
 {message&&<p role="alert">{message}</p>}
 {result&&<>{result.status==='blocked'?<p role="alert">La base no permite evaluar combinaciones.</p>:<>
 <NexusDataTable label="Combinaciones robustas de precio y comisión" columns={[{label:'Ajuste comisión'},{label:'Menor ajuste precio común'},{label:'Peor contribución',numeric:true},{label:'Escenarios que determinan el umbral'},{label:'Estado'}]} rows={result.rows.map(r=>({id:String(r.commission_bps),search:String(r.commission_bps),cells:[adjustment(r.commission_bps),adjustment(r.minimum_common_price_bps),fmt(r.worst_contribution),names(r.binding_scenarios)||'—',r.feasible?result.frontier.includes(r.commission_bps)?'Factible · no dominada':'Factible':'No factible']}))}/>
 {chosen&&<><label>Detalle por ajuste de comisión<select value={chosen.commission_bps} onChange={e=>setDetail(Number(e.target.value))}>{result.rows.map(r=><option key={r.commission_bps} value={r.commission_bps}>{adjustment(r.commission_bps)}</option>)}</select></label>
 <NexusDataTable label="Restricciones de la combinación por escenario" columns={[{label:'Escenario'},{label:'Umbral de precio individual'},{label:'Comisiones',numeric:true},{label:'Venta propia con precio común',numeric:true},{label:'Contribución con precio común',numeric:true},{label:'Contribución al precio máximo',numeric:true},{label:'Logística',numeric:true},{label:'Restricción'}]} rows={chosen.scenarios.map(s=>({id:s.key,search:s.label,cells:[s.label,adjustment(s.minimum_price_bps),fmt(s.commission_income),fmt(s.own_sales_at_common_price),fmt(s.contribution_at_common_price),fmt(s.contribution_at_upper_bound),fmt(s.logistics_cost),s.reason?reasons[s.reason]??s.reason:'Sin bloqueo individual']}))}/></>}
 <p>Los ajustes son hipótesis sobre ingresos; no representan cambios observados en contratos, ni se determina qué contraparte aceptaría esas condiciones. No se selecciona una combinación automáticamente.</p></>}<button type="button" className="secondary" onClick={save}>Exportar combinaciones JSON</button></>}
 </section>
}
