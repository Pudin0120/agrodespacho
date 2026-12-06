'use client'
import {useRef,useState} from 'react'
import {useRouter} from 'next/navigation'
export function WhatsAppAction({org,id,action='send'}:{org:string;id:string;action?:'send'|'expire'}){
 const router=useRouter(),lock=useRef(false),[busy,setBusy]=useState(false),[note,setNote]=useState(''),[confirmed,setConfirmed]=useState(false)
 async function run(){
  if(!confirmed||lock.current)return
  lock.current=true;setBusy(true);setNote('')
  try{
   const r=await fetch('/api/integration/communications',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({org,id,action,req:crypto.randomUUID(),confirm:true})})
   const j=await r.json();setNote(typeof j.message==='string'?j.message:'No se confirmó el resultado. Consulta el historial.')
  }catch{setNote('Resultado incierto. Consulta el historial. No repitas el envío.')}
  finally{setConfirmed(false);setBusy(false);lock.current=false;router.refresh()}
 }
 return <div className="op-record"><label className="confirm"><input type="checkbox" checked={confirmed} disabled={busy} onChange={e=>setConfirmed(e.target.checked)}/>{action==='send'?'Autorizo este envío individual al destinatario revisado.':'Confirmo que la reserva expiró y se debe conciliar sin reenviar.'}</label><button type="button" disabled={!confirmed||busy} onClick={()=>void run()}>{busy?'Procesando…':action==='send'?'Enviar por WhatsApp Cloud':'Conciliar reserva expirada'}</button>{note&&<p role="status">{note}</p>}</div>
}
