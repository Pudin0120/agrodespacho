'use client'
import {useRef,useState} from 'react'
import {runFactusCheck} from './factus-actions'
import type {FactusCheck} from '../../../lib/factus-sandbox'
const labels:Record<FactusCheck['state'],string>={reachable:'Autenticación y consulta confirmadas',authentication_failed:'Credenciales rechazadas',rate_limited:'Límite de solicitudes',remote_unavailable:'Servicio remoto no disponible',contract_mismatch:'Respuesta incompatible',uncertain:'Resultado incierto'}
export function FactusCheckControl({org,id,revision}:{org:string;id:string;revision:number}){
 const lock=useRef(false),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[result,setResult]=useState<FactusCheck|null>(null)
 async function run(){
  if(lock.current)return
  lock.current=true;setBusy(true);setMessage('');setResult(null)
  try{const r=await runFactusCheck(org,id,revision);if(r.ok){setResult(r.check);setMessage(labels[r.check.state])}else setMessage(r.message)}catch{setMessage('Resultado no confirmado.')}finally{setBusy(false);lock.current=false}
 }
 return <div className="operation-form"><p>Consulta real de autenticación y rangos de numeración del sandbox de Factus. No se transmiten ventas, identificaciones de clientes ni documentos. No certifica habilitación DIAN.</p><button type="button" disabled={busy} onClick={()=>void run()}>{busy?'Consultando…':'Consultar rangos de pruebas'}</button>{message&&<p role="status">{message}</p>}{result?.state==='reachable'&&<><p>{result.range_count} rangos consultados · {result.eligible_count} disponibles según vigencia y consecutivo.</p><div className="table-wrap"><table><thead><tr><th>ID de rango</th><th>Prefijo</th><th>Tipo</th><th>Consecutivo</th><th>Vence</th><th>Estado</th></tr></thead><tbody>{result.ranges.map(r=><tr key={r.id}><td>{r.id}</td><td>{r.prefix}</td><td>{r.document}</td><td>{r.current} / {r.to}</td><td>{r.end_date}</td><td>{r.eligible?'Disponible':'No disponible'}</td></tr>)}</tbody></table></div></>}</div>
}
