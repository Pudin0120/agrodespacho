'use client'
import {useId,useMemo,useState,type ReactNode} from 'react'
import {partitionRecords} from './record-filter.mjs'
import {NexusButton} from '../design/primitives'

type RecordItem={id:string;search:string;status:string;statusLabel:string;content:ReactNode}
const pageSizes=[10,20,50] as const
const noPins:readonly string[]=[]
export function RecordExplorer({records,label,pinnedIds=noPins}:{records:RecordItem[];label:string;pinnedIds?:readonly string[]}){
 const id=useId()
 const [query,setQuery]=useState(''),[status,setStatus]=useState('all'),[page,setPage]=useState(1),[size,setSize]=useState<number>(20)
 const statuses=useMemo(()=>Array.from(new Map(records.map(r=>[r.status,r.statusLabel])).entries()),[records])
 const activeStatus=status==='all'||statuses.some(([key])=>key===status)?status:'all'
 const {pinned,matches}=useMemo(()=>partitionRecords(records,query,activeStatus,pinnedIds),[records,query,activeStatus,pinnedIds])
 const pages=Math.max(1,Math.ceil(matches.length/size)),current=Math.min(page,pages),start=(current-1)*size
 const visible=useMemo(()=>new Set([...pinned,...matches.slice(start,start+size)].map(r=>r.id)),[pinned,matches,start,size])
 function reset(){setQuery('');setStatus('all');setPage(1)}
 return <section className="nx-record-explorer" aria-label={'Explorar '+label}>
  <div className="nx-record-controls">
   <label htmlFor={id+'-query'}>Buscar {label}<input id={id+'-query'} type="search" value={query} onChange={e=>{setQuery(e.target.value);setPage(1)}} maxLength={160} placeholder="Referencia, fecha o estado…"/></label>
   <label htmlFor={id+'-status'}>Estado<select id={id+'-status'} value={activeStatus} onChange={e=>{setStatus(e.target.value);setPage(1)}}><option value="all">Todos</option>{statuses.map(([key,name])=><option key={key} value={key}>{name}</option>)}</select></label>
   <NexusButton variant="secondary" disabled={!query&&activeStatus==='all'} onClick={reset}>Limpiar filtros</NexusButton>
  </div>
  <div className="nx-record-meta"><p role="status" id={id+'-results'}>{matches.length?start+1:0}–{Math.min(start+size,matches.length)} de {matches.length} coincidencias {pinned.length>0?'adicionales · '+pinned.length+' registros destacados · ': '· '}{records.length} registros cargados</p><label>Por página<select value={size} onChange={e=>{setSize(Number(e.target.value));setPage(1)}}>{pageSizes.map(n=><option key={n} value={n}>{n}</option>)}</select></label></div>
  {pinned.length>0&&<p className="nx-record-pinned-note">Los registros vigentes o seleccionados permanecen visibles aunque no coincidan con los filtros locales.</p>}
  <div className="nx-record-list" id={id+'-list'} aria-describedby={id+'-results'}>{records.map(r=><div key={r.id} data-featured={pinned.some(p=>p.id===r.id)||undefined} hidden={!visible.has(r.id)}>{r.content}</div>)}</div>
  {!matches.length&&<div className="nx-op-empty"><h3>{pinned.length?'Sin coincidencias adicionales':records.length?'Sin coincidencias':'Sin registros cargados'}</h3><p>{records.length?'Prueba otra referencia o estado. La búsqueda solo incluye los registros cargados.':'No hay registros disponibles en esta consulta.'}</p>{records.length>0&&<NexusButton variant="secondary" onClick={reset}>Mostrar registros</NexusButton>}</div>}
  {pages>1&&<nav className="nx-op-pagination" aria-label={'Páginas locales de '+label}><NexusButton variant="secondary" disabled={current===1} onClick={()=>setPage(1)} aria-controls={id+'-list'}>Primera</NexusButton><NexusButton variant="secondary" disabled={current===1} onClick={()=>setPage(current-1)} aria-controls={id+'-list'}>← Anterior</NexusButton><span>Página {current} de {pages}</span><NexusButton variant="secondary" disabled={current===pages} onClick={()=>setPage(current+1)} aria-controls={id+'-list'}>Siguiente →</NexusButton><NexusButton variant="secondary" disabled={current===pages} onClick={()=>setPage(pages)} aria-controls={id+'-list'}>Última</NexusButton></nav>}
 </section>
}
