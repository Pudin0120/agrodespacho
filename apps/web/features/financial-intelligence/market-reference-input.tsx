'use client'
import {useState} from 'react'
import {NexusButton} from '../design/primitives'
import {deriveMarketPrice,marketReferenceDraft,type MarketReference} from './market-reference-plan.mjs'
import type {DriverDraft} from './operating-plan-editor.mjs'
export function MarketReferenceInput({reference,currency,opening,end,disabled,onAdd}:{reference:MarketReference;currency:string;opening:string;end:string;disabled:boolean;onAdd:(draft:DriverDraft)=>void}){
 const [kind,setKind]=useState<'sales'|'purchases'>('sales'),[date,setDate]=useState(opening>reference.price_date?opening:reference.price_date),[adjust,setAdjust]=useState('0'),[confirmed,setConfirmed]=useState(false),[error,setError]=useState('')
 let price:string|null=null
 try{if(/^-?\d{1,5}$/.test(adjust))price=deriveMarketPrice(reference,Number(adjust))}catch{}
 const available=currency==='COP'&&date>=opening&&date<end&&date>=reference.price_date&&price!==null
 function add(){
  if(!available||!confirmed||disabled)return
  try{
   const draft=marketReferenceDraft(reference,{kind,id:crypto.randomUUID(),planned_date:date,opening_month:opening,end_month_exclusive:end,adjustment_bps:Number(adjust),currency_code:currency})
   onAdd(draft);setConfirmed(false);setError('')
  }catch{setError('No se pudo preparar la hipótesis. Revisa fecha, moneda y ajuste de precio.')}
 }
 return <section className="panel"><h4>Referencia agrícola revisada · SIPSA</h4><p><strong>{reference.product_name} · {reference.market_name}</strong> · {reference.price_date} · {reference.avg_cop_kg} COP/kg. {reference.source_scope==='city'?'Agregado de ciudad.':'Mercado mayorista.'}</p>
 <p>Este precio es una observación histórica, no una cotización vigente ni un costo de inventario. Puedes usarlo como punto de partida de una hipótesis expresada exclusivamente en kilogramos. No se generan compras, ventas ni asientos reales.</p>
 {currency!=='COP'?<p role="status">Solo disponible para una base contable en COP. No se aplica conversión de moneda implícita.</p>:<>
 <div className="op-grid"><label>Tipo de hipótesis<select value={kind} onChange={e=>{setKind(e.target.value==='purchases'?'purchases':'sales');setConfirmed(false)}}><option value="sales">Precio de venta por kg</option><option value="purchases">Costo hipotético de compra por kg</option></select></label><label>Fecha prevista<input type="date" value={date} min={opening} max={new Date(Date.parse(end+'T00:00:00Z')-86400000).toISOString().slice(0,10)} onChange={e=>{setDate(e.target.value);setConfirmed(false)}}/></label><label>Ajuste explícito (pb)<input type="number" value={adjust} min={-9000} max={20000} step={1} onChange={e=>{setAdjust(e.target.value);setConfirmed(false)}}/></label></div>
 <p>Precio de hipótesis: <strong>{price??'—'} COP/kg</strong>. 100 pb equivalen al 1 %. El redondeo se realiza a centavos después de aplicar el ajuste. No incluye transporte, mermas, impuestos, calidad ni comisiones.</p>
 <label className="confirm"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>Confirmo que utilizaré kilogramos y que completaré cantidades, costo de venta cuando corresponda, impuestos y plazos por separado.</label><NexusButton type="button" variant="secondary" disabled={disabled||!available||!confirmed} onClick={add}>Agregar hipótesis desde referencia</NexusButton>
 {!available&&<p role="status">Selecciona una fecha dentro del horizonte, igual o posterior a la observación, y un ajuste válido.</p>}{error&&<p role="alert">{error}</p>}
 </>}
 <p>La etiqueta inicial conserva el identificador y fecha de observación y el ajuste. Es editable; la hipótesis guardada no certifica procedencia inmutable del dato externo.</p></section>
}
