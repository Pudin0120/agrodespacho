'use client'
import {useRef,useState} from 'react'
import {MutationForm} from '../../lib/mutation-form'
import {importOperation} from './import-actions'
import {parseCSV,autoMap,mappedRows,catalogFields,MAX_FILE_BYTES,type CatalogKind} from './catalog-import'
const names:Record<CatalogKind,string>={products:'Productos',parties:'Terceros y conductores',vehicles:'Vehículos',presentations:'Presentaciones'}
type Delimiter=','|';'|'\t'
export function ImportStage({org}:{org:string}){
 const [kind,setKind]=useState<CatalogKind>('products'),[delimiter,setDelimiter]=useState<Delimiter>(';'),[encoding,setEncoding]=useState('utf-8')
 const [source,setSource]=useState(''),[rows,setRows]=useState<string[][]>([]),[mapping,setMapping]=useState<Record<string,number>>({}),[error,setError]=useState(''),[loading,setLoading]=useState(false)
 const sequence=useRef(0)
 async function load(file:File|null,d:Delimiter,e:string,k:CatalogKind){
  const request=++sequence.current;setRows([]);setMapping({});setSource('');setError('')
  if(!file){setLoading(false);return}
  setLoading(true)
  try{
   if(!/\.(csv|tsv|txt)$/i.test(file.name))throw Error('Selecciona un CSV o TSV. Para un libro Excel, exporta primero la hoja como CSV UTF-8.')
   if(file.size>MAX_FILE_BYTES||file.size===0)throw Error('El archivo debe tener contenido y pesar como máximo 500 KB.')
   const raw=new TextDecoder(e,{fatal:true}).decode(await file.arrayBuffer()),data=parseCSV(raw,d)
   if(request!==sequence.current)return
   setRows(data);setMapping(autoMap(k,data[0]));setSource(file.name.slice(0,180))
  }catch(err){if(request===sequence.current)setError(err instanceof Error?err.message:'No se pudo leer el archivo.')}
  finally{if(request===sequence.current)setLoading(false)}
 }
 const fileRef=useRef<HTMLInputElement>(null)
 let preview:Record<string,string>[]=[];let mappingError=''
 if(rows.length){try{preview=mappedRows(kind,rows,mapping);if(new TextEncoder().encode(JSON.stringify({kind,source_name:source,rows:preview})).length>190000)throw Error('El contenido normalizado es demasiado grande. Divide el archivo.')}catch(e){mappingError=e instanceof Error?e.message:'Revisa la correspondencia.'}}
 return <section className="panel"><h2>Preparar archivo</h2><p>Importación de altas nuevas, no modifica registros existentes. Máximo 200 registros por lote. Conserva números de documento y códigos como texto.</p>
 <label>Catálogo<select value={kind} onChange={e=>{const k=e.target.value as CatalogKind;setKind(k);if(rows.length)setMapping(autoMap(k,rows[0]));else if(loading)void load(fileRef.current?.files?.[0]??null,delimiter,encoding,k)}}>{Object.entries(names).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
 <label>Separador<select value={delimiter} onChange={e=>{const d=e.target.value as Delimiter;setDelimiter(d);void load(fileRef.current?.files?.[0]??null,d,encoding,kind)}}><option value=";">Punto y coma</option><option value=",">Coma</option><option value={'\t'}>Tabulación</option></select></label>
 <label>Codificación<select value={encoding} onChange={e=>{setEncoding(e.target.value);void load(fileRef.current?.files?.[0]??null,delimiter,e.target.value,kind)}}><option value="utf-8">UTF-8</option><option value="windows-1252">Windows-1252</option></select></label>
 <label>Archivo CSV o TSV<input ref={fileRef} type="file" accept=".csv,.tsv,.txt" onChange={e=>void load(e.target.files?.[0]??null,delimiter,encoding,kind)}/></label>
 {loading&&<p role="status">Leyendo archivo…</p>}{error&&<p role="alert">{error}</p>}
 {rows.length>0&&<><h3>Correspondencia de columnas</h3><p>{rows.length-1} registros detectados.</p>
 {catalogFields[kind].map(([key,label,required])=><label key={key}>{label}{required?' *':''}<select value={mapping[key]??-1} onChange={e=>setMapping(m=>({...m,[key]:Number(e.target.value)}))}><option value={-1}>No importar</option>{rows[0].map((h,i)=><option key={i} value={i}>{h}</option>)}</select></label>)}
 {kind==='parties'&&<p>Tipo de persona: natural o legal. Roles: producer, supplier, customer, broker, driver, vehicle_owner, carrier, loader, unloader (separados por |). Para conductor incluye categoría y fecha de vencimiento.</p>}
 {kind==='presentations'&&<p>Unidades: bag, kg, tonne, crate, unit. El producto debe existir previamente; kg requiere peso nominal 1 y tonne 1000.</p>}
 {kind==='vehicles'&&<p>Capacidad en kilogramos, con punto decimal si aplica. El año debe estar entre 1900 y 2100.</p>}
 {mappingError&&<p role="alert">{mappingError}</p>}
 {!mappingError&&preview.length>0&&<><h3>Vista previa de los primeros cinco registros</h3><div className="table-wrap"><table><thead><tr>{Object.keys(preview[0]).map(k=><th key={k}>{k}</th>)}</tr></thead><tbody>{preview.slice(0,5).map((r,i)=><tr key={i}>{Object.values(r).map((v,j)=><td key={j}>{v}</td>)}</tr>)}</tbody></table></div></>}
 <MutationForm org={org} action="import.stage" execute={importOperation} label="Validar archivo y preparar lote" disabled={!!mappingError||!preview.length||loading} build={()=>({kind,source_name:source,rows:preview})}><label className="confirm"><input type="checkbox" required/>Confirmo la correspondencia de columnas y autorizo la validación. Todavía no se crearán registros.</label></MutationForm></>}
 </section>
}
export function ImportFinalize({org,id,revision,cancel=false}:{org:string;id:string;revision:number;cancel?:boolean}){
 return <MutationForm org={org} action={cancel?'import.cancel':'import.commit'} execute={importOperation} label={cancel?'Cancelar lote':'Confirmar importación completa'} build={()=>({id,revision})}><label className="confirm"><input type="checkbox" required/>{cancel?'Descartar los datos temporales de este lote.':'Crear todos los registros validados en una única transacción, sin sobrescribir datos existentes.'}</label></MutationForm>
}
