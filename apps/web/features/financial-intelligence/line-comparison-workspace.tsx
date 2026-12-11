'use client'
import {useRef,useState,type FormEvent,type ChangeEvent} from 'react'
import {NexusDataTable} from '../design/nexus-data-table'
import {formatFinancialAmount} from '../finance/financial-model.mjs'
import {defaultLineComparisonPolicy,validateLineComparisonPolicy,compareLineProfitability,copyMatchingLineAssignments,type LineComparisonPolicy,type LineComparison} from './line-comparison.mjs'
import type {ScenarioComparison} from './scenario-comparison.mjs'
import type {SourceEconomics} from './source-economics.mjs'
import {bucketLabels} from './labels'
const unallocated='unallocated'
const methods={direct:'Directo a una línea',revenue_month:'Proporcional a ingresos del mes',unallocated:'Sin asignar'}
type RevisionPolicy=LineComparisonPolicy['revisions'][number]
export function LineComparisonWorkspace({comparison,sources}:{comparison:ScenarioComparison;sources:SourceEconomics[]}){
 const [policy,setPolicy]=useState(()=>defaultLineComparisonPolicy(sources)),[active,setActive]=useState(sources[0].revision_id),[result,setResult]=useState<LineComparison|null>(null),[confirmed,setConfirmed]=useState(false),[message,setMessage]=useState(''),[busy,setBusy]=useState(false)
 const file=useRef<HTMLInputElement>(null),lock=useRef(false)
 const fmt=(v:string)=>formatFinancialAmount(v,comparison.currency_code)
 const title=(id:string)=>{const r=comparison.variants.find(v=>v.revision_id===id);return r?r.title+' · v'+r.revision:id}
 const name=(id:string)=>id===unallocated?'Sin asignar':policy.groups.find(g=>g.id===id)?.label??id
 const source=sources.find(s=>s.revision_id===active)!,current=policy.revisions.find(r=>r.revision_id===active)!
 const sales=new Map(source.sales_rows.map(r=>[r.source_id,r])),expenses=new Map(source.expense_rows.map(r=>[r.source_id,r]))
 function edit(fn:(p:LineComparisonPolicy)=>LineComparisonPolicy){setPolicy(fn);setConfirmed(false);setResult(null);setMessage('')}
 function revision(fn:(r:RevisionPolicy)=>RevisionPolicy){edit(p=>({...p,revisions:p.revisions.map(r=>r.revision_id===active?fn(r):r)}))}
 function add(){
  if(policy.groups.length>=12)return
  const id='line_'+crypto.randomUUID().replaceAll('-','').slice(0,24)
  let n=policy.groups.length+1
  while(policy.groups.some(g=>g.label==='Línea comercial '+n))n++
  edit(p=>({...p,groups:[...p.groups,{id,label:'Línea comercial '+n}]}))
 }
 function remove(id:string){
  if(policy.groups.length<=1)return
  edit(p=>({...p,groups:p.groups.filter(g=>g.id!==id),revisions:p.revisions.map(r=>({...r,sales:r.sales.map(s=>s.group_id===id?{...s,group_id:unallocated}:s),expenses:r.expenses.map(s=>s.group_id===id?{...s,method:'unallocated',group_id:null}:s)}))}))
 }
 function copy(){
  try{const next=copyMatchingLineAssignments(sources,policy,sources[0].revision_id,active);edit(()=>next.policy);setMessage('Se copiaron '+next.sales+' asignaciones de ventas y '+next.expenses+' de gastos con identidad, categoría y concepto coincidentes. Revisa su equivalencia económica.')}
  catch{setMessage('No se pudieron copiar las asignaciones. Revisa primero las líneas comunes.')}
 }
 function submit(e:FormEvent<HTMLFormElement>){
  e.preventDefault();setResult(null);setMessage('')
  try{if(!confirmed||lock.current)throw Error('confirmation');setResult(compareLineProfitability(comparison,sources,policy))}
  catch{setMessage('No se pudo conciliar la comparación. Verifica los nombres de línea, la distribución y las revisiones.')}
 }
 function save(){
  if(!result)return
  const url=URL.createObjectURL(new Blob([JSON.stringify(result,null,2)],{type:'application/json'}))
  const a=document.createElement('a');a.href=url;a.download='agrodespacho-comparacion-lineas-'+result.reference_revision_id+'.json';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000)
 }
 async function restore(e:ChangeEvent<HTMLInputElement>){
  const f=e.target.files?.[0];if(!f||lock.current)return
  lock.current=true;setBusy(true);setResult(null);setConfirmed(false);setMessage('')
  try{
   if(f.size>5000000)throw Error('size')
   const v=JSON.parse(await f.text())
   if(v?.source!=='pinned_management_line_comparison'||v.organization_id!==comparison.organization_id||v.reference_revision_id!==comparison.reference_revision_id||v.classification_version_id!==comparison.classification_version_id||v.currency_code!==comparison.currency_code||!Array.isArray(v.variants)||v.variants.length!==sources.length||!sources.every((s,i)=>s.revision_id===v.variants[i]?.revision_id&&s.input_sha256===v.variants[i]?.input_sha256))throw Error('scope')
   setPolicy(validateLineComparisonPolicy(sources,v.policy));setMessage('Distribución restaurada. Confirma y recalcula; no se reutilizan las cifras del archivo.')
  }catch{setMessage('El archivo no corresponde a las revisiones fijadas o sus asignaciones son inválidas.')}
  finally{lock.current=false;setBusy(false);if(file.current)file.current.value=''}
 }
 const options=()=>policy.groups.map(g=><option key={g.id} value={g.id}>{g.label}</option>)
 return <section className="panel"><h2>Comparación de rentabilidad por líneas comunes</h2><p>La primera revisión es la referencia. Las líneas son agrupaciones gerenciales explícitas, no dimensiones contables verificadas. Cada revisión conserva sus propias ventas, costos y gastos; asigna las hipótesis a una taxonomía compartida para comparar resultados.</p>
 <label>Restaurar comparación exportada<input type="file" accept=".json,application/json" ref={file} disabled={busy} onChange={restore}/></label>
 <form method="post" className="operation-form" onSubmit={submit}>
 <fieldset disabled={busy}><legend>1 · Líneas comunes</legend><div className="op-grid">{policy.groups.map(g=><div key={g.id}><label>Nombre de línea<input value={g.label} minLength={2} maxLength={80} required onChange={e=>{const label=e.target.value;edit(p=>({...p,groups:p.groups.map(x=>x.id===g.id?{...x,label}:x)}))}}/></label><button type="button" className="secondary" disabled={policy.groups.length<=1} onClick={()=>remove(g.id)}>Quitar línea</button></div>)}</div><button type="button" className="secondary" disabled={policy.groups.length>=12} onClick={add}>Agregar línea</button></fieldset>
 <fieldset disabled={busy}><legend>2 · Asignaciones por revisión</legend><label>Revisión que estás editando<select value={active} onChange={e=>setActive(e.target.value)}>{sources.map((s,i)=><option key={s.revision_id} value={s.revision_id}>{i===0?'Referencia · ':''}{title(s.revision_id)}</option>)}</select></label>
 <NexusDataTable label="Cobertura de asignaciones" columns={[{label:'Revisión'},{label:'Ventas asignadas'},{label:'Gastos con criterio explícito'}]} rows={policy.revisions.map(r=>({id:r.revision_id,search:title(r.revision_id),cells:[title(r.revision_id),r.sales.filter(s=>s.group_id!==unallocated).length+' / '+r.sales.length,r.expenses.filter(s=>s.method!=='unallocated').length+' / '+r.expenses.length]}))}/>
 {active!==sources[0].revision_id&&<button type="button" className="secondary" onClick={copy}>Copiar asignaciones coincidentes desde la referencia</button>}
 <p>La copia usa identificador, categoría y etiqueta iguales, no similitud de nombres. No asigna filas nuevas ni certifica que las operaciones sean equivalentes.</p>
 <h3>Ventas y costos directos</h3><div className="op-grid">{current.sales.map(s=>{const row=sales.get(s.source_id)!;return <label key={s.source_id}>{row.date} · {row.label} · {fmt(row.net_sales)}<select value={s.group_id} onChange={e=>{const group_id=e.target.value;revision(r=>({...r,sales:r.sales.map(x=>x.source_id===s.source_id?{...x,group_id}:x)}))}}><option value={unallocated}>Sin asignar</option>{options()}</select></label>})}</div>
 {!current.sales.length&&<p>No hay ventas generadas.</p>}
 <h3>Gastos operativos</h3><div className="op-grid">{current.expenses.map(s=>{const row=expenses.get(s.source_id)!;return <article className="nx-eco-card" key={s.source_id}><strong>{row.date} · {row.label}</strong><p>{bucketLabels[row.expense_bucket]??row.expense_bucket} · {fmt(row.net_expense)}</p><label>Criterio<select value={s.method} onChange={e=>{const method=e.target.value as RevisionPolicy['expenses'][number]['method'];revision(r=>({...r,expenses:r.expenses.map(x=>x.source_id===s.source_id?{...x,method,group_id:method==='direct'?policy.groups[0].id:null}:x)}))}}>{Object.entries(methods).map(([k,label])=><option key={k} value={k}>{label}</option>)}</select></label>{s.method==='direct'&&<label>Línea<select value={s.group_id??''} onChange={e=>{const group_id=e.target.value;revision(r=>({...r,expenses:r.expenses.map(x=>x.source_id===s.source_id?{...x,group_id}:x)}))}}>{options()}</select></label>}</article>})}</div>
 <button type="button" className="secondary" disabled={!current.expenses.length} onClick={()=>revision(r=>({...r,expenses:r.expenses.map(s=>({...s,method:'revenue_month',group_id:null}))}))}>Distribuir gastos de esta revisión por ingresos</button>
 <p>Los gastos no asignados y los meses sin ingresos se conservan en una línea residual. El reparto proporcional incluye los ingresos sin asignar. Los ajustes manuales quedan separados.</p></fieldset>
 <label className="confirm"><input type="checkbox" checked={confirmed} required disabled={busy} onChange={e=>{setConfirmed(e.target.checked);if(!e.target.checked)setResult(null)}}/>Confirmo que las líneas y criterios de distribución son comparables y que sus cambios pueden influir en las desviaciones.</label><button type="submit" disabled={busy||!confirmed}>Comparar rentabilidad</button></form>
 {message&&<p role="status">{message}</p>}
 {result&&<><h3>Resultado operativo por línea</h3><NexusDataTable label="Desviaciones de resultado operativo frente a referencia" columns={[{label:'Línea'},{label:'Referencia',numeric:true},...result.variants.slice(1).map(v=>({label:v.title+' · v'+v.revision,numeric:true}))]} rows={result.groups.map((g,i)=>({id:g.group_id,search:g.label,cells:[g.label,fmt(result.variants[0].groups[i].reference.operating_result),...result.variants.slice(1).map(v=>fmt(v.groups[i].delta.operating_result))]}))}/>
 {result.variants.slice(1).map(v=><section key={v.revision_id}><h3>{title(v.revision_id)} · puente de desviaciones</h3><NexusDataTable label="Variación por línea comercial" columns={[{label:'Línea'},{label:'Ingresos Δ',numeric:true},{label:'Costos directos Δ',numeric:true},{label:'Gasto asignado Δ',numeric:true},{label:'Resultado operativo Δ',numeric:true},{label:'Margen Δ (pp)'},{label:'Cobros posteriores Δ',numeric:true}]} rows={v.groups.map(g=>({id:g.group_id,search:name(g.group_id),cells:[name(g.group_id),fmt(g.delta.net_sales),fmt(g.delta.direct_cost),fmt(g.delta.assigned_operating_expense),fmt(g.delta.operating_result),g.margin_change_pp??'—',fmt(g.delta.collections_after_horizon)]}))}/>
 <p>Variación operativa generada: {fmt(v.summary.delta.operating_result)} · Variación manual: {fmt(v.summary.manual_delta)} · Variación operativa total: <strong>{fmt(v.summary.projected_delta)}</strong>.</p>
 <details><summary>Desviaciones mensuales por línea</summary><NexusDataTable label="Resultado operativo mensual comparado" columns={[{label:'Mes'},...result.groups.map(g=>({label:g.label,numeric:true})),{label:'Manual Δ',numeric:true},{label:'Total Δ',numeric:true}]} rows={v.months.map(m=>({id:m.month_start,search:m.month_start,cells:[m.month_start.slice(0,7),...m.groups.map(g=>fmt(g.delta.operating_result)),fmt(m.manual_delta),fmt(m.projected_delta)]}))}/></details>
 <details><summary>Detalle de gastos asignados de la alternativa</summary><NexusDataTable label="Distribución de gastos" columns={[{label:'Mes'},{label:'Concepto'},{label:'Gasto',numeric:true},{label:'Criterio'},{label:'Distribución'}]} rows={v.expense_allocations.map(a=>({id:a.source_id,search:a.label,cells:[a.month_start.slice(0,7),a.label,fmt(a.net_expense),methods[a.method]+(a.fallback?' · Sin ingresos':''),a.parts.map(p=>name(p.group_id)+': '+fmt(p.amount)).join(' / ')]}))}/></details></section>)}
 <p>La variación es alternativa menos referencia. El resultado por línea incluye gastos repartidos; cambios de asignación y de actividad pueden explicar la desviación. Los puntos porcentuales usan los márgenes redondeados visibles. No se genera una selección automática de líneas ni se modifican libros.</p><button type="button" className="secondary" onClick={save}>Exportar comparación exacta y asignaciones JSON</button></>}
 </section>
}
