'use client'
import {useState,useMemo} from 'react'
import Link from 'next/link'
import {LinkFeedback} from '../design/link-feedback'
import {searchModules,moduleHref,type ModuleGroup} from './modules.mjs'
import {NexusAreaIcon} from './nexus-area-icon'

export function ModuleDirectory({org,groups}:{org:string;groups:ModuleGroup[]}){
 const [query,setQuery]=useState(''),[group,setGroup]=useState('all')
 const total=groups.reduce((sum,g)=>sum+g.entries.length,0)
 const visible=useMemo(()=>searchModules(group==='all'?groups:groups.filter(g=>g.id===group),query),[groups,group,query])
 const count=visible.reduce((sum,g)=>sum+g.entries.length,0)
 const reset=()=>{setQuery('');setGroup('all')}
 return <div className="nx-directory">
  <section className="nx-directory-hero" aria-labelledby="nx-directory-title">
   <div className="nx-directory-copy"><span className="nx-kicker">AGRO / NEXUS · WORKSPACE</span><h2 id="nx-directory-title">Un ecosistema.<br/>Todo tu negocio.</h2><p>Explora las herramientas disponibles para tu empresa y tu rol.</p></div>
   <div className="nx-directory-stats"><div><strong>{String(total).padStart(2,'0')}</strong><span>Accesos autorizados</span></div><div><strong>{String(groups.length).padStart(2,'0')}</strong><span>Áreas de trabajo</span></div></div>
   <svg className="nx-orbit" viewBox="0 0 320 320" fill="none" aria-hidden="true"><circle cx="160" cy="160" r="130"/><circle cx="160" cy="160" r="98"/><circle cx="160" cy="160" r="66"/><path d="M30 160h260M160 30v260M68 68l184 184M252 68 68 252"/><circle className="nx-orbit-node" cx="160" cy="62" r="6"/><circle className="nx-orbit-node" cx="226" cy="160" r="6"/><circle className="nx-orbit-node" cx="68" cy="252" r="6"/></svg>
  </section>
  <section className="panel nx-directory-filter" aria-label="Filtrar módulos">
   <div className="module-search"><div><label htmlFor="module-query">Buscar módulo</label><input id="module-query" type="search" placeholder="Ej. despachos, SIPSA, facturas…" value={query} onChange={e=>setQuery(e.target.value)} maxLength={160}/></div><div><label htmlFor="module-group">Área de trabajo</label><select id="module-group" value={group} onChange={e=>setGroup(e.target.value)}><option value="all">Todas las áreas</option>{groups.map(g=><option key={g.id} value={g.id}>{g.label}</option>)}</select></div><button type="button" className="secondary" onClick={reset} disabled={!query&&group==='all'}>Limpiar filtros</button><p role="status" className="muted">{count} accesos disponibles</p></div>
   <div className="nx-area-tabs" role="group" aria-label="Áreas de acceso rápido"><button type="button" aria-pressed={group==='all'} onClick={()=>setGroup('all')}>Todas <span>{total}</span></button>{groups.map(g=><button key={g.id} type="button" data-area={g.id} aria-pressed={group===g.id} onClick={()=>setGroup(g.id)}><NexusAreaIcon area={g.id}/>{g.label}<span>{g.entries.length}</span></button>)}</div>
  </section>
  {visible.map(g=><section className="nx-area-section" data-area={g.id} key={g.id} aria-labelledby={'module-'+g.id}><div className="nx-area-heading"><span className="nx-area-icon"><NexusAreaIcon area={g.id}/></span><div><h2 id={'module-'+g.id}>{g.label}</h2><p className="muted">{g.description}</p></div><span className="nx-area-count">{g.entries.length} accesos</span></div><div className="nx-area-grid">{g.entries.map(e=>{
    const field=e.path.endsWith('.html')
    const contents=<><span className="nx-tile-top"><NexusAreaIcon area={g.id}/><span aria-hidden="true">{field?'↗':'→'}</span></span><strong>{e.label}</strong><span className="nx-tile-description">{e.description}</span><span className="nx-tile-action">{field?'Abrir aplicación de campo':'Abrir módulo'}</span></>
    return field?<a className="nx-area-tile" key={e.path} href={moduleHref(e.path,org)}>{contents}</a>:<Link prefetch={false} className="nx-area-tile" key={e.path} href={moduleHref(e.path,org)}>{contents}<LinkFeedback/></Link>
   })}</div></section>)}
  {!count&&<section className="panel empty-state"><h2>No encontramos coincidencias</h2><p>Prueba otro término o elimina los filtros. Solo se muestran módulos disponibles para tu rol.</p><button type="button" onClick={reset}>Mostrar todos los accesos</button></section>}
 </div>
}
