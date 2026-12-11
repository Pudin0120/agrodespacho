'use client'
import {useMemo,useRef,useState,type FormEvent,type ChangeEvent} from 'react'
import {analyzeTariffAlternatives,validateTariffPolicy,type TariffRule,type TariffPolicy,type TariffSimulation,type TariffAlternative} from './logistics-tariff-simulation.mjs'
import type {LogisticsEfficiency} from './logistics-efficiency.mjs'
import {LogisticsPagedTable} from './logistics-paged-table'
import {NexusDataTable} from '../design/nexus-data-table'
const reasons:Record<string,string>={incomplete_read:'Lectura incompleta',other_currency:'Partidas en otras monedas',empty_period:'Período sin partidas',incomplete_reviewed_weight_cost:'Peso o costo revisado incompleto',incomplete_contribution:'Contribución desconocida en alguna partida',signed_cost_adjustments:'Ajustes de costo negativos que requieren tratamiento separado',minimum_contribution:'Contribución mínima incumplida',maximum_cost:'Costo total superior al límite',group_deterioration:'Deterioro de contribución de un grupo superior al límite'}
const ruleNames={retain:'Mantener costo observado',relative:'Cambio relativo del costo',rate:'Nueva tarifa por kg'}
const amountPattern='[0-9]{1,22}([.][0-9]{1,8})?'
function RuleEditor({rule,onChange,currency}:{rule:TariffRule;onChange:(v:TariffRule)=>void;currency:string}){
 return <div className="op-grid"><label>Método<select value={rule.method} onChange={e=>{const method=e.target.value;onChange(method==='rate'?{method:'rate',rate:''}:method==='relative'?{method:'relative',bps:0}:{method:'retain'})}}>{Object.entries(ruleNames).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
 {rule.method==='rate'&&<label>Tarifa ({currency}/kg)<input required inputMode="decimal" pattern={amountPattern} maxLength={31} value={rule.rate} onChange={e=>onChange({method:'rate',rate:e.target.value})}/></label>}
 {rule.method==='relative'&&<label>Ajuste de costo (pb)<input type="number" required min={-10000} max={20000} step={1} value={Number.isFinite(rule.bps)?rule.bps:''} onChange={e=>onChange({method:'relative',bps:e.target.value===''?NaN:Number(e.target.value)})}/></label>}
 </div>
}
type Draft=TariffAlternative&{id:number}
export function LogisticsTariffWorkspace({r,names}:{r:LogisticsEfficiency;names:Record<string,string>}){
 const [drafts,setDrafts]=useState<Draft[]>([{id:1,label:'Referencia sin cambios',default_rule:{method:'retain'},overrides:[]}]),[nextId,setNextId]=useState(2)
 const [minimum,setMinimum]=useState(r.summary?.known_contribution??'0'),[maximum,setMaximum]=useState(''),[deterioration,setDeterioration]=useState(''),[confirmed,setConfirmed]=useState(false),[result,setResult]=useState<TariffSimulation|null>(null),[message,setMessage]=useState(''),[busy,setBusy]=useState(false)
 const file=useRef<HTMLInputElement>(null),lock=useRef(false)
 const [filter,setFilter]=useState(''),[group,setGroup]=useState(''),[detail,setDetail]=useState('')
 const name=(k:string)=>k==='unassigned'?'Sin asignar':names[k]??k
 const fmt=(v:string|null)=>v===null?'—':v+' '+r.currency_code
 const rate=(v:string|null)=>v===null?'—':v+' '+r.currency_code+'/kg'
 const available=useMemo(()=>r.groups.filter(g=>((names[g.key]??g.key)+' '+g.key).toLocaleLowerCase('es-CO').includes(filter.trim().toLocaleLowerCase('es-CO'))).slice(0,80),[r.groups,names,filter])
 function reset(){setResult(null);setConfirmed(false);setMessage('')}
 function update(id:number,fn:(d:Draft)=>Draft){setDrafts(v=>v.map(d=>d.id===id?fn(d):d));reset()}
 function add(){
  if(drafts.length>=6)return
  setDrafts(v=>[...v,{id:nextId,label:'Alternativa '+nextId,default_rule:{method:'relative',bps:0},overrides:[]}]);setNextId(v=>v+1);reset()
 }
 function addOverride(id:number){
  if(!r.groups.some(g=>g.key===group))return
  update(id,d=>d.overrides.length>=30||d.overrides.some(o=>o.group_key===group)?d:{...d,overrides:[...d.overrides,{group_key:group,rule:{method:'retain'}}]})
 }
 const selectedCase=result?.cases.find(c=>c.key===detail)??result?.cases[0]
 const policy=():TariffPolicy=>({minimum_contribution:minimum,maximum_total_cost:maximum||null,maximum_group_deterioration:deterioration||null,alternatives:drafts.map(({id,...a})=>a)})
 function submit(e:FormEvent<HTMLFormElement>){
  e.preventDefault();setResult(null);setMessage('')
  try{if(!confirmed||lock.current)throw Error('confirmation');setResult(analyzeTariffAlternatives(r,policy()))}catch{setMessage('No se pudo conciliar la simulación. Revisa límites, tarifas, etiquetas y cobertura de los datos.')}
 }
 function save(policyOnly=false){
  if(!result)return
  const payload=policyOnly?{schema_version:1,source:result.source,organization_id:result.organization_id,currency_code:result.currency_code,scope:result.scope,policy:result.policy}:{...result,source_totals:r.summary}
  const url=URL.createObjectURL(new Blob([JSON.stringify(payload,null,2)],{type:'application/json'})),a=document.createElement('a')
  a.href=url;a.download='agrodespacho-'+(policyOnly?'hipotesis':'simulacion')+'-tarifas-'+r.scope.to+'.json';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000)
 }
 async function restore(e:ChangeEvent<HTMLInputElement>){
  const f=e.target.files?.[0];if(!f||lock.current)return
  lock.current=true;setBusy(true);reset()
  try{
   if(f.size>20000000)throw Error('size')
   const v=JSON.parse(await f.text())
   if(v?.schema_version!==1||v.source!=='historical_logistics_tariff_counterfactual'||v.organization_id!==r.organization_id||v.currency_code!==r.currency_code||v.scope?.from!==r.scope.from||v.scope?.to!==r.scope.to||v.scope?.dimension!==r.scope.dimension)throw Error('scope')
   const p=validateTariffPolicy(r,v.policy)
   setDrafts(p.alternatives.map((a,i)=>({...a,id:i+1})));setNextId(p.alternatives.length+1)
   setMinimum(p.minimum_contribution);setMaximum(p.maximum_total_cost??'');setDeterioration(p.maximum_group_deterioration??'')
   setMessage('Hipótesis restauradas. Confirma y recalcula con los datos actuales. No se reutilizan resultados guardados.')
  }catch{setMessage('El archivo no corresponde al ámbito actual o contiene hipótesis inválidas.')}
  finally{lock.current=false;setBusy(false);if(file.current)file.current.value=''}
 }
 return <section className="panel"><h2>Simulación de tarifas logísticas y contribución</h2><p>Recalcula cuánto habría cambiado la contribución conocida si el peso histórico y las demás condiciones se mantuvieran y solo variara el costo logístico. No es una cotización ni una previsión de demanda. Requiere todas las partidas con costo, peso y contribución conocidos, revisión completa y moneda homogénea; los ajustes negativos bloquean el cálculo.</p>
 <label>Restaurar hipótesis del mismo intervalo<input type="file" accept=".json,application/json" ref={file} disabled={busy} onChange={restore}/></label>
 <form method="post" onSubmit={submit} className="operation-form">
 <fieldset disabled={busy}><legend>Restricciones del negocio</legend><div className="op-grid"><label>Contribución total mínima ({r.currency_code})<input required inputMode="decimal" pattern={'-?'+amountPattern} maxLength={32} value={minimum} onChange={e=>{setMinimum(e.target.value);reset()}}/></label><label>Costo total máximo ({r.currency_code})<input inputMode="decimal" pattern={amountPattern} maxLength={31} placeholder="Sin límite" value={maximum} onChange={e=>{setMaximum(e.target.value);reset()}}/></label><label>Deterioro máximo de contribución por grupo ({r.currency_code})<input inputMode="decimal" pattern={amountPattern} maxLength={31} placeholder="Sin límite" value={deterioration} onChange={e=>{setDeterioration(e.target.value);reset()}}/></label></div><p>La contribución mínima inicial conserva el valor conocido del período. Puedes modificarla explícitamente. Los límites son hipótesis gerenciales, no autorizaciones de gasto.</p></fieldset>
 <fieldset disabled={busy}><legend>Alternativas independientes</legend>
 <div className="op-grid"><label>Buscar grupo para una excepción<input type="search" maxLength={160} value={filter} onChange={e=>{setFilter(e.target.value);setGroup('')}}/></label><label>Grupo de excepción<select value={group} onChange={e=>setGroup(e.target.value)}><option value="">Seleccionar</option>{available.map(g=><option key={g.key} value={g.key}>{name(g.key)}</option>)}</select></label></div><p>Se muestran hasta 80 coincidencias. Busca por nombre o identificador para localizar otros grupos. Cada alternativa puede tener hasta 30 excepciones.</p>
 {drafts.map(d=><article className="nx-eco-card" key={d.id}><div className="nx-eco-head"><h3>Alternativa</h3><button type="button" className="secondary" disabled={drafts.length===1} onClick={()=>{setDrafts(v=>v.filter(x=>x.id!==d.id));reset()}}>Quitar</button></div>
 <label>Nombre<input required minLength={2} maxLength={80} value={d.label} onChange={e=>update(d.id,x=>({...x,label:e.target.value}))}/></label><h4>Regla general</h4><RuleEditor rule={d.default_rule} currency={r.currency_code} onChange={rule=>update(d.id,x=>({...x,default_rule:rule}))}/>
 {d.overrides.map(o=><div className="panel" key={o.group_key}><strong>Excepción · {name(o.group_key)}</strong><RuleEditor rule={o.rule} currency={r.currency_code} onChange={rule=>update(d.id,x=>({...x,overrides:x.overrides.map(v=>v.group_key===o.group_key?{...v,rule}:v)}))}/><button type="button" className="secondary" onClick={()=>update(d.id,x=>({...x,overrides:x.overrides.filter(v=>v.group_key!==o.group_key)}))}>Quitar excepción</button></div>)}
 <button type="button" className="secondary" disabled={!group||d.overrides.length>=30||d.overrides.some(o=>o.group_key===group)} onClick={()=>addOverride(d.id)}>Agregar excepción del grupo seleccionado</button></article>)}
 <button type="button" className="secondary" disabled={drafts.length>=6} onClick={add}>Agregar alternativa</button><p>100 pb equivalen al 1 %. Una tarifa por kg reemplaza el costo logístico observado, no se añade a este. El cambio relativo modifica el costo registrado; los demás importes permanecen fijos.</p></fieldset>
 <label className="confirm"><input type="checkbox" required checked={confirmed} disabled={busy} onChange={e=>{setConfirmed(e.target.checked);if(!e.target.checked)setResult(null)}}/>Confirmo que las hipótesis no modifican contratos, tarifas reales, liquidaciones ni asientos.</label><button type="submit" disabled={!confirmed||busy}>Calcular alternativas</button></form>
 {message&&<p role="status">{message}</p>}
 {result&&<><h3>Resultado de la simulación</h3>{result.blockers.length>0&&<p role="alert">{result.blockers.map(b=>reasons[b]??b).join(' · ')}. No se simula sobre datos incompletos.</p>}{result.baseline&&<><p>Costo observado: {fmt(result.baseline.cost)} · Contribución observada: {fmt(result.baseline.contribution)} · Peso: {result.baseline.weight_kg} kg.</p><p>Mayor tarifa uniforme admisible dentro del intervalo calculado: <strong>{rate(result.maximum_uniform_rate)}</strong>. {result.maximum_uniform_rate===null?'Ni una tarifa de cero cumple las restricciones.':result.uniform_at_rate_cap?'Se alcanzó el límite numérico de búsqueda de la herramienta.':'El cálculo considera los límites declarados y el redondeo por grupo.'} No es una tarifa de mercado ni una recomendación de contratación.</p>
 <NexusDataTable label="Comparación de alternativas de tarifa" columns={[{label:'Alternativa'},{label:'Costo propuesto',numeric:true},{label:'Cambio costo',numeric:true},{label:'Contribución',numeric:true},{label:'Cambio contribución',numeric:true},{label:'Costo/kg',numeric:true},{label:'Mayor deterioro',numeric:true},{label:'Estado'}]} rows={result.cases.map(c=>({id:c.key,search:c.label,cells:[c.label,fmt(c.proposed_cost),fmt(c.cost_change),fmt(c.proposed_contribution),fmt(c.contribution_change),rate(c.proposed_cost_per_kg),fmt(c.maximum_group_deterioration),c.feasible?result.frontier.includes(c.key)?'Factible · no dominada':'Factible':c.blockers.map(b=>reasons[b]??b).join(' · ')]}))}/>
 <p>La frontera conserva las alternativas factibles que no son superadas simultáneamente en costo y deterioro máximo de grupos. No selecciona automáticamente un contrato.</p>
 {selectedCase&&<><label>Consultar detalle de alternativa<select value={selectedCase.key} onChange={e=>setDetail(e.target.value)}>{result.cases.map(c=><option key={c.key} value={c.key}>{c.label}</option>)}</select></label>{[selectedCase].map(c=><section key={c.key}><h4>{c.label} · distribución por grupo</h4><LogisticsPagedTable label={'Impacto de '+c.label} columns={[{label:'Grupo'},{label:'Peso kg',numeric:true},{label:'Método'},{label:'Costo anterior',numeric:true},{label:'Costo propuesto',numeric:true},{label:'Cambio contribución',numeric:true},{label:'Contribución propuesta/kg',numeric:true},{label:'Límite de deterioro'}]} rows={c.rows.map(g=>({id:g.key,search:name(g.key)+' '+g.key,cells:[name(g.key),g.weight_kg,ruleNames[g.rule.method],fmt(g.baseline_cost),fmt(g.proposed_cost),fmt(g.contribution_change),rate(g.proposed_contribution_per_kg),g.deterioration_exceeded?'Superado':'No superado']}))}/></section>)}</>}</>}
 <button type="button" className="secondary" onClick={()=>save(true)}>Exportar solo hipótesis JSON</button> <button type="button" className="secondary" onClick={()=>save()}>Exportar resultados completos JSON</button></>}
 </section>
}
