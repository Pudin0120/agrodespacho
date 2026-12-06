'use client'
import {useRef,useState} from 'react'
import {runFactusInvoice} from './factus-actions'
const labels:Record<string,string>={not_sent:'No se envió la factura',uncertain:'Resultado incierto: consultar referencia',pending:'Pendiente de validación en pruebas',validated:'Validación reportada por el proveedor en pruebas',not_found:'Referencia no encontrada; no repetir envío',contract_mismatch:'Respuesta incompatible',authentication_failed:'Autenticación rechazada',rate_limited:'Límite de solicitudes',remote_unavailable:'Servicio remoto no disponible',sending:'En ejecución o respuesta pendiente'}
export function FactusInvoiceControl({org,id,revision,invoiceId}:{org:string;id:string;revision:number;invoiceId?:string}){
 const lock=useRef(false),request=useRef<string|null>(null),[busy,setBusy]=useState(false),[attempted,setAttempted]=useState(false),[range,setRange]=useState(''),[confirmed,setConfirmed]=useState(false),[message,setMessage]=useState('')
 const lookup=!!invoiceId
 async function run(){
  if(lock.current||(!lookup&&(!confirmed||attempted||!/^\d{1,16}$/.test(range)||!Number.isSafeInteger(Number(range))||Number(range)<1)))return
  lock.current=true;setBusy(true);setMessage('')
  if(!lookup){request.current=crypto.randomUUID();setAttempted(true)}
  try{const r=await runFactusInvoice(org,id,revision,lookup?null:request.current,lookup?null:Number(range),invoiceId??null);if(r.ok)setMessage((labels[r.result.state]??r.result.state)+' · '+r.reference+(r.result.number?' · '+r.result.number:''));else setMessage(r.message)}catch{setMessage('Resultado no confirmado. Consulta el historial; no repitas el envío.')}finally{setBusy(false);lock.current=false}
 }
 return <div className="operation-form">{lookup?<><p>Consulta de solo lectura mediante la referencia existente. No envía ni elimina documentos.</p><button type="button" disabled={busy} onClick={()=>void run()}>{busy?'Consultando…':'Consultar estado en Factus'}</button></>:<><p>Factura sintética de prueba: base COP 10.000, IVA ficticio COP 1.900, total COP 11.900. Consumidor final genérico; sin envío de correo, sin vínculo con ventas reales. Requiere una consulta reciente de rangos.</p><label>ID del rango sandbox<input inputMode="numeric" value={range} maxLength={16} disabled={busy||attempted} onChange={e=>setRange(e.target.value)}/></label><label className="confirm"><input type="checkbox" checked={confirmed} disabled={busy||attempted} onChange={e=>setConfirmed(e.target.checked)}/>Autorizo una única transmisión de este documento ficticio exclusivamente al sandbox.</label><button type="button" disabled={busy||attempted||!confirmed||!range} onClick={()=>void run()}>{busy?'Enviando prueba…':attempted?'Consultar historial antes de continuar':'Enviar factura sintética al sandbox'}</button></>}{message&&<p role="status">{message}</p>}</div>
}
