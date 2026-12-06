'use client'
import {useRef,useState,type FormEvent} from 'react'
import {useRouter} from 'next/navigation'
import {expiryRequired} from './catalog'
export type Target={value:string;label:string}
export type Previous={id:string;target_id:string;label:string}
export function EvidenceUpload({org,category,targets,previous,today,configured,initialTarget=''}:{org:string;category:string;targets:Target[];previous:Previous[];today:string;configured:boolean;initialTarget?:string}){
 const router=useRouter(),formRef=useRef<HTMLFormElement>(null),attempt=useRef<FormData|null>(null),busy=useRef(false)
 const [target,setTarget]=useState(targets.some(t=>t.value===initialTarget)?initialTarget:''),[pending,setPending]=useState(false),[retained,setRetained]=useState(false),[message,setMessage]=useState(''),[ok,setOk]=useState(false)
 async function submit(e:FormEvent<HTMLFormElement>){
  e.preventDefault();if(busy.current)return
  if(!attempt.current){const data=new FormData(e.currentTarget);const file=data.get('file');if(!(file instanceof File)||file.size<1||file.size>5242880){setMessage('Selecciona un archivo de hasta 5 MB.');return}data.set('org',org);data.set('category',category);data.set('request_id',crypto.randomUUID());attempt.current=data}
  busy.current=true;setPending(true);setRetained(true);setMessage('');setOk(false)
  try{
   const res=await fetch('/api/evidence',{method:'POST',body:attempt.current,credentials:'same-origin'}),result=await res.json()
   if(res.ok&&result.ok){attempt.current=null;setRetained(false);setOk(true);setMessage('Archivo verificado y presentado para revisión.');formRef.current?.reset();setTarget(targets.some(t=>t.value===initialTarget)?initialTarget:'');router.refresh()}
   else setMessage(result.message??'No se confirmó la operación. Reintenta.')
  }catch{setMessage('No se confirmó la carga. Reintenta exactamente la misma solicitud.')}
  finally{busy.current=false;setPending(false)}
 }
 return <form ref={formRef} onSubmit={submit}><fieldset disabled={pending||retained||!configured} style={{border:0,padding:0,minWidth:0}}><div className="op-grid"><label>Expediente<select name="target_id" value={target} onChange={e=>setTarget(e.target.value)} required><option value="">Seleccionar</option>{targets.map(t=><option key={t.value} value={t.value}>{t.label}</option>)}</select></label><label>Reemplazar versión anterior (opcional)<select name="previous_id" key={target} defaultValue=""><option value="">Nueva evidencia independiente</option>{previous.filter(p=>p.target_id===target).map(p=><option key={p.id} value={p.id}>{p.label}</option>)}</select></label><label>Archivo o fotografía<input name="file" type="file" accept="image/jpeg,image/png,image/webp,application/pdf" required/></label><label>Fecha de captura<input name="captured_on" type="date" max={today} defaultValue={today} required/></label><label>Vencimiento<input name="expires_on" type="date" required={expiryRequired(category)}/></label><label>Finalidad del tratamiento<input name="purpose" minLength={3} maxLength={500} required/></label></div><label className="confirm"><input type="checkbox" required/>Confirmo que el archivo es necesario para la operación y que su tratamiento está autorizado.</label></fieldset>
 <div className="op-buttons"><button disabled={pending||!configured||(!retained&&!target)}>{pending?'Verificando…':retained?'Reintentar misma carga':'Cargar y verificar archivo'}</button>{retained&&<button type="button" className="secondary" disabled={pending} onClick={()=>{attempt.current=null;setRetained(false);setMessage('Intento descartado. Si se creó una reserva, podrá abandonarse desde el historial.')}}>Descartar intento</button>}</div>
 {!configured&&<p className="error">El verificador seguro todavía no está configurado en el servidor.</p>}{message&&<p role="status" className={ok?'success':'error'}>{message}</p>}<p className="muted">JPEG, PNG, WebP o PDF hasta 5 MB. Conserva el original hasta confirmar la carga. No se utiliza reconocimiento automático ni se comparten archivos con servicios externos.</p></form>
}
