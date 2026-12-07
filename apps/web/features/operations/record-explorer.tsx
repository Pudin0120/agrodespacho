'use client'
import {useMemo,useState,type ReactNode} from 'react'
import {filterRecords} from './record-filter.mjs'
type RecordItem={id:string;search:string;status:string;statusLabel:string;content:ReactNode}
export function RecordExplorer({records,label}:{records:RecordItem[];label:string}){
 const [query,setQuery]=useState(''),[status,setStatus]=useState('all')
 const statuses=useMemo(()=>Array.from(new Map(records.map(r=>[r.status,r.statusLabel])).entries()),[records])
 const visible=useMemo(()=>new Set(filterRecords(records,query,status).map(r=>r.id)),[records,query,status])
 return <div className="nx-record-explorer"><div className="nx-record-controls"><label>Buscar {label}<input type="search" value={query} onChange={e=>setQuery(e.target.value)} maxLength={160} placeholder="Referencia, fecha o estado…"/></label><label>Estado<select value={status} onChange={e=>setStatus(e.target.value)}><option value="all">Todos</option>{statuses.map(([key,name])=><option key={key} value={key}>{name}</option>)}</select></label><button type="button" className="secondary" disabled={!query&&status==='all'} onClick={()=>{setQuery('');setStatus('all')}}>Limpiar filtros</button></div><p role="status" className="muted">{visible.size} de {records.length} registros cargados</p><div className="nx-record-list">{records.map(r=><div key={r.id} hidden={!visible.has(r.id)}>{r.content}</div>)}</div>{records.length>0&&!visible.size&&<div className="nx-op-empty"><h3>Sin coincidencias</h3><p>Prueba otra referencia o estado. La búsqueda solo incluye los registros cargados.</p><button type="button" className="secondary" onClick={()=>{setQuery('');setStatus('all')}}>Mostrar registros</button></div>}</div>
}
