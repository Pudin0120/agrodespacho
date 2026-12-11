'use client'
import {useRef,useState} from 'react'
import {MutationForm} from '../../lib/mutation-form'
import {importOperation} from './import-actions'
import {parseCSV,autoMap,mappedRows,catalogFields,MAX_FILE_BYTES,type CatalogKind} from './catalog-import'
import {XLSXBook,type SheetRef} from './xlsx-import'
const names:Record<CatalogKind,string>={products:'Productos',parties:'Terceros y conductores',vehicles:'Vehículos',presentations:'Presentaciones'}
type Delimiter=','|';'|'\t'
export function ImportStage({org}:{org:string}){
 const [kind,setKind]=useState<CatalogKind>('products'),[delimiter,setDelimiter]=useState<Delimiter>(';'),[encoding,setEncoding]=useState('utf-8')
 const [source,setSource]=useState(''),[rows,setRows]=useState<string[][]>([]),[mapping,setMapping]=useState<Record<string,number>>({}),[error,setError]=useState(''),[loading,setLoading]=useState(false),[previewSize,setPreviewSize]=useState(10)
 const sequence=useRef(0),book=useRef<XLSXBook|null>(null)
 const [sheets,setSheets]=useState<SheetRef[]>([]),[sheetIndex,setSheetIndex]=useState(0)
 async function load(file:File|null,d:Delimiter,e:string,k:CatalogKind){
  const request=++sequence.current;setPreviewSize(10);setRows([]);setMapping({});setSource('');setError('');book.current=null;setSheets([]);setSheetIndex(0)
  if(!file){setLoading(false);return}
  setLoading(true)
  try{
   if(!/\.(csv|tsv|txt|xlsx)$/i.test(file.name))throw Error('Selecciona CSV, TSV o XLSX.')
   if(file.size>MAX_FILE_BYTES||file.size===0)throw Error('El archivo debe tener contenido y pesar como máximo 500 KB.')
   const bytes=await file.arrayBuffer()
   let data:string[][]
   if(/\.xlsx$/i.test(file.name)){const opened=await XLSXBook.open(bytes);if(request!==sequence.current)return;book.current=opened;setSheets(opened.sheets);setSource(file.name.slice(0,180));data=await opened.readSheet(0)}else data=parseCSV(new TextDecoder(e,{fatal:true}).decode(bytes),d)
   if(request!==sequence.current)return
   setRows(data);setMapping(autoMap(k,data[0]));setSource(file.name.slice(0,180))
  }catch(err){if(request===sequence.current)setError(err instanceof Error?err.message:'No se pudo leer el archivo.')}
  finally{if(request===sequence.current)setLoading(false)}
 }
 async function chooseSheet(index:number){const opened=book.current;if(!opened)return;const request=++sequence.current;setSheetIndex(index);setRows([]);setMapping({});setError('');setLoading(true);try{const data=await opened.readSheet(index);if(request===sequence.current){setRows(data);setMapping(autoMap(kind,data[0]))}}catch(e){if(request===sequence.current)setError(e instanceof Error?e.message:'No se pudo leer la hoja.')}finally{if(request===sequence.current)setLoading(false)}}
 const fileRef=useRef<HTMLInputElement>(null)
 let preview:Record<string,string>[]=[];let mappingError=''
 if(rows.length){try{preview=mappedRows(kind,rows,mapping);if(new TextEncoder().encode(JSON.stringify({kind,source_name:source,rows:preview})).length>190000)throw Error('El contenido normalizado es demasiado grande. Divide el archivo.')}catch(e){mappingError=e instanceof Error?e.message:'Revisa la correspondencia.'}}
 return <section className="panel"><h2>Preparar archivo</h2><p>Importación de altas nuevas, no modifica registros existentes. Máximo 200 registros por lote. Conserva números de documento y códigos como texto.</p>
 <MutationForm org={org} action="import.stage" execute={importOperation} label="Validar archivo y preparar lote" submitDisabled={!!mappingError||!preview.length||loading} build={()=>({kind,source_name:source,rows:preview})}>
 <label>Catálogo<select value={kind} onChange={e=>{const k=e.target.value as CatalogKind;setKind(k);if(rows.length)setMapping(autoMap(k,rows[0]));else if(loading)void load(fileRef.current?.files?.[0]??null,delimiter,encoding,k)}}>{Object.entries(names).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
 <label>Separador<select value={delimiter} onChange={e=>{const d=e.target.value as Delimiter;setDelimiter(d);void load(fileRef.current?.files?.[0]??null,d,encoding,kind)}}><option value=";">Punto y coma</option><option value=",">Coma</option><option value={'\t'}>Tabulación</option></select></label>
 <label>Codificación<select value={encoding} onChange={e=>{setEncoding(e.target.value);void load(fileRef.current?.files?.[0]??null,delimiter,e.target.value,kind)}}><option value="utf-8">UTF-8</option><option value="windows-1252">Windows-1252</option></select></label>
 <label>Archivo CSV, TSV o Excel<input ref={fileRef} type="file" accept=".csv,.tsv,.txt,.xlsx" onChange={e=>void load(e.target.files?.[0]??null,delimiter,encoding,kind)}/></label>
 {sheets.length>0&&<><label>Hoja de Excel<select value={sheetIndex} disabled={loading} onChange={e=>void chooseSheet(Number(e.target.value))}>{sheets.map((sheet,i)=><option value={i} key={i}>{sheet.name}</option>)}</select></label><p>Los números se leen tal como están almacenados. Guarda identificaciones, placas, SKU y fechas como texto; los formatos visuales y las fórmulas no se importan.</p></>}{loading&&<p role="status">Leyendo archivo…</p>}{error&&<p role="alert">{error}</p>}
 {rows.length>0&&<><h3>Correspondencia de columnas</h3><p>{rows.length-1} registros detectados.</p><div className="nx-trip-facts"><div><small>Campos obligatorios asignados</small><strong>{catalogFields[kind].filter(([k,,required])=>required&&mapping[k]>=0).length} / {catalogFields[kind].filter(([, ,required])=>required).length}</strong></div><div><small>Columnas en archivo</small><strong>{rows[0].length}</strong></div><div><small>Registros</small><strong>{rows.length-1}</strong></div></div><div className="op-buttons"><button type="button" className="secondary" onClick={()=>setMapping(autoMap(kind,rows[0]))}>Restaurar asociación automática</button><button type="button" className="secondary" onClick={()=>setMapping({})}>Limpiar asociaciones</button></div>
 {catalogFields[kind].map(([key,label,required])=><label key={key}>{label}{required?' *':''}<select value={mapping[key]??-1} onChange={e=>setMapping(m=>({...m,[key]:Number(e.target.value)}))}><option value={-1}>No importar</option>{rows[0].map((h,i)=><option key={i} value={i}>{h}</option>)}</select></label>)}
 {kind==='parties'&&<p>Tipo de persona: natural o legal. Roles: producer, supplier, customer, broker, driver, vehicle_owner, carrier, loader, unloader (separados por |). Para conductor incluye categoría y fecha de vencimiento.</p>}
 {kind==='presentations'&&<p>Unidades: bag, kg, tonne, crate, unit. El producto debe existir previamente; kg requiere peso nominal 1 y tonne 1000.</p>}
 {kind==='vehicles'&&<p>Capacidad en kilogramos, con punto decimal si aplica. El año debe estar entre 1900 y 2100.</p>}
 {mappingError&&<p role="alert">{mappingError}</p>}
 {!mappingError&&preview.length>0&&<><h3>Vista previa del contenido normalizado</h3><div className="table-wrap"><table><thead><tr>{Object.keys(preview[0]).map(k=><th key={k}>{k}</th>)}</tr></thead><tbody>{preview.slice(0,previewSize).map((r,i)=><tr key={i}>{Object.values(r).map((v,j)=><td key={j}>{v}</td>)}</tr>)}</tbody></table></div><div className="op-buttons"><p role="status">{Math.min(previewSize,preview.length)} de {preview.length} filas visibles</p>{previewSize<preview.length&&<button type="button" className="secondary" onClick={()=>setPreviewSize(n=>Math.min(preview.length,n+25))}>Mostrar otras 25</button>}{previewSize>10&&<button type="button" className="secondary" onClick={()=>setPreviewSize(10)}>Contraer vista</button>}</div></>}
<label className="confirm"><input type="checkbox" required/>Confirmo la correspondencia de columnas y autorizo la validación. Todavía no se crearán registros.</label></>}</MutationForm>
 </section>
}
export function ImportFinalize({org,id,revision,cancel=false}:{org:string;id:string;revision:number;cancel?:boolean}){
 return <MutationForm org={org} action={cancel?'import.cancel':'import.commit'} execute={importOperation} label={cancel?'Cancelar lote':'Confirmar importación completa'} build={()=>({id,revision})}><label className="confirm"><input type="checkbox" required/>{cancel?'Descartar los datos temporales de este lote.':'Crear todos los registros validados en una única transacción, sin sobrescribir datos existentes.'}</label></MutationForm>
}
