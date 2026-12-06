'use client'
import {FinanceForm} from '../finance/forms'
export const fields=[['document_number','Número de documento'],['document_date','Fecha del documento'],['plate','Placa'],['quantity','Cantidad'],['weight_kg','Peso (kg)'],['unit_price','Precio unitario'],['total_amount','Importe total'],['destination','Destino'],['reference','Referencia']] as const
const weighingFields=[['gross_kg','Peso bruto (kg)'],['tare_kg','Tara (kg)'],['net_kg','Peso neto (kg)'],['scale_name','Identificación de báscula'],['ticket_reference','Comprobante de pesaje']] as const
const invoiceFields=[['subtotal_amount','Subtotal'],['tax_amount','Impuestos'],['discount_amount','Descuentos'],['freight_amount','Flete'],['unloading_amount','Descargue']] as const
const transportFields=[['transport_reference','Referencia de transporte'],['freight_amount','Flete'],['unloading_amount','Descargue']] as const
const numericFields=new Set(['quantity','weight_kg','unit_price','total_amount','gross_kg','tare_kg','net_kg','subtotal_amount','tax_amount','discount_amount','freight_amount','unloading_amount'])
function profile(category:string){
 return [...fields,...(['lot_receipt','dispatch_photo','delivery_proof','unloading_proof'].includes(category)?weighingFields:[]),...(category==='invoice_original'?invoiceFields:[]),...(['dispatch_photo','delivery_proof','unloading_proof'].includes(category)?transportFields:[])]
}
export type Proposals=Record<string,{value:string;confidence?:number|null;source:string}>
export function ReviewExtraction({org,id,proposals,disabled,category}:{org:string;id:string;proposals:Proposals;disabled:boolean;category:string}){
 const applicable=profile(category)
 return <FinanceForm org={org} action="ocr.review" label="Guardar revisión aprobada" disabled={disabled} build={f=>({id,decision:'approved',corrected_fields:Object.fromEntries(applicable.map(([k])=>[k,String(f.get(k)??'').trim()]).filter(([,v])=>v)),reason:String(f.get('reason')??'').trim()})}>
 <p className="muted">Compara cada dato con el archivo original. En comprobantes de báscula, bruto menos tara debe coincidir con el neto cuando se confirman los tres valores. Vacía los campos que no puedas confirmar; no es obligatorio aceptar las propuestas.</p><div className="op-grid">{applicable.map(([k,label])=><label key={k}>{label}<input name={k} defaultValue={proposals[k]?.value??''} maxLength={160} type={k==='document_date'?'date':'text'} pattern={numericFields.has(k)?'[0-9]{1,12}(\\.[0-9]{1,3})?':undefined}/>{proposals[k]&&<small>Lectura {proposals[k].confidence??'—'}% · {proposals[k].source}</small>}</label>)}</div><label>Motivo y comprobaciones<input name="reason" required minLength={3} maxLength={500}/></label><label className="confirm"><input type="checkbox" required/>Revisé manualmente el archivo y los datos seleccionados. La aprobación no modifica operaciones, saldos ni documentos originales.</label></FinanceForm>
}
export function RejectExtraction({org,id,disabled}:{org:string;id:string;disabled:boolean}){
 return <FinanceForm org={org} action="ocr.review" label="Rechazar extracción" disabled={disabled} build={f=>({id,decision:'rejected',corrected_fields:{},reason:String(f.get('reason')??'').trim()})}><label>Motivo del rechazo<input name="reason" required minLength={3} maxLength={500}/></label></FinanceForm>
}
export function EnqueueExtraction({org,id}:{org:string;id:string}){
 return <FinanceForm org={org} action="ocr.enqueue" label="Solicitar extracción local" build={()=>({evidence_id:id})}><label className="confirm"><input type="checkbox" required/>Confirmo que es necesario extraer los datos de este archivo y que el procesamiento en el equipo autorizado está permitido.</label></FinanceForm>
}

export function EnqueueBatch({org,files}:{org:string;files:{id:string;original_name:string;category:string}[]}){
 return <FinanceForm org={org} action="ocr.enqueue_batch" label="Solicitar OCR de archivos seleccionados" disabled={!files.length} build={f=>({evidence_ids:f.getAll('evidence').map(String)})}>
 <p>Selecciona hasta 25 archivos aprobados. La solicitud es atómica: si uno ya está en cola o no está autorizado, no se agregará ninguno.</p>
 {files.map(f=><label className="confirm" key={f.id}><input type="checkbox" name="evidence" value={f.id}/>{f.original_name} · {f.category}</label>)}
 <label className="confirm"><input type="checkbox" required/>Confirmo que los archivos seleccionados requieren extracción local autorizada.</label></FinanceForm>
}
export function RecoverQueue({org}:{org:string}){
 return <FinanceForm org={org} action="ocr.recover" label="Recuperar trabajos con sesión vencida" build={()=>({})}><p>Los intentos agotados se marcan como fallidos; los restantes vuelven a la cola. No se interrumpen trabajos con un permiso vigente.</p><label className="confirm"><input type="checkbox" required/>Confirmo la recuperación de trabajos vencidos.</label></FinanceForm>
}
