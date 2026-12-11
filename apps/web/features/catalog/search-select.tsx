'use client'
import {useId,useState} from 'react'
type Option={value:string;label:string}
const normalize=(v:string)=>v.normalize('NFD').replace(/\p{Diacritic}/gu,'').toLocaleLowerCase('es-CO')
export function CatalogSelect({name,label,options,initial='',required=false,empty='Seleccionar'}:{name:string;label:string;options:Option[];initial?:string;required?:boolean;empty?:string}){
 const id=useId(),[query,setQuery]=useState(''),[value,setValue]=useState(initial)
 const terms=normalize(query).trim().split(/\s+/).filter(Boolean).slice(0,10)
 const matches=options.filter(o=>terms.every(t=>normalize(o.label).includes(t)))
 const selected=options.find(o=>o.value===value),unavailable=!!value&&!selected
 const shown=matches.some(o=>o.value===value)?matches:[...(selected?[selected]:[]),...matches]
 return <div className="nx-catalog-select"><label htmlFor={id+'-search'}>Buscar {label.toLocaleLowerCase('es-CO')}<input id={id+'-search'} type="search" maxLength={120} value={query} onChange={e=>setQuery(e.target.value)} placeholder="Filtrar opciones"/></label><label htmlFor={id}>{label}<select id={id} name={name} required={required} value={unavailable?'':value} onChange={e=>setValue(e.target.value)}><option value="">{empty}</option>{shown.map(o=><option key={o.value} value={o.value}>{o.label}</option>)}</select></label><small className="muted" role="status">{matches.length} de {options.length} opciones cargadas{unavailable?' · La opción anterior ya no está disponible; selecciona otra.':selected&&!matches.some(o=>o.value===value)?' · Se conserva la selección':''}</small></div>
}
