'use client'
import {useRef,useState,type FormEvent} from 'react'
import {useRouter} from 'next/navigation'
import Link from 'next/link'
import {NexusButton} from '../design/primitives'
import {provisionCompany} from './provision-actions'
export function ProvisionForm(){
 const router=useRouter(),lock=useRef(false),pending=useRef<{key:string;p:{name:string;branch_name:string;municipality:string;address:string}}|null>(null)
 const [busy,setBusy]=useState(false),[uncertain,setUncertain]=useState(false),[message,setMessage]=useState(''),[confirmed,setConfirmed]=useState<string|null>(null)
 async function send(){if(lock.current||!pending.current)return;lock.current=true;setBusy(true);setMessage('')
 try{const r=await provisionCompany(pending.current.key,pending.current.p);if(r.ok){pending.current=null;setUncertain(false);setConfirmed(r.id);try{router.replace('/admin/setup?'+new URLSearchParams({org:r.id}));router.refresh()}catch{setMessage('Empresa creada. Abre la puesta en marcha para continuar.')}}else{setMessage(r.message);setUncertain(r.retryable);if(!r.retryable)pending.current=null}}catch{setMessage('Resultado incierto. Conserva la misma solicitud.');setUncertain(true)}finally{lock.current=false;setBusy(false)}}
 function submit(e:FormEvent<HTMLFormElement>){e.preventDefault();if(lock.current||uncertain||confirmed)return;const f=new FormData(e.currentTarget),v=(k:string)=>String(f.get(k)??'').trim();pending.current={key:crypto.randomUUID(),p:{name:v('name'),branch_name:v('branch_name'),municipality:v('municipality'),address:v('address')}};void send()}
 if(confirmed)return <section className="nx-command-feedback" data-state="confirmed" role="status"><strong>Empresa creada y confirmada</strong><p>{message||"Continúa con la puesta en marcha."}</p><Link href={'/admin/setup?'+new URLSearchParams({org:confirmed})}>Abrir puesta en marcha →</Link></section>
 return <form className="operation-form nx-command-form" aria-busy={busy} onSubmit={submit}><fieldset disabled={busy||uncertain}><label>Nombre de empresa<input name="name" required minLength={2} maxLength={180}/></label><label>Nombre de sede inicial<input name="branch_name" required minLength={2} maxLength={180}/></label><label>Municipio<input name="municipality" required minLength={2} maxLength={120}/></label><label>Dirección (opcional)<input name="address" maxLength={250}/></label><p>País Colombia · COP · America/Bogota. Se creará una empresa vacía y tu cuenta será propietaria.</p><label className="confirm"><input type="checkbox" required/>Confirmo la creación de esta empresa.</label><NexusButton type="submit" busy={busy}>{busy?'Procesando…':'Crear empresa y sede'}</NexusButton></fieldset>{uncertain&&<button type="button" disabled={busy} onClick={()=>void send()}>Reintentar misma solicitud</button>}{message&&<p role="alert">{message}</p>}</form>
}
