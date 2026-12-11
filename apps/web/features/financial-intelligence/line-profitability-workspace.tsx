'use client'
import {useRef,useState,type ChangeEvent,type FormEvent} from 'react'
import {NexusDataTable} from '../design/nexus-data-table'
import {formatFinancialAmount} from '../finance/financial-model.mjs'
import {defaultLinePolicy,validateLinePolicy,analyzeLineProfitability,type LinePolicy,type LineProfitability} from './line-profitability.mjs'
import type {SourceEconomics} from './source-economics.mjs'
import {bucketLabels} from './labels'
const unallocated='unallocated'
const methods={direct:'Asignación directa',revenue_month:'Proporcional a ingresos netos del mes',unallocated:'Sin asignar'}
export function LineProfitabilityWorkspace({economics:e}:{economics:SourceEconomics}){
 const [policy,setPolicy]=useState<LinePolicy>(()=>defaultLinePolicy(e)),[result,setResult]=useState<LineProfitability|null>(null),[confirmed,setConfirmed]=useState(false),[message,setMessage]=useState(''),[busy,setBusy]=useState(false)
 const file=useRef<HTMLInputElement>(null),lock=useRef(false)
 function edit(fn:(p:LinePolicy)=>LinePolicy){setPolicy(fn);setResult(null);setConfirmed(false);setMessage('')}
 const fmt=(v:string)=>formatFinancialAmount(v,e.currency_code)
 const groupLabel=(id:string)=>id===unallocated?'Sin asignar':policy.groups.find(g=>g.id===id)?.label??id
 function removeGroup(id:string){
  if(policy.groups.length<=1)return
  edit(p=>({...p,groups:p.groups.filter(g=>g.id!==id),sales:p.sales.map(s=>s.group_id===id?{...s,group_id:unallocated}:s),expenses:p.expenses.map(s=>s.group_id===id?{...s,method:'unallocated',group_id:null}:s)}))
 }
 function addGroup(){
  if(policy.groups.length>=12)return
  const id='line_'+crypto.randomUUID().replaceAll('-','').slice(0,24)
  let n=policy.groups.length+1
  while(policy.groups.some(g=>g.label==='Línea comercial '+n))n++
  edit(p=>({...p,groups:[...p.groups,{id,label:'Línea comercial '+n}]}))
 }
 function calculate(event:FormEvent<HTMLFormElement>){
  event.preventDefault();setMessage('');setResult(null)
  try{if(!confirmed||lock.current)throw Error('confirmation');setResult(analyzeLineProfitability(e,policy))}
  catch{setMessage('No se pudo conciliar la distribución. Revisa nombres de líneas, asignaciones y disponibilidad de las hipótesis.')}
 }
 function save(){
  if(!result)return
  const url=URL.createObjectURL(new Blob([JSON.stringify(result,null,2)],{type:'application/json'}))
  const anchor=document.createElement('a');anchor.href=url;anchor.download='agrodespacho-rentabilidad-'+e.revision_id+'.json';document.body.appendChild(anchor);anchor.click();anchor.remove();setTimeout(()=>URL.revokeObjectURL(url),1000)
 }
 async function restore(event:ChangeEvent<HTMLInputElement>){
  const selected=event.target.files?.[0];if(!selected||lock.current)return
  lock.current=true;setBusy(true);setResult(null);setConfirmed(false);setMessage('')
  try{
   if(selected.size>2000000)throw Error('size')
   const data=JSON.parse(await selected.text())
   if(data?.source!=='management_line_profitability_hypotheses'||data.organization_id!==e.organization_id||data.scenario_id!==e.scenario_id||data.revision_id!==e.revision_id||data.input_sha256!==e.input_sha256||data.currency_code!==e.currency_code)throw Error('scope')
   setPolicy(validateLinePolicy(e,data.policy));setMessage('Hipótesis importadas. Confirma y recalcula con esta revisión; los resultados del archivo no se reutilizan.')
  }catch{setMessage('El archivo no pertenece a esta revisión o contiene asignaciones inválidas.')}
  finally{lock.current=false;setBusy(false);if(file.current)file.current.value=''}
 }
 const rowsById=new Map(e.sales_rows.map(s=>[s.source_id,s])),expensesById=new Map(e.expense_rows.map(s=>[s.source_id,s]))
 const options=()=>policy.groups.map(g=><option key={g.id} value={g.id}>{g.label}</option>)
 return <section className="panel"><h2>Rentabilidad por líneas comerciales simuladas</h2><p>Define agrupaciones de gestión, por ejemplo papa de primera, papa industrial o intermediación. La asignación es explícita y no identifica productos, terceros o centros de costo reales por sí sola. Los gastos de financiación, impuestos y ajustes manuales permanecen fuera del reparto operativo.</p>
 <label>Restaurar distribución de esta revisión<input ref={file} type="file" accept=".json,application/json" disabled={busy} onChange={restore}/></label>
 <form method="post" onSubmit={calculate} className="operation-form">
 <fieldset disabled={busy}><legend>Líneas de gestión (máximo 12)</legend><div className="op-grid">{policy.groups.map(g=><div key={g.id}><label>Nombre de línea<input value={g.label} required minLength={2} maxLength={80} onChange={event=>{const label=event.target.value;edit(p=>({...p,groups:p.groups.map(x=>x.id===g.id?{...x,label}:x)}))}}/></label><button type="button" className="secondary" disabled={policy.groups.length<=1} onClick={()=>removeGroup(g.id)}>Eliminar línea</button></div>)}</div><button type="button" className="secondary" disabled={policy.groups.length>=12} onClick={addGroup}>Añadir línea</button><p>Eliminar una línea devuelve sus asignaciones a «Sin asignar».</p></fieldset>
 <fieldset disabled={busy}><legend>Asignación de ventas y sus costos directos</legend>{policy.sales.length?<div className="op-grid">{policy.sales.map(s=>{const row=rowsById.get(s.source_id)!;return <label key={s.source_id}>{row.date} · {row.label} · {fmt(row.net_sales)}<select value={s.group_id} onChange={event=>{const group_id=event.target.value;edit(p=>({...p,sales:p.sales.map(x=>x.source_id===s.source_id?{...x,group_id}:x)}))}}><option value={unallocated}>Sin asignar</option>{options()}</select></label>})}</div>:<p>No hay hipótesis de venta generadas.</p>}</fieldset>
 <fieldset disabled={busy}><legend>Distribución de gastos operativos</legend>{policy.expenses.length?<div className="op-grid">{policy.expenses.map(s=>{const row=expensesById.get(s.source_id)!;return <div className="nx-eco-card" key={s.source_id}><strong>{row.date} · {row.label}</strong><p>{bucketLabels[row.expense_bucket]??row.expense_bucket} · {fmt(row.net_expense)}</p><label>Método<select value={s.method} onChange={event=>{const method=event.target.value as LinePolicy['expenses'][number]['method'];edit(p=>({...p,expenses:p.expenses.map(x=>x.source_id===s.source_id?{...x,method,group_id:method==='direct'?p.groups[0].id:null}:x)}))}}>{Object.entries(methods).map(([k,label])=><option key={k} value={k}>{label}</option>)}</select></label>{s.method==='direct'&&<label>Línea de destino<select required value={s.group_id??''} onChange={event=>{const group_id=event.target.value;edit(p=>({...p,expenses:p.expenses.map(x=>x.source_id===s.source_id?{...x,group_id}:x)}))}}>{options()}</select></label>}</div>})}</div>:<p>No hay gastos operativos generados para distribuir.</p>}<p>La distribución proporcional utiliza los ingresos netos causados en el mismo mes, incluso los de ventas sin asignación. Si no hay ingresos en ese mes, el gasto permanece sin asignar. Se distribuyen centavos completos sin cambiar el resultado consolidado.</p><button type="button" className="secondary" disabled={!policy.expenses.length} onClick={()=>edit(p=>({...p,expenses:p.expenses.map(s=>({...s,method:'revenue_month',group_id:null}))}))}>Asignar todos los gastos proporcionalmente</button></fieldset>
 <label className="confirm"><input type="checkbox" required checked={confirmed} onChange={event=>{setConfirmed(event.target.checked);if(!event.target.checked)setResult(null)}}/>Confirmo que las agrupaciones y criterios son hipótesis gerenciales y que no representan costos contables aprobados por producto.</label><button type="submit" disabled={!confirmed||busy}>Calcular rentabilidad distribuida</button></form>
 {message&&<p role="status">{message}</p>}
 {result&&<><h3>Resultado operativo por línea</h3><NexusDataTable label="Rentabilidad de líneas simuladas" columns={[{label:'Línea'},{label:'Ventas netas',numeric:true},{label:'Costo directo',numeric:true},{label:'Contribución',numeric:true},{label:'Gasto asignado',numeric:true},{label:'Resultado operativo',numeric:true},{label:'Margen'},{label:'Cobros dentro',numeric:true},{label:'Cobros posteriores',numeric:true}]} rows={result.groups.map(g=>({id:g.group_id,search:g.label,cells:[g.label,fmt(g.net_sales),fmt(g.direct_cost),fmt(g.direct_contribution),fmt(g.assigned_operating_expense),fmt(g.operating_result),g.margin_percent===null?'—':g.margin_percent+' %',fmt(g.collections_in_horizon),fmt(g.collections_after_horizon)]}))}/>
 <p>Resultado operativo de todas las hipótesis: <strong>{fmt(result.summary.operating_result)}</strong>. Ajuste manual operativo independiente: {fmt(result.summary.manual_operating_result)}. Resultado operativo total de la revisión: {fmt(result.summary.projected_operating_result)}.</p>
 <NexusDataTable label="Resultado operativo por mes y línea" columns={[{label:'Mes'},...result.groups.map(g=>({label:g.label,numeric:true})),{label:'Total generado',numeric:true},{label:'Manual',numeric:true},{label:'Total proyectado',numeric:true}]} rows={result.months.map(m=>({id:m.month_start,search:m.month_start,cells:[m.month_start.slice(0,7),...m.groups.map(g=>fmt(g.operating_result)),fmt(m.total.operating_result),fmt(m.manual_operating_result),fmt(m.projected_operating_result)]}))}/>
 <details><summary>Distribución exacta de cada gasto</summary><NexusDataTable label="Evidencia de reparto" columns={[{label:'Mes'},{label:'Concepto'},{label:'Importe',numeric:true},{label:'Método'},{label:'Distribución'}]} rows={result.expense_allocations.map(a=>({id:a.source_id,search:a.label+' '+a.month_start,cells:[a.month_start.slice(0,7),a.label,fmt(a.net_expense),methods[a.method]+(a.fallback?' · Sin ingresos en el mes':''),a.parts.map(p=>groupLabel(p.group_id)+': '+fmt(p.amount)).join(' / ')]}))}/></details>
 <p>Los cobros incluyen impuestos y se agrupan por el mes de causación de la venta, no por la fecha del recaudo. No se suman cantidades de unidades diferentes. Este cálculo no modifica la revisión ni el libro oficial.</p><button type="button" className="secondary" onClick={save}>Exportar hipótesis y resultados JSON</button></>}
 </section>
}
