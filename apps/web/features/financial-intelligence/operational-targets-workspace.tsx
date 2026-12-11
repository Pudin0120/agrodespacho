'use client'
import {useState,useRef,type FormEvent,type ChangeEvent} from 'react'
import {operationalTargets,evaluateOperationalTargets} from './operational-targets.mjs'
import type {BudgetOperationalContext,OperationalTargetMetric,OperationalTargetResult,OperationalTarget} from './budget-operational-context.mjs'
import {NexusDataTable} from '../design/nexus-data-table'
const keys=Object.keys(operationalTargets) as OperationalTargetMetric[]
const labels:Record<string,string>={unrated:'Sin evaluación',on_target:'En meta',observed:'Variación observada',above_target:'Superior a meta',below_target:'Inferior a meta'}
const reasons:Record<string,string>={month_not_complete_or_unavailable:'Mes no terminado o datos no disponibles',other_currency_items_excluded:'Partidas excluidas por moneda',metric_unavailable:'Indicador no disponible',incomplete_operational_inputs:'Insumos operativos incompletos'}
export function OperationalTargetsWorkspace({context}:{context:BudgetOperationalContext}){
 const [values,setValues]=useState<Record<string,string>>({}),[result,setResult]=useState<OperationalTargetResult[]|null>(null),[confirmed,setConfirmed]=useState(false),[error,setError]=useState(''),[busy,setBusy]=useState(false)
 const file=useRef<HTMLInputElement>(null),lock=useRef(false)
 const getKey=(month:string,metric:string)=>month+':'+metric
 function reset(){setResult(null);setConfirmed(false);setError('')}
 function inputTargets():OperationalTarget[]{return context.rows.flatMap(r=>keys.flatMap(metric=>{const target=values[getKey(r.month_start,metric)]?.trim();return target?[{month_start:r.month_start,metric,target}]:[]}))}
 function evaluate(event:FormEvent<HTMLFormElement>){
  event.preventDefault();setError('');setResult(null)
  try{if(!confirmed||lock.current)throw Error('confirmation');const targets=inputTargets();if(!targets.length)throw Error('empty');setResult(evaluateOperationalTargets(context,targets))}catch{setError('Introduce al menos una meta válida. Las cantidades y porcentajes no pueden ser negativos; la contribución sí puede serlo.')}
 }
 function save(){
  if(!result)return
  const data={schema_version:1,source:'local_budget_operational_targets',organization_id:context.organization_id,budget_id:context.budget_id,scenario_revision_id:context.scenario_revision_id,input_sha256:context.input_sha256,currency_code:context.currency_code,start_month:context.start_month,as_of:context.as_of,targets:inputTargets(),evaluation:result}
  const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'})),a=document.createElement('a')
  a.href=url;a.download='agrodespacho-metas-'+context.budget_id+'-'+context.start_month+'.json';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000)
 }
 async function restore(e:ChangeEvent<HTMLInputElement>){
  const selected=e.target.files?.[0];if(!selected||lock.current)return
  lock.current=true;setBusy(true);reset()
  try{
   if(selected.size>1000000)throw Error('size')
   const data=JSON.parse(await selected.text())
   if(data?.schema_version!==1||data.source!=='local_budget_operational_targets'||data.organization_id!==context.organization_id||data.budget_id!==context.budget_id||data.scenario_revision_id!==context.scenario_revision_id||data.input_sha256!==context.input_sha256||data.currency_code!==context.currency_code||data.start_month!==context.start_month)throw Error('scope')
   const valid=evaluateOperationalTargets(context,data.targets)
   setValues(Object.fromEntries(valid.map(t=>[getKey(t.month_start,t.metric),t.target])))
  }catch{setError('El archivo no pertenece al presupuesto y ventana seleccionados o contiene metas inválidas.')}
  finally{lock.current=false;setBusy(false);if(file.current)file.current.value=''}
 }
 const display=(metric:OperationalTargetMetric,value:string|null)=>value===null?'—':value+(operationalTargets[metric].unit==='money'?' '+context.currency_code:operationalTargets[metric].unit==='kg'?' kg':operationalTargets[metric].unit==='percent'?' %':'')
 return <section className="panel"><h2>Metas operativas de gestión</h2><p>Define objetivos mensuales independientes de los importes presupuestarios aprobados. Son hipótesis locales de seguimiento, no compromisos de gasto ni cambios en la revisión de origen. Los meses futuros o parciales no reciben una calificación contra la meta mensual completa.</p>
 <label>Restaurar metas JSON<input ref={file} type="file" accept=".json,application/json" disabled={busy} onChange={restore}/></label>
 <form method="post" className="operation-form" onSubmit={evaluate}>
 {context.rows.map(r=><details key={r.month_start} open={context.rows.length===1?true:undefined}><summary>{r.month_start.slice(0,7)} · {Object.keys(values).filter(k=>k.startsWith(r.month_start+':')&&values[k].trim()).length} metas</summary><div className="op-grid">{keys.map(metric=>{const def=operationalTargets[metric],key=getKey(r.month_start,metric);return <label key={metric}>{def.label}{def.unit==='money'?' ('+context.currency_code+')':''}<input inputMode={def.unit==='count'?'numeric':'decimal'} maxLength={32} pattern={def.unit==='count'?'[0-9]{1,15}':metric==='known_contribution'?'-?[0-9]{1,22}([.][0-9]{1,8})?':'[0-9]{1,22}([.][0-9]{1,8})?'} placeholder="Sin meta" disabled={busy} value={values[key]??''} onChange={e=>{const value=e.target.value;setValues(v=>({...v,[key]:value}));reset()}}/></label>})}</div></details>)}
 <p>El costo logístico se compara sin calificación favorable o desfavorable: puede cambiar por volumen, distancia, vehículo y condiciones comerciales. La cobertura se mide por partidas y no certifica exactitud contable.</p>
 <label className="confirm"><input type="checkbox" checked={confirmed} required disabled={busy} onChange={e=>{setConfirmed(e.target.checked);if(!e.target.checked)setResult(null)}}/>Confirmo que las metas son operativas y que solo se evalúan meses transcurridos con cobertura suficiente.</label><button type="submit" disabled={busy||!confirmed}>Evaluar metas</button></form>
 {error&&<p role="alert">{error}</p>}
 {result&&<><NexusDataTable label="Seguimiento de objetivos operativos" columns={[{label:'Mes'},{label:'Indicador'},{label:'Meta',numeric:true},{label:'Observado',numeric:true},{label:'Variación',numeric:true},{label:'Estado'},{label:'Motivo'}]} rows={result.map(r=>({id:getKey(r.month_start,r.metric),search:r.month_start+' '+operationalTargets[r.metric].label,cells:[r.month_start.slice(0,7),operationalTargets[r.metric].label,display(r.metric,r.target),display(r.metric,r.actual),display(r.metric,r.delta),labels[r.status],r.reason?reasons[r.reason]??r.reason:'—']}))}/><button type="button" className="secondary" onClick={save}>Exportar metas y evaluación JSON</button><p>Al importar se recalculan las metas usando los datos operativos consultados en la sesión, no los resultados guardados anteriormente.</p></>}
 </section>
}
