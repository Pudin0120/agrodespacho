'use client'
import {usePathname,useSearchParams} from 'next/navigation'
import Link from 'next/link'
import {ThemeControl} from '../design/theme-control'
import {MotionControl} from '../design/motion-control'
import type {NexusMotion} from '../design/motion.mjs'
import {LinkFeedback} from '../design/link-feedback'
import type {NexusTheme} from '../design/theme'
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export function WorkspaceNavigation({initialTheme,initialMotion}:{initialTheme:NexusTheme;initialMotion:NexusMotion}){
 const path=usePathname(),params=useSearchParams(),org=params.get('org'),safeOrg=org&&uuid.test(org)?org:null
 if(!path||!(/^\/(operations|finance|evidence|analytics|integration|admin|modules)(\/|$)/.test(path)||path==='/'&&safeOrg))return null
 const suffix=safeOrg?'?'+new URLSearchParams({org:safeOrg}):''
 function skip(event:React.MouseEvent<HTMLAnchorElement>){
  const main=document.querySelector('main')
  if(!main)return
  event.preventDefault();if(!main.id)main.id='main-content';if(!main.hasAttribute('tabindex'))main.setAttribute('tabindex','-1');main.focus();main.scrollIntoView({block:'start'})
 }
 return <div className="workspace-topbar"><a className="skip-workspace" href="#main-content" onClick={skip}>Saltar al contenido</a><Link prefetch={false} href={'/modules'+suffix} className="workspace-launcher" aria-current={path==='/modules'?'page':undefined}><svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg>Todos los módulos<LinkFeedback/></Link>{safeOrg&&<form className="nx-workspace-search" action="/modules" method="get"><input name="org" type="hidden" value={safeOrg}/><label className="nx-workspace-search-label" htmlFor="workspace-module-search">Buscar módulo</label><input id="workspace-module-search" name="q" type="search" maxLength={160} placeholder="Buscar módulo…" autoComplete="off"/><button className="secondary" type="submit">Buscar</button></form>}<div className="workspace-topbar-links" role="navigation" aria-label="Navegación principal"><Link prefetch={false} href={'/'+suffix}>Resumen<LinkFeedback/></Link><Link prefetch={false} href={"/account"+suffix}>Mi cuenta<LinkFeedback/></Link><div className="nx-appearance-controls"><ThemeControl initialTheme={initialTheme}/><MotionControl initialMotion={initialMotion}/></div></div></div>
}
