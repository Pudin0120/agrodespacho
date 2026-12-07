'use client'
import {useState} from 'react'
import {NEXUS_THEME_COOKIE,normalizeTheme,type NexusTheme} from './theme'
export function ThemeControl({initialTheme}:{initialTheme:NexusTheme}){
 const [theme,setTheme]=useState(initialTheme)
 function select(value:string){
  const next=normalizeTheme(value)
  document.documentElement.dataset.theme=next
  // Only a harmless presentation preference; never store session data here.
  document.cookie=NEXUS_THEME_COOKIE+'='+next+'; Path=/; Max-Age=31536000; SameSite=Lax'+(location.protocol==='https:'?'; Secure':'')
  setTheme(next)
 }
 return <label className="nx-theme-control"><svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M19 5l-1.5 1.5m-11 11L5 19"/></svg><span>Tema</span><select value={theme} onChange={e=>select(e.target.value)} aria-label="Tema visual"><option value="system">Sistema</option><option value="dark">Obsidian</option><option value="light">Botanical</option></select></label>
}
