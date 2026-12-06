'use client'
import {useRef,useState} from 'react'
import {CommandForm} from '../operations/forms'
import {parseSipsaCsv,type SipsaRow} from './csv.mjs'
const val=(f:FormData,k:string)=>String(f.get(k)??'').trim()
export function ImportForm({org}:{org:string}){
 const [rows,setRows]=useState<SipsaRow[]>([]),[hash,setHash]=useState(''),[notice,setNotice]=useState(''),revision=useRef(0)
 async function load(file:File|undefined){
  const version=++revision.current;setRows([]);setHash('');setNotice('')
  if(!file)return
  try{if(file.size>262144)throw Error('Máximo 256 KiB por archivo.')
   const bytes=await file.arrayBuffer(),parsed=parseSipsaCsv(new TextDecoder('utf-8',{fatal:true}).decode(bytes))
   const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('')
   if(version===revision.current){setRows(parsed);setHash(digest)}
  }catch(e){if(version===revision.current)setNotice(e instanceof Error?e.message:'No se pudo leer el archivo.')}
 }
 return <CommandForm org={org} action="sipsa.import" label="Registrar lote para revisión" build={f=>({source_url:val(f,'url'),source_scope:val(f,'scope'),source_note:val(f,'note'),unit_confirmed:f.get('confirmed')==='yes',declared_sha256:hash,rows})}>
 <p>Descarga el <a href="/sipsa-template.csv" download>encabezado de la plantilla normalizada</a>. Transcribe las observaciones del boletín o archivo original a CSV UTF-8 separado por punto y coma. Los decimales usan punto, no separador de miles. No mezcles ciudades y mercados.</p>
 <div className="op-grid"><label>Archivo CSV<input type="file" accept=".csv,text/csv" required onChange={e=>void load(e.target.files?.[0])}/></label><label>Fuente DANE (URL HTTPS)<input name="url" type="url" required maxLength={500}/></label><label>Ámbito<select name="scope"><option value="market">Mercado / central mayorista</option><option value="city">Ciudad (promedio agregado)</option></select></label><label>Boletín, fecha y método de normalización<textarea name="note" minLength={5} maxLength={500} required/></label></div>
 {notice&&<p role="alert">{notice}</p>}{hash&&<><p>{rows.length} observaciones interpretadas. Huella local: <code>{hash}</code></p><div className="table-wrap"><table><thead><tr>{['Producto','Mercado','Fecha','Promedio COP/kg'].map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{rows.slice(0,10).map((r,i)=><tr key={i}><td>{r.product_name} ({r.product_code})</td><td>{r.market_name} ({r.market_code})</td><td>{r.price_date}</td><td>{r.avg_cop_kg}</td></tr>)}</tbody></table></div><p>Vista previa de las primeras diez filas; revisión completa después de registrar.</p></>}
 <label className="confirm"><input name="confirmed" type="checkbox" value="yes" required/>Confirmo que todos los valores representan precios COP por kg y que los códigos, fechas y mercados se verificaron contra la fuente declarada.</label><p className="muted">La huella identifica el archivo normalizado; no acredita la autenticidad del DANE. El archivo original debe conservarse fuera del ERP.</p>
 </CommandForm>
}
export function ReviewForm({org,id,approve}:{org:string;id:string;approve:boolean}){return <CommandForm org={org} action={approve?'sipsa.approve':'sipsa.reject'} label={approve?'Aprobar lote':'Rechazar lote'} build={f=>({id,reason:val(f,'reason')})}><label>Motivo de revisión<textarea name="reason" required minLength={5} maxLength={500}/></label><label className="confirm"><input type="checkbox" required/>Confirmo {approve?'la revisión de procedencia, unidad y contenido completo':'el rechazo del lote'}.</label></CommandForm>}
export function MappingForm({org,row,products}:{org:string;row:{source_scope:string;product_code:string;market_code:string};products:{id:string;name:string;sku:string}[]}){return <CommandForm org={org} action="sipsa.map" label="Asociar referencia al catálogo" build={f=>({source_scope:row.source_scope,product_code:row.product_code,market_code:row.market_code,product_id:val(f,'product'),local_market:val(f,'market'),reason:val(f,'reason')})}><div className="op-grid"><label>Producto local<select name="product" required defaultValue=""><option value="">Seleccionar</option>{products.map(p=><option key={p.id} value={p.id}>{p.sku} · {p.name}</option>)}</select></label><label>Mercado interno exacto<input name="market" required maxLength={120} minLength={2}/></label><label>Justificación de equivalencia<textarea name="reason" required minLength={5} maxLength={500}/></label></div><p className="muted">No se infieren equivalencias por nombres ni se sustituyen variedades. La asociación inicial no admite modificación desde esta pantalla.</p></CommandForm>}
