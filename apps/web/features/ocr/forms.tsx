'use client'
import {useState} from 'react'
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
 const [values,setValues]=useState<Record<string,string>>(()=>Object.fromEntries(applicable.map(([k])=>[k,proposals[k]?.value??''])))
 const count=applicable.filter(([k])=>values[k]?.trim()).length
 const parse=(s:string|undefined)=>{if(!s||!/^\d{1,12}(\.\d{1,3})?$/.test(s))return null;const [a,b='']=s.split('.');return Number(a)*1000+Number(b.padEnd(3,'0'))}
 const gross=parse(values.gross_kg),tare=parse(values.tare_kg),net=parse(values.net_kg),balance=gross!==null&&tare!==null&&net!==null?gross>=tare&&gross-tare===net:null
 const invalid=applicable.some(([k])=>numericFields.has(k)&&values[k]?.trim()&&parse(values[k])===null)
 return <FinanceForm org={org} action="ocr.review" label="Guardar revisión aprobada" disabled={disabled} submitDisabled={invalid||balance===false} build={f=>({id,decision:'approved',corrected_fields:Object.fromEntries(applicable.map(([k])=>[k,String(f.get(k)??'').trim()]).filter(([,v])=>v)),reason:String(f.get('reason')??'').trim()})}>
 <p className="muted">Compara cada dato con el archivo original. En comprobantes de báscula, bruto menos tara debe coincidir con el neto cuando se confirman los tres valores. Vacía los campos que no puedas confirmar; no es obligatorio aceptar las propuestas.</p><div className="op-buttons"><button type="button" className="secondary" onClick={()=>{if(window.confirm('¿Vaciar todos los datos de la revisión actual?'))setValues(Object.fromEntries(applicable.map(([k])=>[k,''])))}}>Vaciar campos no confirmados</button></div><p role="status">{count} de {applicable.length} campos con datos para revisar. {balance===false?'Los tres pesos no concilian. Corrige o retira el dato no confirmado.':balance===true?'Bruto menos tara coincide con neto.':''}</p><div className="op-grid">{applicable.map(([k,label])=><label key={k}>{label}<input name={k} value={values[k]??''} onChange={e=>setValues(old=>({...old,[k]:e.target.value}))} maxLength={160} type={k==='document_date'?'date':'text'} pattern={numericFields.has(k)?'[0-9]{1,12}(\\.[0-9]{1,3})?':undefined}/>{proposals[k]&&<small>Propuesta: {proposals[k].value} · Confianza {proposals[k].confidence??'—'}% · {proposals[k].source}</small>}</label>)}</div><label>Motivo y comprobaciones<input name="reason" required minLength={3} maxLength={500}/></label><label className="confirm"><input type="checkbox" required/>Revisé manualmente el archivo y los datos seleccionados. La aprobación no modifica operaciones, saldos ni documentos originales.</label></FinanceForm>
}
export function RejectExtraction({org,id,disabled}:{org:string;id:string;disabled:boolean}){
 return <FinanceForm org={org} action="ocr.review" label="Rechazar extracción" disabled={disabled} build={f=>({id,decision:'rejected',corrected_fields:{},reason:String(f.get('reason')??'').trim()})}><label>Motivo del rechazo<input name="reason" required minLength={3} maxLength={500}/></label></FinanceForm>
}
export function EnqueueExtraction({org,id}:{org:string;id:string}){
 return <FinanceForm org={org} action="ocr.enqueue" label="Solicitar extracción local" build={()=>({evidence_id:id})}><label className="confirm"><input type="checkbox" required/>Confirmo que es necesario extraer los datos de este archivo y que el procesamiento en el equipo autorizado está permitido.</label></FinanceForm>
}

export function EnqueueBatch({org,files}:{org:string;files:{id:string;original_name:string;category:string}[]}){
 const [ids,setIds]=useState<string[]>([]),[query,setQuery]=useState('')
 const selected=ids.filter(id=>files.some(f=>f.id===id)),normalize=(v:string)=>v.normalize('NFD').replace(/\p{Diacritic}/gu,'').toLocaleLowerCase('es-CO')
 const matches=files.filter(f=>selected.includes(f.id)||normalize(f.original_name+' '+f.category).includes(normalize(query.trim())))
 return <FinanceForm org={org} action="ocr.enqueue_batch" label="Solicitar OCR de archivos seleccionados" disabled={!files.length} submitDisabled={selected.length<1||selected.length>25} build={()=>({evidence_ids:selected})}>
 <p>Selecciona hasta 25 archivos aprobados. La solicitud es atómica: si uno ya está en cola o no está autorizado, no se agregará ninguno.</p>
 <label>Buscar archivo<input type="search" value={query} onChange={e=>setQuery(e.target.value)} maxLength={120}/></label><div className="op-buttons"><button type="button" className="secondary" disabled={!selected.length} onClick={()=>setIds([])}>Limpiar selección</button><button type="button" className="secondary" disabled={selected.length>=25||!matches.some(f=>!selected.includes(f.id))} onClick={()=>setIds([...new Set([...selected,...matches.map(f=>f.id)])].slice(0,25))}>Seleccionar hasta el límite</button></div><p role="status">{selected.length} de 25 seleccionados · {matches.length} archivos visibles.</p>{matches.map(f=><label className="confirm" key={f.id}><input type="checkbox" checked={selected.includes(f.id)} disabled={!selected.includes(f.id)&&selected.length>=25} onChange={e=>setIds(old=>e.target.checked?[...old,f.id]:old.filter(id=>id!==f.id))}/>{f.original_name} · {f.category}</label>)}
 <label className="confirm"><input type="checkbox" required/>Confirmo que los archivos seleccionados requieren extracción local autorizada.</label></FinanceForm>
}
export function RecoverQueue({org}:{org:string}){
 return <FinanceForm org={org} action="ocr.recover" label="Recuperar trabajos con sesión vencida" build={()=>({})}><p>Los intentos agotados se marcan como fallidos; los restantes vuelven a la cola. No se interrumpen trabajos con un permiso vigente.</p><label className="confirm"><input type="checkbox" required/>Confirmo la recuperación de trabajos vencidos.</label></FinanceForm>
}
