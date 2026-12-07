'use client'
import {useEffect,useId,useMemo,useRef,useState,type ReactNode} from 'react'
import {filterTableRows,scrollState} from './interaction-model.mjs'
import {NexusButton} from './primitives'
import {motionReduced} from './motion.mjs'
type Column={label:string;numeric?:boolean}
type Row={id:string;search:string;cells:ReactNode[]}
export function NexusDataTable({label,columns,rows,scope='Registros cargados en esta pantalla.',searchable=true}:{label:string;columns:Column[];rows:Row[];scope?:string;searchable?:boolean}){
 const id=useId(),viewport=useRef<HTMLDivElement>(null),table=useRef<HTMLTableElement>(null)
 const [query,setQuery]=useState(''),[density,setDensity]=useState<'comfortable'|'compact'>('comfortable'),[scroll,setScroll]=useState({overflow:false,back:false,forward:false})
 const filtered=useMemo(()=>searchable?filterTableRows(rows,query):rows,[rows,query,searchable])
 useEffect(()=>{
  const node=viewport.current,target=table.current
  if(!node||!target)return
  const update=()=>{const next=scrollState(node.scrollLeft,node.clientWidth,node.scrollWidth);setScroll(old=>old.overflow===next.overflow&&old.back===next.back&&old.forward===next.forward?old:next)}
  update();node.addEventListener('scroll',update,{passive:true})
  const observer=typeof ResizeObserver==='undefined'?null:new ResizeObserver(update)
  observer?.observe(node);observer?.observe(target)
  window.addEventListener('resize',update)
  return()=>{observer?.disconnect();node.removeEventListener('scroll',update);window.removeEventListener('resize',update)}
 },[filtered.length,density])
 function move(direction:number){const node=viewport.current;if(node)node.scrollBy({left:direction*Math.max(150,node.clientWidth*.8),behavior:motionReduced(document.documentElement.dataset.motion,window.matchMedia('(prefers-reduced-motion: reduce)').matches)?'instant':'smooth'})}
 return <section className="nx-data-table" data-density={density} aria-label={label}><div className="nx-data-toolbar">{searchable&&<label htmlFor={id+'-search'}>Buscar en registros cargados<input id={id+'-search'} type="search" maxLength={160} value={query} onChange={e=>setQuery(e.target.value)} placeholder="Buscar en esta tabla…"/></label>}<div className="nx-data-density" role="group" aria-label="Densidad de tabla"><NexusButton variant="secondary" aria-pressed={density==='comfortable'} onClick={()=>setDensity('comfortable')}>Amplia</NexusButton><NexusButton variant="secondary" aria-pressed={density==='compact'} onClick={()=>setDensity('compact')}>Compacta</NexusButton></div>{searchable&&query&&<NexusButton variant="ghost" onClick={()=>setQuery('')}>Limpiar búsqueda</NexusButton>}</div><div className="nx-data-meta"><p id={id+'-scope'} role="status">{filtered.length} de {rows.length} registros cargados. {scope}</p>{scroll.overflow&&<div className="nx-data-scroll-buttons" role="group" aria-label="Desplazamiento horizontal"><NexusButton variant="secondary" disabled={!scroll.back} onClick={()=>move(-1)} aria-label="Ver columnas anteriores">←</NexusButton><NexusButton variant="secondary" disabled={!scroll.forward} onClick={()=>move(1)} aria-label="Ver columnas siguientes">→</NexusButton></div>}</div><div ref={viewport} className="table-wrap nx-data-viewport" tabIndex={0} role="region" aria-label={label} aria-describedby={id+'-scope'}><table ref={table}><caption className="nx-table-sr">{label}</caption><thead><tr>{columns.map((c,i)=><th scope="col" key={i} data-numeric={c.numeric||undefined}>{c.label}</th>)}</tr></thead><tbody>{filtered.map(r=><tr key={r.id}>{r.cells.map((cell,i)=><td key={i} data-numeric={columns[i]?.numeric||undefined}>{cell}</td>)}</tr>)}{!filtered.length&&<tr><td colSpan={columns.length} className="nx-data-empty">{rows.length?'No hay coincidencias en los registros cargados.':'No hay registros en esta consulta.'}</td></tr>}</tbody></table></div>{scroll.overflow&&<p className="nx-data-tip">Desplaza horizontalmente para consultar las demás columnas. También puedes usar las flechas del teclado al enfocar la tabla.</p>}</section>
}
