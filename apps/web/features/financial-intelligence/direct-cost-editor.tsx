'use client'
import {useState} from 'react'
import {buildDirectCostEvent,type DirectCostInput} from './direct-cost-event.mjs'
import type {ProjectionEvent} from './projection-ledger.mjs'
const labels:Record<string,string>={direct_logistics_cost:'Flete, descarga y logística directa',other_direct_cost:'Otro costo directo',inventory_loss_cost:'Pérdida de inventario confirmada como hipótesis',cash:'Efectivo',trade_payables:'Proveedores comerciales',transport_payables:'Transportadores',other_current_liabilities:'Otras obligaciones',inventory:'Inventario'}
export function DirectCostEditor({opening,end,currency,events,onAdd}:{opening:string;end:string;currency:string;events:ProjectionEvent[];onAdd:(event:ProjectionEvent)=>void}){
 const [input,setInput]=useState<DirectCostInput>({label:'',date:opening,bucket:'direct_logistics_cost',counterpart:'transport_payables',net:'',tax:'0'})
 const [confirmed,setConfirmed]=useState(false),[message,setMessage]=useState('')
 const loss=input.bucket==='inventory_loss_cost',lastDate=new Date(Date.parse(end+'T00:00:00Z')-86400000).toISOString().slice(0,10)
 const change=(patch:Partial<DirectCostInput>)=>{setInput(x=>({...x,...patch}));setConfirmed(false);setMessage('')}
 const choices:DirectCostInput['counterpart'][]=loss?['inventory']:['cash','trade_payables','transport_payables','other_current_liabilities']
 function add(){
  if(!confirmed)return
  try{const e=buildDirectCostEvent(input,opening,end,events,crypto.randomUUID());onAdd(e);setConfirmed(false);setMessage('Comprobante prospectivo incorporado. Revisa su fecha y secuencia antes de guardar.');setInput(x=>({...x,label:'',net:'',tax:'0'}))}
  catch{setMessage('Revisa el concepto, importe positivo, fecha, impuesto y contrapartida. No se incorporó el movimiento.')}
 }
 return <details className="panel"><summary>Incorporar flete, descarga, otros costos directos o pérdidas</summary><p>Utiliza esta herramienta después de incorporar la compra y venta al escenario. Genera un ajuste manual de partida doble. Si queda una obligación por pagar, agrega su pago previsto por separado; estos movimientos manuales no forman parte del calendario verificado de la fuente operativa.</p>
 <div className="op-grid"><label>Concepto<input maxLength={120} value={input.label} onChange={e=>change({label:e.target.value})}/></label><label>Fecha prevista<input type="date" min={opening} max={lastDate} value={input.date} onChange={e=>change({date:e.target.value})}/></label><label>Categoría<select value={input.bucket} onChange={e=>{const bucket=e.target.value as DirectCostInput['bucket'];change({bucket,counterpart:bucket==='inventory_loss_cost'?'inventory':'transport_payables',tax:'0'})}}>{['direct_logistics_cost','other_direct_cost','inventory_loss_cost'].map(k=><option key={k} value={k}>{labels[k]}</option>)}</select></label><label>Contrapartida<select value={input.counterpart} onChange={e=>change({counterpart:e.target.value as DirectCostInput['counterpart']})}>{choices.map(k=><option key={k} value={k}>{labels[k]}</option>)}</select></label><label>Importe neto ({currency})<input inputMode="decimal" maxLength={25} value={input.net} onChange={e=>change({net:e.target.value})}/></label>{!loss&&<label>Impuesto recuperable declarado ({currency})<input inputMode="decimal" maxLength={25} value={input.tax} onChange={e=>change({tax:e.target.value})}/></label>}</div>
 {loss&&<p>La pérdida disminuye el valor de inventario prospectivo. No es una salida física de mercancía ni se infiere de la cantidad sin vender. El saldo se verifica al ejecutar el escenario.</p>}
 <p>Se agrega después de los movimientos generados y manuales existentes para esa fecha. Verifica el orden de los flujos del día; un pago manual posterior a los recaudos no representa el supuesto conservador de pagar antes de cobrar.</p>
 <label className="confirm"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>Confirmo que el costo o pérdida es una hipótesis explícita y no está ya registrado en otro movimiento.</label><button type="button" disabled={!confirmed||events.length>=2000} onClick={add}>Incorporar comprobante de costo directo</button>{message&&<p role="status">{message}</p>}
 </details>
}
