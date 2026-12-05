'use client'
import {useRef,useState} from 'react'
import {useRouter} from 'next/navigation'
import {runSimulationBatch,type BatchItem,type BatchOutcome} from './batch-actions'
type Candidate=BatchItem&{reference:string;state:string}
const labels:Record<string,string>={simulated_accepted:'Aceptado en ensayo',simulated_rejected:'Rechazado en ensayo',retry_wait:'Espera de reintento',needs_reconciliation:'Pendiente de conciliación',exhausted:'Intentos agotados',skipped:'Omitido',not_available:'No disponible',state_changed:'El estado cambió',integrity_failed:'Error de integridad',route_invalidated:'Vinculación invalidada'}
export function SimulationBatch({org,candidates}:{org:string;candidates:Candidate[]}){
 const router=useRouter(),lock=useRef(false),pending=useRef<{key:string;items:BatchItem[];names:Record<string,string>}|null>(null)
 const [selected,setSelected]=useState<string[]>([]),[busy,setBusy]=useState(false),[uncertain,setUncertain]=useState(false),[confirm,setConfirm]=useState(false),[message,setMessage]=useState(''),[outcomes,setOutcomes]=useState<(BatchOutcome&{reference:string})[]>([])
 const available=candidates.filter(c=>selected.includes(c.id))
 async function send(){
  if(lock.current||!pending.current)return
  const request=pending.current;lock.current=true;setBusy(true);setMessage('')
  try{
   const result=await runSimulationBatch(org,request.key,request.items)
   if(result.ok){setOutcomes(result.results.map(r=>({...r,reference:request.names[r.id]??r.id})));pending.current=null;setSelected([]);setConfirm(false);setUncertain(false);setMessage('Resultado del lote confirmado.');router.refresh()}
   else{setMessage(result.message);setUncertain(result.retryable);if(!result.retryable){pending.current=null;setConfirm(false);router.refresh()}}
  }catch{setUncertain(true);setMessage('Resultado incierto. Reintenta exactamente el mismo lote.')}
  finally{lock.current=false;setBusy(false)}
 }
 function start(){if(lock.current||pending.current||!confirm||available.length===0||available.length>20)return;pending.current={key:crypto.randomUUID(),items:available.map(({id,attempt_count})=>({id,attempt_count})),names:Object.fromEntries(available.map(c=>[c.id,c.reference]))};setOutcomes([]);void send()}
 if(!candidates.length&&!outcomes.length&&!uncertain&&!busy)return null
 return <section className="panel"><h2>Ejecución agrupada</h2><p>Selecciona hasta 20 ensayos listos o reintentos disponibles de esta página. No se transmiten documentos externos ni se concilian automáticamente resultados inciertos.</p>
 <fieldset disabled={busy||uncertain}>
 <div className="op-buttons"><button type="button" className="secondary" disabled={!candidates.length} onClick={()=>{setSelected(candidates.slice(0,20).map(c=>c.id));setConfirm(false)}}>Seleccionar primeros 20</button><button type="button" className="secondary" onClick={()=>{setSelected([]);setConfirm(false)}}>Limpiar</button><span>{available.length}/20 seleccionados</span></div>
 {candidates.map(c=><label className="confirm" key={c.id}><input type="checkbox" checked={selected.includes(c.id)} disabled={!selected.includes(c.id)&&available.length>=20} onChange={e=>{setSelected(s=>e.target.checked?[...s,c.id]:s.filter(id=>id!==c.id));setConfirm(false)}}/>{c.reference} · {c.state==='retry_due'?'Reintento disponible':'Listo'} · {c.attempt_count}/3 intentos</label>)}
 <label className="confirm"><input type="checkbox" checked={confirm} onChange={e=>setConfirm(e.target.checked)}/>Confirmo la ejecución local de los ensayos seleccionados, sin validez fiscal.</label>
 <button type="button" disabled={!confirm||!available.length||available.length>20} onClick={start}>{busy?'Ejecutando…':'Ejecutar lote'}</button>
 </fieldset>
 {uncertain&&<button type="button" disabled={busy} onClick={()=>void send()}>Reintentar mismo lote</button>}
 {message&&<p role={uncertain?'alert':'status'}>{message}</p>}
 {!!outcomes.length&&<><p>{outcomes.filter(r=>r.status!=='skipped').length} ejecutados · {outcomes.filter(r=>r.status==='skipped').length} omitidos</p><div className="table-wrap"><table><thead><tr><th>Documento</th><th>Resultado</th><th>Detalle</th></tr></thead><tbody>{outcomes.map(r=><tr key={r.id}><td>{r.reference}</td><td>{labels[r.status]??r.status}</td><td>{r.code?(labels[r.code]??r.code):r.attempt_count!==undefined?r.attempt_count+'/3':'—'}</td></tr>)}</tbody></table></div></>}
 </section>
}
