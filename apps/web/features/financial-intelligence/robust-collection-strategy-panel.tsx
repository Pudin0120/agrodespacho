'use client'
import {useState,type FormEvent} from 'react'
import {analyzeRobustCollectionActions,type CollectionStrategyResult,type RobustCollectionActionResult} from './collection-actions.mjs'
import type {PositionExposure} from './position-exposure.mjs'
import type {CollectionStressResult} from './collection-stress.mjs'
import {NexusDataTable} from '../design/nexus-data-table'
const labels:Record<string,string>={largest_balance:'Mayor saldo elegible',longest_duration:'Mayor duración ponderada',earliest_original:'Cobros originales más próximos'}
export function RobustCollectionStrategyPanel({source,stress,strategies,names}:{source:PositionExposure;stress:CollectionStressResult;strategies:CollectionStrategyResult;names:Record<string,string>}){
 const [cases,setCases]=useState(()=>stress.cases.map(c=>c.key)),[gap,setGap]=useState(strategies.policy.maximum_remaining_gap),[fulfillment,setFulfillment]=useState('10000'),[result,setResult]=useState<RobustCollectionActionResult|null>(null),[alternative,setAlternative]=useState(''),[detail,setDetail]=useState(''),[error,setError]=useState('')
 const fmt=(v:string)=>v+' '+source.currency_code
 const pct=(v:number|null)=>v===null?'No aplica':(v/100).toFixed(2)+' %'
 const reset=()=>{setResult(null);setError('')}
 function run(e:FormEvent<HTMLFormElement>){
  e.preventDefault();reset()
  try{
   if(!/^\d{1,5}$/.test(fulfillment))throw Error('fulfillment')
   const r=analyzeRobustCollectionActions(source,{stress_policy:stress.policy,case_keys:cases,maximum_remaining_gap:gap,minimum_fulfillment_bps:Number(fulfillment),alternatives:strategies.candidates.map(c=>({label:labels[c.method]??c.method,actions:c.actions}))})
   setResult(r);setAlternative(r.frontier[0]??r.alternatives[0]?.key??'');setDetail(cases[0]??'')
  }catch{setError('Comprueba los límites y selecciona al menos dos escenarios. No se pudo conciliar la comparación.')}
 }
 function save(){
  if(!result)return
  const url=URL.createObjectURL(new Blob([JSON.stringify(result,null,2)],{type:'application/json'})),a=document.createElement('a');a.href=url;a.download='agrodespacho-recaudo-robusto-'+source.as_of+'.json';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000)
 }
 const chosen=result?.alternatives.find(a=>a.key===alternative)??result?.alternatives[0],selected=chosen?.cases.find(c=>c.case_key===detail)??chosen?.cases[0]
 return <section className="panel"><h3>Resistencia de las estrategias ante otros escenarios</h3><p>Las fechas y los importes solicitados se mantienen idénticos en cada escenario. Si cambian los cobros realizables, cambia la asignación efectiva. Esta comprobación no presupone que el cliente acepte adelantar el pago.</p>
 <form method="post" className="operation-form" onSubmit={run}><fieldset><legend>Escenarios que debe resistir cada estrategia</legend>{stress.cases.map(c=><label className="confirm" key={c.key}><input type="checkbox" checked={cases.includes(c.key)} onChange={e=>{setCases(v=>e.target.checked?[...v,c.key]:v.filter(k=>k!==c.key));reset()}}/>{c.label}</label>)}</fieldset><div className="op-grid"><label>Brecha restante máxima ({source.currency_code})<input required inputMode="decimal" pattern="[0-9]{1,38}([.][0-9]{1,2})?" maxLength={41} value={gap} onChange={e=>{setGap(e.target.value);reset()}}/></label><label>Cumplimiento mínimo de cada solicitud (pb)<input required type="number" min={0} max={10000} step={1} value={fulfillment} onChange={e=>{setFulfillment(e.target.value);reset()}}/></label></div><p>10000 pb = 100 %. El mínimo se aplica individualmente a cada contraparte y escenario, no al promedio de cobros. Una estrategia sin solicitudes no tiene requisito de cumplimiento, pero sí debe satisfacer la brecha máxima.</p><button disabled={cases.length<2}>Evaluar estrategia común</button></form>
 {error&&<p role="alert">{error}</p>}
 {result&&<>{result.status==='blocked'?<p role="alert">El ámbito no admite la comprobación conjunta.</p>:<>
 <NexusDataTable label="Estrategias comunes frente a escenarios adversos" columns={[{label:'Estrategia'},{label:'Solicitado',numeric:true},{label:'Contrapartes'},{label:'Peor brecha',numeric:true},{label:'Mayor importe no cubierto',numeric:true},{label:'Menor cumplimiento'},{label:'Estado'}]} rows={result.alternatives.map(a=>({id:a.key,search:a.label,cells:[a.label,fmt(a.requested),a.party_count,fmt(a.worst_remaining_gap),fmt(a.maximum_unfulfilled),pct(a.minimum_action_fulfillment_bps),a.feasible?result.frontier.includes(a.key)?'Cumple · no dominada':'Cumple':'No cumple en todos']}))}/>
 {chosen&&<><label>Detalle de estrategia<select value={chosen.key} onChange={e=>setAlternative(e.target.value)}>{result.alternatives.map(a=><option key={a.key} value={a.key}>{a.label}</option>)}</select></label><p>Escenarios determinantes de la brecha: {chosen.binding_case_keys.map(k=>stress.cases.find(c=>c.key===k)?.label??k).join(' · ')}.</p>
 <NexusDataTable label="Resultados por escenario" columns={[{label:'Escenario'},{label:'Adelantado',numeric:true},{label:'No cubierto',numeric:true},{label:'Brecha restante',numeric:true},{label:'Caja mínima',numeric:true},{label:'Menor cumplimiento'},{label:'Restricciones'}]} rows={chosen.cases.map(c=>({id:c.case_key,search:c.label,cells:[c.label,fmt(c.accelerated),fmt(c.unfulfilled),fmt(c.remaining_gap),fmt(c.minimum_cash),pct(c.minimum_action_fulfillment_bps),(c.gap_met?'Brecha cumple':'Brecha incumple')+' · '+(c.fulfillment_met?'Solicitudes cumplen':'Solicitudes incumplen')]}))}/>
 {selected&&<><label>Escenario para detalle<select value={selected.case_key} onChange={e=>setDetail(e.target.value)}>{chosen.cases.map(c=><option key={c.case_key} value={c.case_key}>{c.label}</option>)}</select></label>
 <NexusDataTable label="Cumplimiento individual de anticipos" columns={[{label:'Contraparte'},{label:'Fecha'},{label:'Solicitado',numeric:true},{label:'Adelantado',numeric:true},{label:'No cubierto',numeric:true},{label:'Cumplimiento'},{label:'Estado'}]} rows={selected.actions.map(a=>({id:a.party_id,search:names[a.party_id]??a.party_id,cells:[names[a.party_id]??a.party_id,a.collection_date,fmt(a.amount),fmt(a.accelerated),fmt(a.unfulfilled),pct(a.fulfillment_bps),a.fulfillment_met?'Cumple':'Incumple']}))}/>
 <NexusDataTable label="Caja diaria en escenario seleccionado" columns={[{label:'Fecha'},{label:'Caja sin acciones',numeric:true},{label:'Caja con acciones',numeric:true},{label:'Brecha',numeric:true}]} rows={selected.daily.map(d=>({id:d.date,search:d.date,cells:[d.date,fmt(d.baseline_balance),fmt(d.balance),fmt(d.reserve_gap)]}))}/></>}
 </>}
 <p>La frontera compara únicamente estrategias factibles de las evaluadas. No busca una combinación globalmente óptima ni asigna probabilidades a los escenarios.</p></>}<button type="button" className="secondary" onClick={save}>Exportar evaluación conjunta JSON</button></>}
 </section>
}
