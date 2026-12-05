'use client'
import {FinanceForm} from '../finance/forms'
export const fields=[['document_number','Número de documento'],['document_date','Fecha del documento'],['plate','Placa'],['quantity','Cantidad'],['weight_kg','Peso (kg)'],['unit_price','Precio unitario'],['total_amount','Importe total'],['destination','Destino'],['reference','Referencia']] as const
export type Proposals=Record<string,{value:string;confidence?:number|null;source:string}>
export function ReviewExtraction({org,id,proposals,disabled}:{org:string;id:string;proposals:Proposals;disabled:boolean}){
 return <FinanceForm org={org} action="ocr.review" label="Guardar revisión aprobada" disabled={disabled} build={f=>({id,decision:'approved',corrected_fields:Object.fromEntries(fields.map(([k])=>[k,String(f.get(k)??'').trim()]).filter(([,v])=>v)),reason:String(f.get('reason')??'').trim()})}>
 <p className="muted">Compara cada dato con el archivo original. Vacía los campos que no puedas confirmar; no es obligatorio aceptar las propuestas.</p><div className="op-grid">{fields.map(([k,label])=><label key={k}>{label}<input name={k} defaultValue={proposals[k]?.value??''} maxLength={160} type={k==='document_date'?'date':'text'} pattern={['quantity','weight_kg','unit_price','total_amount'].includes(k)?'[0-9]{1,12}(\\.[0-9]{1,3})?':undefined}/>{proposals[k]&&<small>Lectura {proposals[k].confidence??'—'}% · {proposals[k].source}</small>}</label>)}</div><label>Motivo y comprobaciones<input name="reason" required minLength={3} maxLength={500}/></label><label className="confirm"><input type="checkbox" required/>Revisé manualmente el archivo y los datos seleccionados. La aprobación no modifica operaciones, saldos ni documentos originales.</label></FinanceForm>
}
export function RejectExtraction({org,id,disabled}:{org:string;id:string;disabled:boolean}){
 return <FinanceForm org={org} action="ocr.review" label="Rechazar extracción" disabled={disabled} build={f=>({id,decision:'rejected',corrected_fields:{},reason:String(f.get('reason')??'').trim()})}><label>Motivo del rechazo<input name="reason" required minLength={3} maxLength={500}/></label></FinanceForm>
}
export function EnqueueExtraction({org,id}:{org:string;id:string}){
 return <FinanceForm org={org} action="ocr.enqueue" label="Solicitar extracción local" build={()=>({evidence_id:id})}><label className="confirm"><input type="checkbox" required/>Confirmo que es necesario extraer los datos de este archivo y que el procesamiento en el equipo autorizado está permitido.</label></FinanceForm>
}
