'use client'
import {useRef,useState} from 'react'
import {checkFiscalGateway} from './gateway-actions'
import type {GatewayProbe} from '../../../lib/fiscal-gateway'
const labels:Record<GatewayProbe['state'],string>={reachable:'Contrato de conectividad verificado',not_configured:'No configurado',authentication_failed:'Autenticación rechazada',rate_limited:'Límite del servicio remoto',remote_unavailable:'Servicio remoto no disponible',contract_mismatch:'Respuesta incompatible con el contrato',unexpected_response:'Respuesta inesperada',uncertain:'Resultado incierto'}
export function GatewayProbeControl({org,id,revision}:{org:string;id:string;revision:number}){
 const busyRef=useRef(false),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[failed,setFailed]=useState(false)
 async function run(){
  if(busyRef.current)return
  busyRef.current=true;setBusy(true);setMessage('')
  try{const r=await checkFiscalGateway(org,id,revision);if(r.ok){setFailed(r.probe.state!=='reachable');setMessage(labels[r.probe.state]+' · '+r.probe.elapsed_ms+' ms')}else{setFailed(true);setMessage(r.message)}}catch{setFailed(true);setMessage('Resultado no confirmado.')}finally{busyRef.current=false;setBusy(false)}
 }
 return <div className="operation-form"><p>La comprobación solo envía un desafío aleatorio al servicio configurado. No envía documentos, no verifica habilitación DIAN ni activa la emisión.</p><button type="button" disabled={busy} onClick={()=>void run()}>{busy?'Comprobando…':'Comprobar conectividad sandbox'}</button>{message&&<p role={failed?'alert':'status'}>{message}</p>}</div>
}
