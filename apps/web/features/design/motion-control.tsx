'use client'
import {useState} from 'react'
import {normalizeMotion,NEXUS_MOTION_COOKIE,type NexusMotion} from './motion.mjs'
export function MotionControl({initialMotion}:{initialMotion:NexusMotion}){
 const [motion,setMotion]=useState(initialMotion)
 function select(value:string){
  const next=normalizeMotion(value)
  document.documentElement.dataset.motion=next
  document.cookie=NEXUS_MOTION_COOKIE+'='+next+'; Path=/; Max-Age=31536000; SameSite=Lax'+(location.protocol==='https:'?'; Secure':'')
  setMotion(next)
 }
 return <label className="nx-motion-control"><svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"><path d="M3 7h14M3 12h18M3 17h10"/><circle cx="19" cy="7" r="2" fill="currentColor" stroke="none"/><circle cx="15" cy="17" r="2" fill="currentColor" stroke="none"/></svg><span>Movimiento</span><select aria-label="Preferencia de movimiento" value={motion} onChange={e=>select(e.target.value)}><option value="system">Sistema</option><option value="reduced">Reducido</option></select></label>
}
