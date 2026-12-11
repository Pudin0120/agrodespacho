'use client'
import {useState} from 'react'
import {MutationForm} from '../../lib/mutation-form'
import {openingOperation} from './opening-actions'
import {parseCSV,normalizeHeader,MAX_FILE_BYTES,decimalTotal} from './catalog-import'
type Kind='cash'|'inventory'|'receivable'|'payable'
export type Choice={id:string;label:string}
type Options={accounts:Choice[];parties:Choice[];branches:Choice[];presentations:Choice[]}
const fields:Record<Kind,string[]>={cash:['reference','account_id','amount','note'],inventory:['reference','branch_id','presentation_id','quantity','weight_kg','amount','note'],receivable:['reference','party_id','original_date','due_date','amount','note'],payable:['reference','party_id','original_date','due_date','amount','note']}
const names:Record<Kind,string>={cash:'Caja y bancos',inventory:'Inventario inicial',receivable:'Cartera heredada',payable:'Obligaciones heredadas'}
const captions:Record<string,string>={reference:'Referencia externa',account_id:'Cuenta de tesorería',branch_id:'Sucursal',presentation_id:'Presentación',party_id:'Tercero',quantity:'Cantidad',weight_kg:'Peso (kg)',amount:'Saldo o valor total',original_date:'Fecha original',due_date:'Vencimiento',note:'Observación'}
const blank=(k:Kind)=>Object.fromEntries(fields[k].map(f=>[f,'']))
const value=(f:FormData,k:string)=>String(f.get(k)??'').trim()
export function OpeningStage({org,cutoff,options}:{org:string;cutoff:string;options:Options}){
 const [kind,setKind]=useState<Kind>('cash'),[rows,setRows]=useState<Record<string,string>[]>([blank('cash')]),[filename,setFilename]=useState(''),[error,setError]=useState(''),[delimiter,setDelimiter]=useState<';'|','| '\t'>(';'),[loading,setLoading]=useState(false)
 const choices:Record<string,Choice[]>={account_id:options.accounts,party_id:options.parties,branch_id:options.branches,presentation_id:options.presentations}
 function change(i:number,key:string,v:string){setRows(old=>old.map((r,j)=>i===j?{...r,[key]:v}:r))}
 async function load(file:File|null){if(!file)return;if(rows.some(r=>Object.values(r).some(v=>v.trim()))&&!window.confirm('¿Reemplazar los registros actuales con el archivo seleccionado?'))return;setError('');setLoading(true)
  try{if(file.size>MAX_FILE_BYTES||! /\.(csv|tsv)$/i.test(file.name))throw Error('Selecciona CSV o TSV de máximo 500 KB.')
   const data=parseCSV(new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer()),delimiter)
   if(data.length>101)throw Error('Máximo 100 registros por categoría de apertura.')
   const header=data[0].map(normalizeHeader),required=fields[kind].filter(f=>f!=='note')
   if(required.some(f=>!header.includes(f)))throw Error('Faltan columnas obligatorias: '+required.filter(f=>!header.includes(f)).join(', '))
   setRows(data.slice(1).map(r=>Object.fromEntries(fields[kind].map(f=>[f,r[header.indexOf(f)]?.trim()??'']))));setFilename(file.name.slice(0,180));setDeclared('');setDeclaredKg('')
  }catch(e){setError(e instanceof Error?e.message:'No se pudo leer el archivo.')}finally{setLoading(false)}
 }
 const rowValid=(r:Record<string,string>)=>fields[kind].filter(f=>f!=='note').every(f=>!!r[f]?.trim()&&(!choices[f]||choices[f].some(c=>c.id===r[f])))
 const invalidRows=rows.filter(r=>!rowValid(r)).length,valid=rows.length>0&&invalidRows===0
 const [declared,setDeclared]=useState(''),[declaredKg,setDeclaredKg]=useState('')
 const moneyTotal=decimalTotal(rows.map(r=>r.amount),2,12),kgTotal=kind==='inventory'?decimalTotal(rows.map(r=>r.weight_kg),3,9):null
 const diff=(total:number|null,declared:string,precision:number,digits:number)=>{const parsed=decimalTotal([declared],precision,digits);return total===null||parsed===null||!Number.isSafeInteger(total-parsed)?null:(total-parsed)/10**precision}
 const format=(n:number|null,precision=2)=>n===null?'Sin confirmar':new Intl.NumberFormat('es-CO',{maximumFractionDigits:precision,minimumFractionDigits:precision}).format(n)
 return <section className="panel"><h2>Preparar saldo de apertura</h2><p>Fecha de corte: {cutoff}. Registra únicamente saldos positivos pendientes a esa fecha. No importes operaciones nuevas ni incluyas importes que ya existan en AgroDespacho.</p>
 <MutationForm org={org} action="opening.stage" execute={openingOperation} label="Registrar y conciliar corte" submitDisabled={loading||!valid} build={f=>({kind,cutoff_date:cutoff,source_name:value(f,'source'),declared_amount:value(f,'total'),...(kind==='inventory'?{declared_kg:value(f,'kg')} : {}),rows:rows.map(r=>Object.fromEntries(Object.entries(r).map(([k,v])=>[k,v.trim()])))})}>
 <label>Categoría<select disabled={loading} value={kind} onChange={e=>{const k=e.target.value as Kind;if(k===kind)return;if(rows.some(r=>Object.values(r).some(v=>v.trim()))&&!window.confirm('¿Cambiar categoría y descartar los registros de este borrador?'))return;setKind(k);setRows([blank(k)]);setFilename('');setDeclared('');setDeclaredKg('');setError('')}}>{Object.entries(names).map(([k,n])=><option value={k} key={k}>{n}</option>)}</select></label>
 <p>Columnas CSV: <code>{fields[kind].join(';')}</code>. Los campos con terminación _id deben contener el identificador del catálogo existente. Las fechas deben estar en AAAA-MM-DD y los decimales utilizar punto.</p>
 <label>Separador<select value={delimiter} disabled={loading} onChange={e=>setDelimiter(e.target.value as typeof delimiter)}><option value=";">Punto y coma</option><option value=",">Coma</option><option value={'\t'}>Tabulación</option></select></label><label>Importar registros CSV<input type="file" key={kind} disabled={loading} accept=".csv,.tsv" onChange={e=>void load(e.target.files?.[0]??null)}/></label>{error&&<p role="alert">{error}</p>}

 <label>Documento o archivo de origen<input name="source" required minLength={3} maxLength={180} value={filename} onChange={e=>setFilename(e.target.value)}/></label>
 <label>Total monetario según el informe original<input name="total" required value={declared} onChange={e=>setDeclared(e.target.value)} inputMode="decimal" pattern="[0-9]{1,12}(\\.[0-9]{1,2})?"/></label>
 {kind==='inventory'&&<label>Peso total de control (kg)<input name="kg" required value={declaredKg} onChange={e=>setDeclaredKg(e.target.value)} inputMode="decimal" pattern="[0-9]{1,9}(\\.[0-9]{1,3})?"/></label>}
 {rows.map((r,i)=><details className="op-record" key={i} open={rows.length<=3}><summary>Registro {i+1} · {r.reference||'Sin referencia'} · {rowValid(r)?'Campos requeridos completos':'Por completar'}</summary>{fields[kind].map(f=><label key={f}>{captions[f]}{choices[f]?<select value={r[f]} required onChange={e=>change(i,f,e.target.value)}><option value="">Seleccionar</option>{r[f]&&!choices[f].some(c=>c.id===r[f])&&<option value={r[f]}>Referencia no disponible: {r[f]}</option>}{choices[f].map(c=><option key={c.id} value={c.id}>{c.label}</option>)}</select>:<input value={r[f]} required={f!=='note'} type={f.endsWith('_date')?'date':'text'} inputMode={['amount','quantity','weight_kg'].includes(f)?'decimal':undefined} maxLength={f==='note'?500:150} onChange={e=>change(i,f,e.target.value)}/>}</label>)}{rows.length>1&&<button type="button" onClick={()=>{if(Object.values(r).some(v=>v.trim())&&!window.confirm('¿Quitar este registro del borrador?'))return;setRows(old=>old.filter((_,j)=>j!==i))}}>Quitar</button>}</details>)}
 <button type="button" disabled={rows.length>=100} onClick={()=>setRows(old=>[...old,blank(kind)])}>Añadir registro</button><div className="nx-trip-facts" role="status"><div><small>Total calculado local</small><strong>{format(moneyTotal===null?null:moneyTotal/100)}</strong></div><div><small>Diferencia calculado − declarado</small><strong>{format(diff(moneyTotal,declared,2,12))}</strong></div><div><small>Registros incompletos</small><strong>{invalidRows} / {rows.length}</strong></div>{kind==='inventory'&&<><div><small>Peso calculado</small><strong>{format(kgTotal===null?null:kgTotal/1000,3)} kg</strong></div><div><small>Diferencia de peso</small><strong>{format(diff(kgTotal,declaredKg,3,9),3)} kg</strong></div></>}</div><p>El balance local es orientativo; permite preparar diferencias para conciliación. El servidor valida importes, cantidades y referencias. No se generan movimientos en esta etapa.</p><label className="confirm"><input type="checkbox" required/>Confirmo que los datos corresponden a la fecha de corte indicada.</label></MutationForm>
 </section>
}
export function OpeningDecision({org,id,revision,action}:{org:string;id:string;revision:number;action:'opening.review'|'opening.cancel'|'opening.apply_cash'|'opening.inventory'}){
 return <MutationForm org={org} action={action} execute={openingOperation} label={action==='opening.review'?'Registrar revisión independiente':action==='opening.cancel'?'Cancelar corte':action==='opening.inventory'?'Incorporar inventario inicial':'Aplicar caja y preparar comprobantes'} build={f=>({id,revision,note:value(f,'note'),...(action==='opening.review'?{decision:value(f,'decision')}:{})})}>
 {action==='opening.review'&&<label>Decisión<select name="decision"><option value="approve">Aprobar conciliación</option><option value="reject">Rechazar</option></select></label>}<label>Justificación<textarea name="note" required minLength={10} maxLength={500}/></label><label className="confirm"><input type="checkbox" required/>{action==='opening.apply_cash'?'Crear los saldos de caja y comprobantes contables en borrador de forma atómica. No contabilizarlos automáticamente.':action==='opening.inventory'?'Crear lotes de apertura y comprobantes en borrador. No se podrán mover hasta contabilizar su apertura.':'Confirmo la decisión sobre este corte.'}</label></MutationForm>
}
