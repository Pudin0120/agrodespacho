'use client'
import {useState,useMemo,useId} from 'react'
import Link from 'next/link'
import {LinkFeedback} from '../design/link-feedback'
import {searchModules,moduleHref,type ModuleGroup} from './modules.mjs'
import {NexusAreaIcon} from './nexus-area-icon'
export function ModuleDirectory({org,groups,initialQuery='',initialGroup='all'}:{org:string;groups:ModuleGroup[];initialQuery?:string;initialGroup?:string}){
 const id=useId(),[query,setQuery]=useState(initialQuery),[group,setGroup]=useState(initialGroup),[layout,setLayout]=useState<'cards'|'list'>('cards'),[pinned,setPinned]=useState<string[]>([]),[onlyPinned,setOnlyPinned]=useState(false)
 const total=groups.reduce((sum,g)=>sum+g.entries.length,0),activeGroup=groups.some(g=>g.id===group)?group:'all'
 const allowedPaths=useMemo(()=>new Set(groups.flatMap(g=>g.entries.map(e=>e.path))),[groups])
 const pins=pinned.filter(p=>allowedPaths.has(p))
 const visible=useMemo(()=>searchModules(groups.filter(g=>activeGroup==='all'||g.id===activeGroup).map(g=>({...g,entries:onlyPinned?g.entries.filter(e=>pinned.includes(e.path)):g.entries})),query),[groups,activeGroup,query,onlyPinned,pinned])
 const count=visible.reduce((sum,g)=>sum+g.entries.length,0)
 const reset=()=>{setQuery('');setGroup('all');setOnlyPinned(false)}
 function toggle(path:string){if(!allowedPaths.has(path))return;setPinned(old=>old.includes(path)?old.filter(p=>p!==path):[...old,path])}
 return <div className="nx-directory">
  <section className="nx-directory-hero" aria-labelledby={id+'-title'}>
   <div className="nx-directory-copy"><span className="nx-kicker">AGRO / NEXUS · WORKSPACE</span><h2 id={id+'-title'}>Un ecosistema.<br/>Todo tu negocio.</h2><p>Explora las herramientas del directorio para tu empresa y tu rol. Cada módulo comprueba sus permisos al abrirlo.</p></div>
   <div className="nx-directory-stats"><div><strong>{String(total).padStart(2,'0')}</strong><span>Módulos del directorio</span></div><div><strong>{String(groups.length).padStart(2,'0')}</strong><span>Áreas de trabajo</span></div></div>
   <svg className="nx-orbit" viewBox="0 0 320 320" fill="none" aria-hidden="true"><circle cx="160" cy="160" r="130"/><circle cx="160" cy="160" r="98"/><circle cx="160" cy="160" r="66"/><path d="M30 160h260M160 30v260M68 68l184 184M252 68 68 252"/><circle className="nx-orbit-node" cx="160" cy="62" r="6"/><circle className="nx-orbit-node" cx="226" cy="160" r="6"/><circle className="nx-orbit-node" cx="68" cy="252" r="6"/></svg>
  </section>
  <section className="panel nx-directory-filter" aria-label="Filtrar módulos">
   <div className="module-search"><div><label htmlFor={id+'-query'}>Buscar módulo</label><input id={id+'-query'} type="search" placeholder="Ej. despachos, SIPSA, facturas…" value={query} onChange={e=>setQuery(e.target.value)} maxLength={160}/></div><div><label htmlFor={id+'-group'}>Área de trabajo</label><select id={id+'-group'} value={activeGroup} onChange={e=>setGroup(e.target.value)}><option value="all">Todas las áreas</option>{groups.map(g=><option key={g.id} value={g.id}>{g.label}</option>)}</select></div><button type="button" className="secondary" onClick={reset} disabled={!query&&activeGroup==='all'&&!onlyPinned}>Limpiar filtros</button><p role="status" className="muted">{count} de {total} módulos del directorio</p></div>
   <div className="nx-area-tabs" role="group" aria-label="Áreas de acceso rápido"><button type="button" aria-pressed={activeGroup==='all'} onClick={()=>setGroup('all')}>Todas <span>{total}</span></button>{groups.map(g=><button key={g.id} type="button" data-area={g.id} aria-pressed={activeGroup===g.id} onClick={()=>setGroup(g.id)}><NexusAreaIcon area={g.id}/>{g.label}<span>{g.entries.length}</span></button>)}</div>
   <div className="nx-directory-tools"><div className="nx-area-tabs" role="group" aria-label="Presentación"><button type="button" aria-pressed={layout==='cards'} onClick={()=>setLayout('cards')}>Tarjetas</button><button type="button" aria-pressed={layout==='list'} onClick={()=>setLayout('list')}>Lista compacta</button></div><div className="nx-area-tabs"><button type="button" aria-pressed={onlyPinned} onClick={()=>setOnlyPinned(v=>!v)}>Marcados en esta vista <span>{pins.length}</span></button><Link className="nx-directory-share" href={'/modules?'+new URLSearchParams({org,q:query,area:activeGroup})}>Enlace a esta búsqueda</Link></div></div><p className="muted">Puedes marcar módulos mientras consultas este directorio. Las marcas no se guardan en el dispositivo ni se comparten con otras empresas.</p>
  </section>
  {visible.length>1&&<nav className="nx-directory-jumps" aria-label="Ir a un área visible">{visible.map(g=><a key={g.id} href={'#area-'+g.id}>{g.label} · {g.entries.length}</a>)}</nav>}
  {visible.map(g=><section className="nx-area-section" data-area={g.id} key={g.id} id={'area-'+g.id} aria-labelledby={id+'-heading-'+g.id}><div className="nx-area-heading"><span className="nx-area-icon"><NexusAreaIcon area={g.id}/></span><div><h2 id={id+'-heading-'+g.id}>{g.label}</h2><p className="muted">{g.description}</p></div><span className="nx-area-count">{g.entries.length} accesos</span></div><div className={'nx-area-grid nx-directory-'+layout}>{g.entries.map(e=>{
    const field=e.path.endsWith('.html'),marked=pins.includes(e.path)
    const contents=<><span className="nx-tile-top"><NexusAreaIcon area={g.id}/><span aria-hidden="true">{field?'↗':'→'}</span></span><strong>{e.label}</strong><span className="nx-tile-description">{e.description}</span><span className="nx-tile-action">{field?'Abrir aplicación de campo':'Abrir módulo'}</span></>
    return <article className="nx-directory-entry" key={e.path}>{field?<a className="nx-area-tile" href={moduleHref(e.path,org)}>{contents}</a>:<Link prefetch={false} className="nx-area-tile" href={moduleHref(e.path,org)}>{contents}<LinkFeedback/></Link>}<button className="secondary nx-directory-pin" type="button" aria-pressed={marked} aria-label={(marked?'Desmarcar ':'Marcar ')+e.label} onClick={()=>toggle(e.path)}><span aria-hidden="true">{marked?'★':'☆'}</span><span>{marked?'Marcado':'Marcar'}</span></button></article>
   })}</div></section>)}
  {!count&&<section className="panel empty-state"><h2>{onlyPinned&&!pins.length?'Todavía no has marcado módulos':'No encontramos coincidencias'}</h2><p>Prueba otro término o elimina los filtros. Solo se muestran módulos disponibles para tu rol.</p><button type="button" onClick={reset}>Mostrar todos los accesos</button></section>}
 </div>
}
