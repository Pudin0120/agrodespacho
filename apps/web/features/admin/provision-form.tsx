'use client'
import {useRef,useState,type FormEvent} from 'react'
import {useRouter} from 'next/navigation'
import {provisionCompany} from './provision-actions'
export function ProvisionForm(){
 const router=useRouter(),lock=useRef(false),pending=useRef<{key:string;p:{name:string;branch_name:string;municipality:string;address:string}}|null>(null)
 const [busy,setBusy]=useState(false),[uncertain,setUncertain]=useState(false),[message,setMessage]=useState('')
 async function send(){if(lock.current||!pending.current)return;lock.current=true;setBusy(true);setMessage('')
 try{const r=await provisionCompany(pending.current.key,pending.current.p);if(r.ok){pending.current=null;router.replace('/admin/setup?'+new URLSearchParams({org:r.id}));router.refresh()}else{setMessage(r.message);setUncertain(r.retryable);if(!r.retryable)pending.current=null}}catch{setMessage('Resultado incierto. Conserva la misma solicitud.');setUncertain(true)}finally{lock.current=false;setBusy(false)}}
 function submit(e:FormEvent<HTMLFormElement>){e.preventDefault();if(lock.current||uncertain)return;const f=new FormData(e.currentTarget),v=(k:string)=>String(f.get(k)??'').trim();pending.current={key:crypto.randomUUID(),p:{name:v('name'),branch_name:v('branch_name'),municipality:v('municipality'),address:v('address')}};void send()}
 return <form className="operation-form" onSubmit={submit}><fieldset disabled={busy||uncertain}><label>Nombre de empresa<input name="name" required minLength={2} maxLength={180}/></label><label>Nombre de sede inicial<input name="branch_name" required minLength={2} maxLength={180}/></label><label>Municipio<input name="municipality" required minLength={2} maxLength={120}/></label><label>Dirección (opcional)<input name="address" maxLength={250}/></label><p>País Colombia · COP · America/Bogota. Se creará una empresa vacía y tu cuenta será propietaria.</p><label className="confirm"><input type="checkbox" required/>Confirmo la creación de esta empresa.</label><button>{busy?'Procesando…':'Crear empresa y sede'}</button></fieldset>{uncertain&&<button type="button" disabled={busy} onClick={()=>void send()}>Reintentar misma solicitud</button>}{message&&<p role="alert">{message}</p>}</form>
}
