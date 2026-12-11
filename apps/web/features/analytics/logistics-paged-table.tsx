'use client'
import {useMemo,useState,type ReactNode} from 'react'
import {NexusDataTable} from '../design/nexus-data-table'
type Row={id:string;search:string;cells:ReactNode[]}
const normalize=(s:string)=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('es-CO')
export function LogisticsPagedTable({label,columns,rows,scope}:{label:string;columns:{label:string;numeric?:boolean}[];rows:Row[];scope?:string}){
 const [query,setQuery]=useState(''),[page,setPage]=useState(0),[size,setSize]=useState(50)
 const filtered=useMemo(()=>{const terms=normalize(query.trim()).split(/\s+/).filter(Boolean);return terms.length?rows.filter(r=>{const key=normalize(r.search);return terms.every(t=>key.includes(t))}):rows},[rows,query])
 const pages=Math.max(1,Math.ceil(filtered.length/size)),current=Math.min(page,pages-1),first=current*size
 return <section aria-label={label+' · paginación'}><div className="op-grid"><label>Buscar en todos los grupos cargados<input type="search" maxLength={160} value={query} onChange={e=>{setQuery(e.target.value);setPage(0)}}/></label><label>Filas por página<select value={size} onChange={e=>{setSize(Number(e.target.value));setPage(0)}}>{[25,50,100].map(n=><option key={n} value={n}>{n}</option>)}</select></label></div>
 <p role="status">{filtered.length?first+1:0}–{Math.min(first+size,filtered.length)} de {filtered.length} coincidencias · {rows.length} registros cargados.</p><NexusDataTable label={label} columns={columns} rows={filtered.slice(first,first+size)} searchable={false} scope={scope??'Página de los resultados calculados.'}/>
 <div role="group" aria-label="Páginas de resultados"><button type="button" className="secondary" disabled={current===0} onClick={()=>setPage(0)}>Primera</button> <button type="button" className="secondary" disabled={current===0} onClick={()=>setPage(current-1)}>Anterior</button> <span>Página {current+1} de {pages}</span> <button type="button" className="secondary" disabled={current+1>=pages} onClick={()=>setPage(current+1)}>Siguiente</button> <button type="button" className="secondary" disabled={current+1>=pages} onClick={()=>setPage(pages-1)}>Última</button></div></section>
}
