'use client'
import {useState,useMemo} from 'react'
import Link from 'next/link'
import {searchModules,moduleHref,type ModuleGroup} from './modules.mjs'
export function ModuleDirectory({org,groups}:{org:string;groups:ModuleGroup[]}){
 const [query,setQuery]=useState(''),[group,setGroup]=useState('all')
 const visible=useMemo(()=>searchModules(group==='all'?groups:groups.filter(g=>g.id===group),query),[groups,group,query])
 const count=visible.reduce((sum,g)=>sum+g.entries.length,0)
 return <><section className="panel module-search"><div><label htmlFor="module-query">Buscar módulo</label><input id="module-query" type="search" placeholder="Ej. despachos, SIPSA, facturas…" value={query} onChange={e=>setQuery(e.target.value)} maxLength={160}/></div><div><label htmlFor="module-group">Área de trabajo</label><select id="module-group" value={group} onChange={e=>setGroup(e.target.value)}><option value="all">Todas las áreas</option>{groups.map(g=><option key={g.id} value={g.id}>{g.label}</option>)}</select></div><button type="button" className="secondary" onClick={()=>{setQuery('');setGroup('all')}} disabled={!query&&group==='all'}>Limpiar filtros</button><p role="status" className="muted">{count} accesos disponibles</p></section>
 {visible.map(g=><section className="panel module-section" key={g.id} aria-labelledby={'module-'+g.id}><div className="module-heading"><div><h2 id={'module-'+g.id}>{g.label}</h2><p className="muted">{g.description}</p></div><span>{g.entries.length} accesos</span></div><div className="module-grid">{g.entries.map(e=>e.path.endsWith('.html')?<a className="module-tile" key={e.path} href={moduleHref(e.path,org)}><strong>{e.label}</strong><span>{e.description}</span><span className="module-action">Abrir aplicación de campo <span aria-hidden="true">↗</span></span></a>:<Link prefetch={false} className="module-tile" key={e.path} href={moduleHref(e.path,org)}><strong>{e.label}</strong><span>{e.description}</span><span className="module-action">Abrir módulo <span aria-hidden="true">→</span></span></Link>)}</div></section>)}
 {!count&&<section className="panel empty-state"><h2>No encontramos coincidencias</h2><p>Prueba otro término o elimina los filtros. Solo se muestran módulos disponibles para tu rol.</p></section>}</>
}
