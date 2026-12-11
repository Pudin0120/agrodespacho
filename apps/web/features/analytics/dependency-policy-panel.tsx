'use client'
import {useState,type FormEvent} from 'react'
import {evaluateDependencyPolicy,type Concentration,type DependencyPolicy} from './concentration.mjs'
export function DependencyPolicyPanel({result}:{result:Concentration}){
 const [first,setFirst]=useState(''),[three,setThree]=useState(''),[assessment,setAssessment]=useState<ReturnType<typeof evaluateDependencyPolicy>|null>(null),[policy,setPolicy]=useState<DependencyPolicy|null>(null),[message,setMessage]=useState('')
 const reset=()=>{setAssessment(null);setPolicy(null);setMessage('')}
 function calculate(e:FormEvent<HTMLFormElement>){
  e.preventDefault();reset()
  try{
   if(!/^\d{1,5}$/.test(first)||!/^\d{1,5}$/.test(three))throw Error('threshold')
   const next={maximum_top_1_bps:Number(first),maximum_top_3_bps:Number(three)}
   const output=evaluateDependencyPolicy(result,next);setPolicy(next);setAssessment(output)
  }catch{setMessage('Define límites enteros entre 0 y 10000 pb; el límite de tres grupos debe ser igual o superior al de uno.')}
 }
 function save(){
  const data={result,policy,assessment}
  const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}))
  const a=document.createElement('a');a.href=url;a.download='agrodespacho-concentracion-'+result.scope.dimension+'-'+result.scope.to+'.json'
  document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000)
 }
 return <section className="panel"><h2>Límites internos de concentración</h2><p>Define umbrales gerenciales propios, no límites regulatorios ni criterios de solvencia. Se evalúa la participación exacta antes de redondear; si la cobertura es insuficiente, no se asigna un cumplimiento.</p>
 <form method="post" className="operation-form" onSubmit={calculate}><div className="op-grid"><label>Máximo del grupo principal (pb)<input type="number" min={0} max={10000} step={1} required value={first} onChange={e=>{setFirst(e.target.value);reset()}}/></label><label>Máximo de los tres primeros grupos (pb)<input type="number" min={0} max={10000} step={1} required value={three} onChange={e=>{setThree(e.target.value);reset()}}/></label></div><p>100 pb equivalen al 1 %. Las metas no se guardan en el ERP ni generan bloqueos de operaciones.</p><button type="submit">Evaluar límites</button></form>
 {message&&<p role="alert">{message}</p>}
 {assessment&&<dl className="nx-eco-facts">{([['top_1','Grupo principal'],['top_3','Tres primeros grupos']] as const).map(([key,label])=>{const a=assessment[key];return <div key={key}><dt>{label} · límite {(a.threshold_bps/100).toFixed(2)} %</dt><dd>{a.observed===null?'No evaluable':a.observed+' % · '+(a.status==='exceeded'?'Supera límite':'Dentro del límite')}</dd></div>})}</dl>}
 <button type="button" className="secondary" onClick={save}>Exportar resultados visibles y límites JSON</button></section>
}
