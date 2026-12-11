'use client'
import {useMemo,useState,type FormEvent} from 'react'
import {analyzeCollectionStrategies,type CollectionStrategyResult,type CollectionStrategyOrder,type CollectionAction} from './collection-actions.mjs'
import type {PositionExposure} from './position-exposure.mjs'
import type {CollectionStressResult} from './collection-stress.mjs'
import {RobustCollectionStrategyPanel} from './robust-collection-strategy-panel'
import {NexusDataTable} from '../design/nexus-data-table'
const labels:Record<CollectionStrategyOrder,string>={largest_balance:'Mayor saldo elegible',longest_duration:'Mayor duración de adelanto ponderada',earliest_original:'Cobros originales más próximos'}
const orders=Object.keys(labels) as CollectionStrategyOrder[]
const moneyPattern='[0-9]{1,38}([.][0-9]{1,2})?'
export function CollectionStrategyPanel({source,stress,names,onUse}:{source:PositionExposure;stress:CollectionStressResult;names:Record<string,string>;onUse:(key:string,actions:CollectionAction[])=>void}){
 const [caseKey,setCaseKey]=useState(stress.cases[0]?.key??'reference'),[target,setTarget]=useState(source.as_of),[cap,setCap]=useState(''),[gap,setGap]=useState('0.00'),[maxParties,setMaxParties]=useState('8'),[methods,setMethods]=useState<CollectionStrategyOrder[]>(orders),[included,setIncluded]=useState<string[]>([]),[all,setAll]=useState(true),[search,setSearch]=useState(''),[selected,setSelected]=useState(''),[result,setResult]=useState<CollectionStrategyResult|null>(null),[detail,setDetail]=useState<CollectionStrategyOrder>('largest_balance'),[error,setError]=useState('')
 const name=(id:string)=>names[id]??id
 const fmt=(v:string)=>v+' '+source.currency_code
 const options=useMemo(()=>source.parties.filter(p=>p.direction==='in'&&((names[p.party_id]??p.party_id)+' '+p.party_id).toLocaleLowerCase('es-CO').includes(search.trim().toLocaleLowerCase('es-CO'))).slice(0,80),[source.parties,names,search])
 const end=source.daily.at(-1)?.date??source.as_of
 const reset=()=>{setResult(null);setError('')}
 function run(e:FormEvent<HTMLFormElement>){
  e.preventDefault();reset()
  try{
   if(!all&&!included.length||!/^\d{1,2}$/.test(maxParties))throw Error('scope')
   const r=analyzeCollectionStrategies(source,{stress_policy:stress.policy,case_key:caseKey,target_date:target,maximum_amount:cap,maximum_remaining_gap:gap,maximum_parties:Number(maxParties),party_ids:all?[]:included,orders:methods})
   setResult(r);setDetail(r.frontier[0]??r.candidates[0]?.method??'largest_balance')
  }catch{setError('No se pudo calcular. Comprueba importe, fecha, límite de contrapartes, selección y estrategias.')}
 }
 function save(){
  if(!result)return
  const url=URL.createObjectURL(new Blob([JSON.stringify(result,null,2)],{type:'application/json'})),a=document.createElement('a');a.href=url;a.download='agrodespacho-estrategias-recaudo-'+source.as_of+'.json';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000)
 }
 const chosen=result?.candidates.find(c=>c.method===detail)
 return <section className="panel"><h3>Comparador de estrategias de recaudo</h3><p>Evalúa tres prioridades deterministas sobre los cobros realizables del escenario. Para cada orden se busca el menor importe, al centavo, que alcance la brecha máxima permitida. Si no se alcanza, se busca el menor importe que obtenga la mejor reducción posible dentro de ese orden y sus límites. No es una optimización global de todas las combinaciones posibles.</p>
 <form method="post" className="operation-form" onSubmit={run}><div className="op-grid"><label>Escenario<select value={caseKey} onChange={e=>{setCaseKey(e.target.value);reset()}}>{stress.cases.map(c=><option key={c.key} value={c.key}>{c.label}</option>)}</select></label><label>Fecha común de adelanto<input type="date" required min={source.as_of} max={end} value={target} onChange={e=>{setTarget(e.target.value);reset()}}/></label><label>Importe máximo a adelantar ({source.currency_code})<input required inputMode="decimal" pattern={moneyPattern} maxLength={41} value={cap} onChange={e=>{setCap(e.target.value);reset()}}/></label><label>Brecha máxima de reserva aceptada ({source.currency_code})<input required inputMode="decimal" pattern={moneyPattern} maxLength={41} value={gap} onChange={e=>{setGap(e.target.value);reset()}}/></label><label>Máximo de contrapartes por estrategia<input required type="number" min={1} max={24} step={1} value={maxParties} onChange={e=>{setMaxParties(e.target.value);reset()}}/></label></div>
 <fieldset><legend>Universo de contrapartes</legend><label className="confirm"><input type="checkbox" checked={all} onChange={e=>{setAll(e.target.checked);reset()}}/>Considerar todas las contrapartes con cobros elegibles</label>
 {!all&&<><div className="op-grid"><label>Buscar contraparte<input type="search" maxLength={120} value={search} onChange={e=>{setSearch(e.target.value);setSelected('')}}/></label><label>Seleccionar<select value={selected} onChange={e=>setSelected(e.target.value)}><option value="">Elegir</option>{options.map(p=><option key={p.party_id} value={p.party_id}>{name(p.party_id)}</option>)}</select></label></div><button type="button" className="secondary" disabled={!selected||included.includes(selected)||included.length>=24} onClick={()=>{setIncluded(v=>[...v,selected]);setSelected('');reset()}}>Incluir contraparte</button><p>{included.length} seleccionadas (máximo 24). El selector muestra hasta 80 coincidencias.</p>{included.map(id=><div key={id}>{name(id)} <button type="button" className="secondary" onClick={()=>{setIncluded(v=>v.filter(x=>x!==id));reset()}}>Quitar</button></div>)}</>}
 </fieldset><fieldset><legend>Órdenes a comparar</legend>{orders.map(method=><label className="confirm" key={method}><input type="checkbox" checked={methods.includes(method)} onChange={e=>{const checked=e.target.checked;setMethods(v=>checked?[...v,method]:v.filter(x=>x!==method));reset()}}/>{labels[method]}</label>)}<p>La duración ponderada cuenta días de mejora hasta el vencimiento modelado o el final del horizonte, lo que ocurra primero. En cada contraparte se adelantan primero los componentes con fecha original más próxima.</p></fieldset>
 <button disabled={!methods.length||!all&&!included.length}>Calcular estrategias</button></form>
 {error&&<p role="alert">{error}</p>}
 {result&&<>{result.status==='blocked'?<p role="alert">El ámbito no admite el cálculo de estrategias.</p>:result.baseline&&<>
 <p>Base: {result.baseline.label} · Brecha original {fmt(result.baseline.maximum_reserve_gap)} · Brecha inicial antes de movimientos {fmt(result.baseline.initial_reserve_gap)} · {result.eligible_parties} contrapartes elegibles. El déficit inicial no se puede modificar mediante anticipos durante el día.</p>
 <NexusDataTable label="Comparación de estrategias de anticipación" columns={[{label:'Estrategia'},{label:'Capacidad seleccionada',numeric:true},{label:'Importe necesario',numeric:true},{label:'Brecha resultante',numeric:true},{label:'Reducción de brecha',numeric:true},{label:'Contrapartes'},{label:'Estado'}]} rows={result.candidates.map(c=>({id:c.method,search:labels[c.method],cells:[labels[c.method],fmt(c.eligible_amount),fmt(c.amount),fmt(c.remaining_gap),fmt(c.gap_reduction),c.party_count,(c.target_met?'Cumple objetivo':'No cumple objetivo')+(result.frontier.includes(c.method)?' · No dominada':'')]}))}/>
 <p>Las estrategias no dominadas no son superadas simultáneamente en importe adelantado, brecha restante y número de contrapartes por otra estrategia evaluada. Pueden no cumplir el objetivo. No se contacta a clientes ni se aprueban cobros.</p>
 {chosen&&<><label>Detalle de estrategia<select value={chosen.method} onChange={e=>setDetail(e.target.value as CollectionStrategyOrder)}>{result.candidates.map(c=><option key={c.method} value={c.method}>{labels[c.method]}</option>)}</select></label><p>Capacidad efectiva bajo el límite: {fmt(chosen.effective_cap)} · Mejor brecha alcanzable en este orden: {fmt(chosen.best_gap_within_cap)} · Caja mínima resultante: {fmt(chosen.minimum_cash)}.</p>
 <NexusDataTable label="Hipótesis seleccionadas" columns={[{label:'Contraparte'},{label:'Fecha'},{label:'Importe',numeric:true},{label:'Desde fuera del horizonte',numeric:true}]} rows={chosen.allocation.map(a=>({id:a.party_id,search:name(a.party_id),cells:[name(a.party_id),a.collection_date,fmt(a.accelerated),fmt(a.from_after_horizon)]}))}/>
 <button type="button" className="secondary" onClick={()=>onUse(result.policy.case_key,chosen.actions)}>Reemplazar hipótesis del editor de anticipación</button><p>La acción reemplaza únicamente las hipótesis locales del editor superior. No altera las obligaciones registradas.</p>
 <NexusDataTable label="Trayectoria diaria de la estrategia" columns={[{label:'Fecha'},{label:'Caja base',numeric:true},{label:'Caja alternativa',numeric:true},{label:'Mejora',numeric:true},{label:'Brecha de reserva',numeric:true}]} rows={chosen.daily.map(d=>({id:d.date,search:d.date,cells:[d.date,fmt(d.baseline_balance),fmt(d.balance),fmt(d.improvement),fmt(d.reserve_gap)]}))}/></>}
 </>}<button type="button" className="secondary" onClick={save}>Exportar comparación JSON</button>{result.status==='calculated'&&<RobustCollectionStrategyPanel key={JSON.stringify(result.policy)} source={source} stress={stress} strategies={result} names={names}/>}</>}
 </section>
}
