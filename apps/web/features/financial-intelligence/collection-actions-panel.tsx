'use client'
import {useMemo,useState,type FormEvent} from 'react'
import {analyzeCollectionActions,type CollectionAction,type CollectionActionResult} from './collection-actions.mjs'
import type {PositionExposure} from './position-exposure.mjs'
import type {CollectionStressResult} from './collection-stress.mjs'
import {CollectionStrategyPanel} from './collection-strategy-panel'
import {NexusDataTable} from '../design/nexus-data-table'
import {LogisticsPagedTable} from '../analytics/logistics-paged-table'
export function CollectionActionsPanel({source,stress,names}:{source:PositionExposure;stress:CollectionStressResult;names:Record<string,string>}){
 const [caseKey,setCaseKey]=useState(stress.cases[0]?.key??'reference'),[actions,setActions]=useState<CollectionAction[]>([]),[query,setQuery]=useState(''),[party,setParty]=useState(''),[date,setDate]=useState(source.as_of),[amount,setAmount]=useState(''),[result,setResult]=useState<CollectionActionResult|null>(null),[message,setMessage]=useState('')
 const name=(id:string)=>names[id]??id
 const fmt=(v:string)=>v+' '+source.currency_code
 const end=source.daily.at(-1)?.date??source.as_of
 const options=useMemo(()=>source.parties.filter(p=>p.direction==='in'&&((names[p.party_id]??p.party_id)+' '+p.party_id).toLocaleLowerCase('es-CO').includes(query.trim().toLocaleLowerCase('es-CO'))).slice(0,80),[source.parties,names,query])
 function reset(){setResult(null);setMessage('')}
 function add(){
  try{
   if(!party||actions.some(a=>a.party_id===party)||actions.length>=24||!/^\d{1,38}(\.\d{1,2})?$/.test(amount)||!/[1-9]/.test(amount)||date<source.as_of||date>end)throw Error('action')
   setActions(v=>[...v,{party_id:party,collection_date:date,amount}]);setParty('');setAmount('');reset()
  }catch{setMessage('Selecciona una contraparte distinta, una fecha dentro del horizonte y un importe positivo.')}
 }
 function run(e:FormEvent<HTMLFormElement>){
  e.preventDefault();reset()
  try{setResult(analyzeCollectionActions(source,{stress_policy:stress.policy,case_key:caseKey,actions}))}catch{setMessage('No se pudo conciliar la alternativa. Revisa las fechas y los importes.')}
 }
 function save(){
  if(!result)return
  const url=URL.createObjectURL(new Blob([JSON.stringify(result,null,2)],{type:'application/json'})),a=document.createElement('a');a.href=url;a.download='agrodespacho-prioridades-recaudo-'+source.as_of+'.json';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000)
 }
 return <section className="panel"><h3>Prioridades y anticipación hipotética de recaudo</h3><p>Explora qué cobros previstos podrían adelantarse para reducir la brecha de reserva. Solo se desplazan importes ya considerados realizables en el escenario seleccionado. No se convierten saldos sin fecha ni importes no realizados en efectivo nuevo.</p>
 <form method="post" className="operation-form" onSubmit={run}><label>Escenario de origen<select value={caseKey} onChange={e=>{setCaseKey(e.target.value);reset()}}>{stress.cases.map(c=><option key={c.key} value={c.key}>{c.label}</option>)}</select></label>
 <fieldset><legend>Agregar una hipótesis de recaudo por contraparte</legend><div className="op-grid"><label>Buscar por nombre o identificador<input type="search" maxLength={120} value={query} onChange={e=>{setQuery(e.target.value);setParty('')}}/></label><label>Contraparte<select value={party} onChange={e=>setParty(e.target.value)}><option value="">Seleccionar</option>{options.map(p=><option key={p.party_id} value={p.party_id}>{name(p.party_id)} · {p.balance}</option>)}</select></label><label>Fecha propuesta<input type="date" min={source.as_of} max={end} value={date} onChange={e=>setDate(e.target.value)}/></label><label>Importe a adelantar ({source.currency_code})<input inputMode="decimal" maxLength={41} value={amount} onChange={e=>setAmount(e.target.value)}/></label></div><button type="button" className="secondary" disabled={!party||actions.length>=24} onClick={add}>Agregar hipótesis</button><p>Hasta 24 contrapartes distintas. Se muestran hasta 80 coincidencias en el selector. Puedes calcular sin acciones para consultar las prioridades iniciales.</p></fieldset>
 <NexusDataTable label="Hipótesis de anticipación" columns={[{label:'Contraparte'},{label:'Fecha'},{label:'Importe',numeric:true},{label:'Acción'}]} rows={actions.map(a=>({id:a.party_id,search:name(a.party_id),cells:[name(a.party_id),a.collection_date,fmt(a.amount),<button type="button" className="secondary" onClick={()=>{setActions(v=>v.filter(x=>x.party_id!==a.party_id));reset()}}>Quitar</button>]}))}/>
 <button type="submit">Evaluar prioridades y anticipación</button></form>
 {message&&<p role="alert">{message}</p>}
 {result&&<>{result.status==='blocked'?<p role="alert">El ámbito no permite calcular la anticipación de cobros.</p>:result.summary&&result.baseline&&<>
 <div className="nx-eco-card-grid"><article className="nx-eco-card"><h4>Importe adelantado</h4><strong className="nx-eco-big">{fmt(result.summary.accelerated)}</strong><p>Del cual {fmt(result.summary.from_after_horizon)} estaba fuera del horizonte.</p></article><article className="nx-eco-card"><h4>Reducción de brecha</h4><strong className="nx-eco-big">{fmt(result.summary.gap_reduction)}</strong><p>Brecha restante: {fmt(result.summary.maximum_reserve_gap)}.</p></article><article className="nx-eco-card"><h4>Caja mínima</h4><strong className="nx-eco-big">{fmt(result.summary.minimum_cash)}</strong><p>Antes: {fmt(result.baseline.minimum_cash)}.</p></article></div>
 {result.summary.initial_reserve_gap!=='0.00'&&<p role="status">Existe una brecha inicial de {fmt(result.summary.initial_reserve_gap)} antes de los movimientos del día. La anticipación dentro del calendario no elimina ese déficit inicial.</p>}
 <p>Primera brecha de referencia: {result.baseline.first_reserve_breach??'Sin brecha'} · Primera brecha modificada: {result.summary.first_reserve_breach??'Sin brecha'}.</p>
 <LogisticsPagedTable label="Oportunidades antes de la primera brecha de referencia" columns={[{label:'Contraparte'},{label:'Fecha objetivo'},{label:'Importe elegible',numeric:true},{label:'Del cual posterior al horizonte',numeric:true},{label:'Componentes'},{label:'Preparar'}]} rows={result.priorities.map(p=>({id:p.party_id,search:name(p.party_id)+' '+p.party_id,cells:[name(p.party_id),p.target_date,fmt(p.eligible_amount),fmt(p.after_horizon),p.components,<button type="button" className="secondary" disabled={actions.some(a=>a.party_id===p.party_id)||actions.length>=24} onClick={()=>{setActions(v=>[...v,{party_id:p.party_id,collection_date:p.target_date,amount:p.eligible_amount}]);reset()}}>Agregar importe elegible</button>]}))}/>
 <p>Ordenadas por importe realizable modelado después de la primera brecha. No es una clasificación de riesgo crediticio ni una predicción de aceptación de pago.</p>
 <NexusDataTable label="Conciliación de hipótesis por contraparte" columns={[{label:'Contraparte'},{label:'Solicitado',numeric:true},{label:'Elegible',numeric:true},{label:'Adelantado',numeric:true},{label:'Desde fuera del horizonte',numeric:true},{label:'No cubierto',numeric:true}]} rows={result.actions.map(a=>({id:a.party_id,search:name(a.party_id),cells:[name(a.party_id),fmt(a.amount),fmt(a.eligible_amount),fmt(a.accelerated),fmt(a.from_after_horizon),fmt(a.unfulfilled)]}))}/>
 <details><summary>Asignaciones por obligación</summary><LogisticsPagedTable label="Componentes desplazados" columns={[{label:'Contraparte'},{label:'Obligación'},{label:'Componente'},{label:'Fecha original'},{label:'Fecha propuesta'},{label:'Importe',numeric:true}]} rows={result.actions.flatMap(a=>a.allocations.map(p=>({id:a.party_id+':'+p.position_key+':'+p.component,search:name(a.party_id)+' '+p.position_key,cells:[name(a.party_id),p.position_key,p.component==='scheduled'?'Programado':'Sin programar',p.original_date,p.new_date,fmt(p.amount)]})))}/></details>
 <NexusDataTable label="Caja diaria antes y después de anticipación" columns={[{label:'Fecha'},{label:'Cobros',numeric:true},{label:'Pagos',numeric:true},{label:'Adelantos recibidos',numeric:true},{label:'Cobros desplazados',numeric:true},{label:'Caja original',numeric:true},{label:'Caja modificada',numeric:true},{label:'Mejora',numeric:true},{label:'Brecha',numeric:true}]} rows={result.daily.map(d=>({id:d.date,search:d.date,cells:[d.date,fmt(d.inflow),fmt(d.outflow),fmt(d.accelerated_in),fmt(d.removed_original_in),fmt(d.baseline_balance),fmt(d.balance),fmt(d.improvement),fmt(d.reserve_gap)]}))}/>
 <p>La hipótesis no altera el vencimiento, programación, obligación o saldo registrados. Los pagos conservan sus fechas. No se comunica con terceros ni se comprometen condiciones de recaudo.</p></>}<button type="button" className="secondary" onClick={save}>Exportar hipótesis y asignaciones JSON</button></>}
 <CollectionStrategyPanel source={source} stress={stress} names={names} onUse={(key,rows)=>{setCaseKey(key);setActions(rows);reset();setMessage('Hipótesis de estrategia copiadas. Evalúa las prioridades y anticipación para revisar las asignaciones.')}}/>
 </section>
}
