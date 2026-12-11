'use client'
import {useState} from 'react'
import type {TermsAlternative,TermsPolicy} from './working-capital-terms.mjs'
const fields=['collection_shift_days','purchase_shift_days','expense_shift_days'] as const
const labels={collection_shift_days:'Cobros de nuevas ventas',purchase_shift_days:'Pagos de compras',expense_shift_days:'Pagos de gastos'}
const valid=(v:string)=>/^-?\d{1,3}$/.test(v)&&Number(v)>=-180&&Number(v)<=180
export function TermsPolicyForm({org,scenario,revision,policy,currency}:{org:string;scenario:string;revision:string;policy:TermsPolicy;currency:string}){
 const [rows,setRows]=useState(policy.alternatives.map((r,i)=>({id:i+1,values:fields.map(k=>String(r[k]))}))),[counter,setCounter]=useState(policy.alternatives.length+1)
 const keys=rows.map(r=>r.values.join(':')),normalized=rows.map(r=>r.values.map(Number).join(':'))
 const ready=rows.length>0&&rows.every(r=>r.values.every(valid)&&r.values.some(v=>Number(v)!==0))&&new Set(normalized).size===rows.length
 return <form method="get" className="operation-form"><input type="hidden" name="org" value={org}/><input type="hidden" name="scenario" value={scenario}/><input type="hidden" name="revision" value={revision}/><input type="hidden" name="evaluate" value="1"/>
 <p>Los desplazamientos se expresan en días calendario respecto de los plazos registrados en el escenario: negativo adelanta y positivo aplaza. No se alteran las ventas, los costos, los impuestos ni los saldos de apertura. Las fechas quedan entre el día de causación y 730 días posteriores.</p>
 {rows.map((r,i)=><section className="nx-eco-card" key={r.id}><div className="nx-eco-head"><h3>Alternativa {i+1}</h3><button type="button" className="secondary" disabled={rows.length===1} onClick={()=>setRows(v=>v.filter(x=>x.id!==r.id))}>Quitar</button></div><input type="hidden" name="terms" value={keys[i]}/><div className="op-grid">{fields.map((k,j)=><label key={k}>{labels[k]} (días)<input type="number" min={-180} max={180} step={1} required value={r.values[j]} onChange={e=>{const value=e.target.value;setRows(all=>all.map(x=>x.id===r.id?{...x,values:x.values.map((v,n)=>n===j?value:v)}:x))}}/></label>)}</div></section>)}
 <button type="button" className="secondary" disabled={rows.length>=12} onClick={()=>{setRows(v=>[...v,{id:counter,values:['0','0','0']}]);setCounter(v=>v+1)}}>Agregar alternativa</button>
 {!ready&&<p role="status">Cada alternativa debe ser distinta, incluir al menos un cambio y contener días enteros entre −180 y 180.</p>}
 <div className="op-grid"><label>Reserva mínima de efectivo ({currency})<input name="reserve" inputMode="decimal" pattern="[0-9]{1,22}([.][0-9]{1,2})?" maxLength={25} required defaultValue={policy.minimum_reserve}/></label><label>Límite de pagos programados después del horizonte<input name="tail" inputMode="decimal" pattern="[0-9]{1,22}([.][0-9]{1,2})?" maxLength={25} placeholder="Sin límite" defaultValue={policy.maximum_tail_payments??''}/></label><label>Observaciones operativas<select name="clear" defaultValue={policy.require_no_operational_issues?'1':'0'}><option value="1">Excluir casos con observaciones</option><option value="0">Mostrar sin esta restricción</option></select></label></div>
 <label className="confirm"><input type="checkbox" required/>Confirmo que los nuevos plazos son hipótesis negociables y que no implican descuentos, mora, intereses ni cambios contractuales automáticos.</label><button type="submit" disabled={!ready}>Comparar condiciones de cobro y pago</button></form>
}
