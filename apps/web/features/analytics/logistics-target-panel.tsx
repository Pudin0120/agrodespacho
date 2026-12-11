'use client'
import {useState,type FormEvent} from 'react'
import {evaluateLogisticsTarget,type LogisticsTargetResult} from './logistics-target.mjs'
import type {LogisticsEfficiency} from './logistics-efficiency.mjs'
import {LogisticsPagedTable} from './logistics-paged-table'
const statuses={unrated:'Sin evaluación',exceeded:'Supera meta',within:'Dentro de meta'}
const reasons:Record<string,string>={window_incomplete:'Lectura incompleta',other_currency_excluded:'Partidas de otras monedas excluidas',incomplete_reviewed_cost_weight:'Falta revisión completa de costo y peso'}
export function LogisticsTargetPanel({r,names}:{r:LogisticsEfficiency;names:Record<string,string>}){
 const [value,setValue]=useState(''),[result,setResult]=useState<LogisticsTargetResult|null>(null),[error,setError]=useState('')
 function submit(e:FormEvent<HTMLFormElement>){
  e.preventDefault();setResult(null);setError('')
  try{setResult(evaluateLogisticsTarget(r,{maximum_cost_per_kg:value}))}catch{setError('Introduce una meta no negativa con un máximo de ocho decimales.')}
 }
 const name=(k:string)=>k==='total'?'Total del período':k==='unassigned'?'Sin asignar':names[k]??k
 function save(){
  if(!result)return
  const url=URL.createObjectURL(new Blob([JSON.stringify({result,source:r},null,2)],{type:'application/json'})),a=document.createElement('a');a.href=url;a.download='agrodespacho-meta-logistica-'+r.scope.to+'.json';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000)
 }
 return <section className="panel"><h2>Meta interna de costo por kilogramo</h2><p>Establece un límite de gestión para comparar los grupos y el período. No modifica tarifas, liquidaciones, contratos ni presupuestos aprobados. Solo se evalúan partidas con revisión completa de costos y pesos.</p><form method="post" className="operation-form" onSubmit={submit}><label>Costo máximo ({r.currency_code}/kg)<input required inputMode="decimal" pattern="[0-9]{1,22}([.][0-9]{1,8})?" maxLength={31} value={value} onChange={e=>{setValue(e.target.value);setResult(null);setError('')}}/></label><button type="submit">Evaluar meta</button></form>{error&&<p role="alert">{error}</p>}
 {result&&<><LogisticsPagedTable label="Cumplimiento del costo unitario interno" columns={[{label:'Grupo'},{label:'Meta',numeric:true},{label:'Costo observado',numeric:true},{label:'Evaluación'},{label:'Motivo'}]} rows={[result.summary,...result.groups].map(g=>({id:g.key,search:name(g.key),cells:[name(g.key),result.maximum_cost_per_kg+' '+r.currency_code+'/kg',g.observed===null?'—':g.observed+' '+r.currency_code+'/kg',statuses[g.status],g.reason?reasons[g.reason]??g.reason:'—']}))}/><p>La evaluación compara importes exactos antes de redondear. Un costo superior no identifica por sí solo ineficiencia, pues la distancia y composición de cargas pueden ser diferentes.</p><button type="button" className="secondary" onClick={save}>Exportar meta y evaluación JSON</button></>}
 </section>
}
