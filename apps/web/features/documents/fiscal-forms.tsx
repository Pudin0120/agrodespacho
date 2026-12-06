'use client'
import {useState} from 'react'
import {FinanceForm} from '../finance/forms'
const field=(f:FormData,k:string)=>String(f.get(k)??'').trim()
export function ProductTaxRule({org,products,today}:{org:string;products:{id:string;name:string;sku:string}[];today:string}){
 const [treatment,setTreatment]=useState('')
 return <FinanceForm org={org} action="product_tax.create" label="Proponer regla fiscal de producto" disabled={!products.length||!treatment} build={f=>({product_id:field(f,'product'),valid_from:field(f,'from'),valid_to:field(f,'to'),treatment,vat_rate:treatment==='taxed'?field(f,'rate'):'0',legal_reference:field(f,'reference')})}>
 <div className="op-grid"><label>Producto<select required name="product" defaultValue=""><option value="">Seleccionar</option>{products.map(p=><option value={p.id} key={p.id}>{p.sku} · {p.name}</option>)}</select></label><label>Tratamiento de IVA<select required value={treatment} onChange={e=>setTreatment(e.target.value)}><option value="">Seleccionar sin asumir tarifa</option><option value="taxed">Gravado</option><option value="exempt">Exento</option><option value="excluded">Excluido</option></select></label>{treatment==='taxed'&&<label>Tarifa revisada (%)<input name="rate" type="number" required min="0.01" max="100" step="0.01"/></label>}<label>Desde<input name="from" type="date" required defaultValue={today}/></label><label>Hasta<input name="to" type="date" required/></label><label>Fundamento normativo o soporte<textarea name="reference" required minLength={5} maxLength={300}/></label></div>
 <p>No se infiere el tratamiento por nombre del producto. La tarifa y su vigencia deben ser verificadas por el responsable fiscal.</p><label className="confirm"><input type="checkbox" required/>Confirmo el fundamento y tratamiento propuestos.</label></FinanceForm>
}
export function FiscalReview({org,id,kind,decision}:{org:string;id:string;kind:'product_tax'|'fiscal_calc';decision:'approved'|'rejected'|'cancelled'}){
 return <FinanceForm org={org} action={kind+(decision==='cancelled'?'.cancel':'.review')} label={decision==='approved'?'Aprobar revisión independiente':decision==='rejected'?'Rechazar propuesta':'Cancelar borrador'} build={f=>({id,...(decision==='cancelled'?{}:{decision}),note:field(f,'note')})}><label>Justificación<textarea name="note" required minLength={5} maxLength={500}/></label><label className="confirm"><input type="checkbox" required/>Revisé la información y su fundamento.</label></FinanceForm>
}
export function FiscalCalculate({org,id}:{org:string;id:string}){
 return <FinanceForm org={org} action="fiscal_calc.create" label="Calcular desglose fiscal interno" build={()=>({document_id:id,tax_included:true})}><p>La operación conserva el valor comercial total. Cuando existe IVA, lo separa del precio pactado; no añade un cobro nuevo ni modifica cartera o contabilidad.</p><label className="confirm"><input type="checkbox" required/>Confirmo que el precio comercial registrado incluye el IVA aplicable y que este desglose debe revisarse.</label></FinanceForm>
}
