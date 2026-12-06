'use client'
import {useState} from 'react'
import {FinanceForm} from '../finance/forms'
type Row={external_id:string;business_date:string;signed_amount:string;description:string}
const header=['external_id','business_date','signed_amount','description']
function parseCSV(raw:string):Row[]{
 if(new TextEncoder().encode(raw).length>55000)throw Error('El archivo supera 55 KB.')
 const data=raw.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n'),records:string[][]=[]
 let cells:string[]=[],value='',quoted=false,closed=false
 function endCell(){cells.push(value.trim());value='';closed=false}
 function endRow(){endCell();if(cells.some(x=>x!==''))records.push(cells);cells=[];if(records.length>101)throw Error('Se admiten hasta 100 movimientos.')}
 for(let i=0;i<data.length;i++){
  const ch=data[i]
  if(quoted){if(ch==='"'){if(data[i+1]==='"'){value+='"';i++}else{quoted=false;closed=true}}else{if(ch==='\n')throw Error('No se admiten descripciones multilínea.');value+=ch}continue}
  if(ch===';'){endCell();continue}
  if(ch==='\n'){endRow();continue}
  if(closed){if(ch===' '||ch==='\t')continue;throw Error('Comillas inválidas.')}
  if(ch==='"'){if(value.trim())throw Error('Comillas inválidas.');value='';quoted=true;continue}
  value+=ch
 }
 if(quoted)throw Error('Campo entre comillas sin cerrar.')
 if(value||cells.length||closed)endRow()
 if(records.length<2||records[0].length!==4||records[0].some((x,i)=>x!==header[i]))throw Error('Encabezados inválidos. Utiliza la estructura indicada.')
 const refs=new Set<string>()
 return records.slice(1).map((r,i)=>{
  const [external_id,business_date,signed_amount,description]=r
  if(r.length!==4||!external_id||external_id.length>150||!description||description.length>500||/[\x00-\x1f\x7f]/.test(external_id+description)||!/^\d{4}-\d{2}-\d{2}$/.test(business_date)||!Number.isFinite(Date.parse(business_date+'T00:00:00Z'))||new Date(business_date+'T00:00:00Z').toISOString().slice(0,10)!==business_date||business_date<'1900-01-01'||!/^-?\d{1,12}(\.\d{1,2})?$/.test(signed_amount)||Number(signed_amount)===0)throw Error('Línea '+(i+2)+': revisa referencia, fecha, importe y descripción.')
  const ref=external_id.toUpperCase()
  if(refs.has(ref))throw Error('Línea '+(i+2)+': referencia repetida.')
  refs.add(ref);return {external_id:ref,business_date,signed_amount,description}
 })
}
function cents(value:string){const negative=value.startsWith('-'),[whole,decimal='']=value.replace(/^-/,'').split('.');return (negative?-1n:1n)*(BigInt(whole)*100n+BigInt(decimal.padEnd(2,'0')))}
function amount(value:bigint){const sign=value<0n?'-':'',n=(value<0n?-value:value).toString().padStart(3,'0');return sign+n.slice(0,-2)+'.'+n.slice(-2)}
export function BankImport({org,account}:{org:string;account:string}){
 const [rows,setRows]=useState<Row[]>([]),[label,setLabel]=useState(''),[error,setError]=useState(''),[fileKey,setFileKey]=useState(0)
 const incoming=rows.reduce((sum,r)=>sum+(cents(r.signed_amount)>0n?cents(r.signed_amount):0n),0n),outgoing=rows.reduce((sum,r)=>sum+(cents(r.signed_amount)<0n?-cents(r.signed_amount):0n),0n)
 return <FinanceForm org={org} action="bank.import" label="Importar extracto completo" disabled={!rows.length||!label||!!error} build={()=>({account_id:account,source_label:label,rows})} onConfirmed={()=>{setRows([]);setLabel('');setFileKey(k=>k+1)}}>
 <p>CSV UTF-8 separado por punto y coma; fechas AAAA-MM-DD y valores con punto decimal, sin separadores de miles. Los ingresos son positivos y los egresos negativos. Usa una referencia única por movimiento.</p><pre>external_id;business_date;signed_amount;description{'\n'}REF-001;2026-01-15;500000.00;Ingreso{'\n'}REF-002;2026-01-16;-150000.00;Egreso</pre>
 <label>Archivo CSV<input key={fileKey} type="file" accept=".csv,text/csv,text/plain" required onChange={async e=>{const file=e.target.files?.[0];setRows([]);setError('');setLabel('');if(!file)return;try{if(file.size>55000)throw Error('Archivo demasiado grande.');const raw=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer());const parsed=parseCSV(raw);setRows(parsed);setLabel(file.name.slice(0,180))}catch(e){setError(e instanceof Error?e.message:'No se pudo leer el extracto.')}}}/></label>
 {error&&<p role="alert">{error}</p>}
 {rows.length>0&&<><p>{rows.length} registros · Ingresos {amount(incoming)} · Egresos {amount(outgoing)} · Neto {amount(incoming-outgoing)}</p><div className="table-wrap"><table><thead><tr><th>Referencia</th><th>Fecha</th><th>Valor</th><th>Descripción</th></tr></thead><tbody>{rows.map(r=><tr key={r.external_id}><td>{r.external_id}</td><td>{r.business_date}</td><td>{r.signed_amount}</td><td>{r.description}</td></tr>)}</tbody></table></div></>}
 <p>No se crean pagos ni cobros. Si una línea no cumple las reglas o ya existe su referencia, se rechaza todo el archivo.</p><label className="confirm"><input type="checkbox" required/>Confirmo la cuenta, el archivo y los importes.</label>
 </FinanceForm>
}
