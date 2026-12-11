'use client'
import {useId,useMemo,useRef,useState,type FormEvent} from 'react'
import {useRouter} from 'next/navigation'
import {NexusButton,NexusStatus} from '../design/primitives'
import {expiryRequired} from './catalog'
export type Target={value:string;label:string}
export type Previous={id:string;target_id:string;label:string}
const types=['image/jpeg','image/png','image/webp','application/pdf']
const maxBytes=5*1024*1024
const normalize=(s:string)=>s.normalize('NFD').replace(/\p{Diacritic}/gu,'').toLocaleLowerCase('es-CO')
const format=new Intl.NumberFormat('es-CO',{maximumFractionDigits:1})
function fileError(file:File|null){
 if(!file||file.size<1)return 'Selecciona un archivo no vacío.'
 if(file.size>maxBytes)return 'El archivo supera el límite de 5 MB.'
 if(!types.includes(file.type))return 'Selecciona un archivo JPEG, PNG, WebP o PDF.'
 return ''
}
export function EvidenceUpload({org,category,targets,previous,today,configured,initialTarget=''}:{org:string;category:string;targets:Target[];previous:Previous[];today:string;configured:boolean;initialTarget?:string}){
 const id=useId(),router=useRouter(),formRef=useRef<HTMLFormElement>(null),attempt=useRef<FormData|null>(null),busy=useRef(false)
 const initial=targets.some(t=>t.value===initialTarget)?initialTarget:''
 const [target,setTarget]=useState(initial),[query,setQuery]=useState(''),[file,setFile]=useState<File|null>(null),[capture,setCapture]=useState(false),[pending,setPending]=useState(false),[retained,setRetained]=useState(false),[message,setMessage]=useState(''),[ok,setOk]=useState(false),[captured,setCaptured]=useState(today),[expires,setExpires]=useState(''),[confirmedId,setConfirmedId]=useState('')
 const matched=useMemo(()=>targets.filter(t=>normalize(t.label+' '+t.value).includes(normalize(query.trim()))),[targets,query])
 const visible=matched.some(t=>t.value===target)?matched:[...targets.filter(t=>t.value===target),...matched]
 const versions=previous.filter(p=>p.target_id===target)
 const problem=file?fileError(file):''
 const selected=targets.find(t=>t.value===target),datesValid=!!captured&&captured<=today&&(!expiryRequired(category)||!!expires)&&(!expires||expires>=captured)
 async function submit(e:FormEvent<HTMLFormElement>){
  e.preventDefault();if(busy.current||!configured)return
  if(!attempt.current){
   if(!datesValid){setMessage('Comprueba las fechas de captura y vencimiento.');setOk(false);return}
   if(!selected){setOk(false);setMessage('Selecciona un expediente disponible.');return}
   const data=new FormData(e.currentTarget),chosen=data.get('file')
   const invalid=fileError(chosen instanceof File?chosen:null)
   if(invalid){setOk(false);setMessage(invalid);return}
   if(!globalThis.crypto?.randomUUID){setOk(false);setMessage('La carga segura requiere un contexto HTTPS compatible.');return}
   data.set('org',org);data.set('category',category);data.set('request_id',crypto.randomUUID());attempt.current=data
  }
  busy.current=true;setPending(true);setRetained(true);setMessage('');setOk(false)
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),90000)
  try{
   const res=await fetch('/api/evidence',{method:'POST',body:attempt.current,credentials:'same-origin',cache:'no-store',redirect:'error',signal:controller.signal}),result=await res.json()
   if(res.ok&&result.ok&&typeof result.id==='string'){
    attempt.current=null;setRetained(false);setOk(true);setMessage('Archivo recibido y verificado. Consulta su estado de revisión en el historial.');formRef.current?.reset();setTarget(initial);setQuery('');setFile(null);setCaptured(today);setExpires('');setConfirmedId(result.id);router.refresh()
   }else setMessage(typeof result.message==='string'?result.message:'No se confirmó la operación. Reintenta la misma solicitud.')
  }catch{setMessage('No se confirmó la carga. Conserva el archivo y reintenta exactamente la misma solicitud.')}
  finally{clearTimeout(timer);busy.current=false;setPending(false)}
 }
 return <form ref={formRef} onSubmit={submit} className="nx-evidence-upload" aria-label="Cargar evidencia privada">
  <fieldset disabled={pending||retained||!configured}>
   <div className="nx-evidence-stage"><span aria-hidden="true">01</span><div><h3>Seleccionar expediente</h3><p>El archivo quedará asociado exclusivamente a esta empresa y expediente.</p></div></div>
   <div className="op-grid">
    <label htmlFor={id+'-query'}>Buscar expediente<input id={id+'-query'} type="search" value={query} onChange={e=>setQuery(e.target.value)} maxLength={120} placeholder="Referencia, nombre o placa"/></label>
    <label htmlFor={id+'-target'}>Expediente<select id={id+'-target'} name="target_id" value={target} onChange={e=>setTarget(e.target.value)} required><option value="">Seleccionar</option>{visible.map(t=><option key={t.value} value={t.value}>{t.label}</option>)}</select></label>
    <label>Reemplazar versión anterior (opcional)<select name="previous_id" key={target} defaultValue=""><option value="">Nueva evidencia independiente</option>{versions.map(p=><option key={p.id} value={p.id}>{p.label}</option>)}</select></label>
   </div><p className="muted" role="status">{matched.length} de {targets.length} expedientes cargados.{target&&!matched.some(t=>t.value===target)?' Se conserva el expediente seleccionado.':''}</p>
   <div className="nx-evidence-stage"><span aria-hidden="true">02</span><div><h3>Adjuntar original</h3><p>Hasta 5 MB. El servidor verifica el formato y la integridad.</p></div></div>
   <div className="nx-evidence-source" role="group" aria-label="Origen del archivo">
    <NexusButton variant="secondary" aria-pressed={!capture} onClick={()=>{if(capture){setCapture(false);setFile(null)}}}>Elegir archivo</NexusButton>
    <NexusButton variant="secondary" aria-pressed={capture} onClick={()=>{if(!capture){setCapture(true);setFile(null)}}}>Usar cámara</NexusButton>
   </div>
   <label htmlFor={id+'-file'}>{capture?'Capturar fotografía':'Archivo o fotografía'}<input key={String(capture)} id={id+'-file'} name="file" type="file" accept={capture?'image/jpeg,image/png,image/webp':types.join(',')} capture={capture?'environment':undefined} aria-describedby={id+'-file-info'} aria-invalid={Boolean(problem)||undefined} required onChange={e=>{setFile(e.target.files?.[0]??null);setOk(false);setMessage('')}}/></label>
   <div className="nx-evidence-file" id={id+'-file-info'} role="status">{file?<><strong>{file.name}</strong><span>{format.format(file.size/1024)} KB · {file.type==='application/pdf'?'PDF':file.type||'Formato desconocido'}</span>{problem&&<span className="error">{problem}</span>}</>:<span>Sin archivo seleccionado.</span>}</div>
   <div className="nx-evidence-stage"><span aria-hidden="true">03</span><div><h3>Datos de captura y autorización</h3><p>Los cambios de versión no eliminan el original.</p></div></div>
   <div className="op-grid"><label>Fecha de captura<input name="captured_on" type="date" max={today} value={captured} onChange={e=>setCaptured(e.target.value)} required/></label><label>Vencimiento {expiryRequired(category)?'(obligatorio)':'(opcional)'}<input name="expires_on" type="date" min={captured} value={expires} onChange={e=>setExpires(e.target.value)} required={expiryRequired(category)}/></label><label>Finalidad del tratamiento<input name="purpose" minLength={3} maxLength={500} required/></label></div>
   <label className="confirm"><input type="checkbox" required/>Confirmo que el archivo es necesario para la operación y que su tratamiento está autorizado.</label>
  </fieldset>
  {retained&&<div className="nx-evidence-retry"><NexusStatus tone="warning">{pending?'Verificación en curso':'Solicitud pendiente de confirmación'}</NexusStatus><p>Se conserva la misma solicitud y el archivo original durante esta sesión. No cierres esta pantalla hasta confirmar o revisar el expediente.</p></div>}
  <div className="op-buttons"><NexusButton type="submit" busy={pending} disabled={!configured||(!retained&&(!selected||!file||!!problem||!datesValid))}>{pending?'Verificando…':retained?'Reintentar misma carga':'Cargar y verificar archivo'}</NexusButton>{retained&&<NexusButton variant="secondary" disabled={pending} onClick={()=>{if(!window.confirm('¿Descartar la solicitud local? Revisa primero si el servidor recibió el archivo; descartar no elimina ninguna evidencia ni reserva del ERP.'))return;attempt.current=null;setRetained(false);setOk(false);setMessage('Intento descartado localmente. Revisa el historial antes de crear otra solicitud.')}}>Descartar intento</NexusButton>}</div>
  {!configured&&<p role="alert" className="error">El verificador seguro todavía no está configurado en el servidor.</p>}{!targets.length&&<p className="muted">No hay expedientes disponibles en esta consulta.</p>}{ok&&confirmedId&&<p><a href={'/evidence?'+new URLSearchParams({org,category,id:confirmedId})+'#evidence-detail'}>Consultar archivo recibido</a></p>}{message&&<p role={ok?'status':'alert'} className={ok?'success':'error'}>{message}</p>}
  <p className="muted">Conserva el original hasta confirmar la carga. No se utiliza reconocimiento automático durante este envío ni se comparten archivos con servicios externos.</p>
 </form>
}
