'use client'
import {useState,useRef,type FormEvent} from 'react'
import {useRouter} from 'next/navigation'
import Link from 'next/link'
import {NexusButton,NexusField} from '../design/primitives'
import {PasswordField} from './password-field'
type Result={ok:boolean;message:string;revoked?:boolean}
async function submitAccount(p:Record<string,string>):Promise<Result>{
 try{const response=await fetch('/api/account',{method:'POST',headers:{'Content-Type':'application/json'},cache:'no-store',credentials:'same-origin',body:JSON.stringify(p)});const result=await response.json();return {ok:response.ok&&result.ok===true,message:typeof result.message==='string'?result.message:'Resultado no confirmado.',revoked:result.revoked===true}}catch{return {ok:false,message:'No se pudo confirmar el resultado. Verifica la conexión.'}}
}
const read=(f:FormData,k:string)=>String(f.get(k)??'')
function validate(p:string,repeat:string){if(p!==repeat)return 'Las contraseñas no coinciden.';if(Array.from(p).length<12||new TextEncoder().encode(p).length>72||p.includes('\u0000'))return 'Utiliza al menos 12 caracteres y hasta 72 bytes.';return ''}
function Notice({notice}:{notice:Result|null}){return notice?<div role={notice.ok?'status':'alert'} className={'nx-auth-notice nx-auth-notice--'+(notice.ok?'success':'danger')}>{notice.message}</div>:null}
export function RecoveryForm(){
 const [email,setEmail]=useState(''),[stage,setStage]=useState<'request'|'code'|'done'>('request'),[busy,setBusy]=useState(false),[notice,setNotice]=useState<Result|null>(null),lock=useRef(false)
 async function send(e:FormEvent<HTMLFormElement>){
  e.preventDefault();if(lock.current)return;lock.current=true;setBusy(true);setNotice(null)
  try{const data=new FormData(e.currentTarget)
   if(stage==='request'){const r=await submitAccount({action:'request',email:email.trim()});setNotice(r);if(r.ok)setStage('code')}
   else{const password=read(data,'password'),error=validate(password,read(data,'repeat'));if(error){setNotice({ok:false,message:error});return}
    const r=await submitAccount({action:'recover',email:email.trim(),code:read(data,'code').trim(),password});setNotice(r);if(r.ok)setStage('done')}
  }finally{lock.current=false;setBusy(false)}
 }
 const index=stage==='request'?0:stage==='code'?1:2
 return <div><ol className="nx-auth-progress" aria-label="Etapas de recuperación">{['Correo','Código y clave','Confirmación'].map((s,i)=><li key={s} aria-current={i===index?'step':undefined} data-complete={i<index}>{String(i+1).padStart(2,'0')} · {s}</li>)}</ol>{stage!=='done'&&<form onSubmit={send} className="nx-auth-form"><fieldset disabled={busy}><NexusField id="recovery-email" label="Correo electrónico" type="email" value={email} onChange={e=>setEmail(e.target.value)} readOnly={stage==='code'} required maxLength={254} autoComplete="email"/>{stage==='code'&&<><NexusField id="recovery-code" label="Código recibido" name="code" required inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} placeholder="000000" hint="Utiliza el código más reciente."/><PasswordField id="recovery-password" label="Nueva contraseña" name="password" required autoComplete="new-password" minLength={12} maxLength={72} hint="Al menos 12 caracteres y hasta 72 bytes."/><PasswordField id="recovery-repeat" label="Repite la nueva contraseña" name="repeat" required autoComplete="new-password" minLength={12} maxLength={72}/></>}<NexusButton type="submit" busy={busy} className="nx-auth-submit">{busy?'Procesando…':stage==='request'?'Solicitar código':'Cambiar contraseña'}</NexusButton></fieldset></form>}{stage==='code'&&<NexusButton variant="secondary" className="nx-auth-secondary" disabled={busy} onClick={()=>{setStage('request');setNotice(null)}}>Volver / solicitar otro código</NexusButton>}<Notice notice={notice}/>{stage==='done'&&<div className="nx-auth-links"><Link href="/">Iniciar sesión con la nueva contraseña ↗</Link></div>}</div>
}
export function PasswordForm(){
 const router=useRouter(),[busy,setBusy]=useState(false),[notice,setNotice]=useState<Result|null>(null),lock=useRef(false)
 async function send(e:FormEvent<HTMLFormElement>){e.preventDefault();if(lock.current)return;const form=e.currentTarget,f=new FormData(form),password=read(f,'password'),error=validate(password,read(f,'repeat'));if(error){setNotice({ok:false,message:error});return}
 lock.current=true;setBusy(true);setNotice(null);try{const r=await submitAccount({action:'change',current:read(f,'current'),password});setNotice(r);if(r.ok){form.reset();if(r.revoked)router.replace('/?security=changed')}}finally{lock.current=false;setBusy(false)}}
 return <form onSubmit={send}><fieldset disabled={busy}><PasswordField id="change-current" label="Contraseña actual" name="current" autoComplete="current-password" required maxLength={1024}/><PasswordField id="change-password" label="Nueva contraseña" name="password" autoComplete="new-password" required minLength={12} maxLength={72} hint="Al menos 12 caracteres y hasta 72 bytes."/><PasswordField id="change-repeat" label="Confirmación" name="repeat" autoComplete="new-password" required minLength={12} maxLength={72}/><label className="confirm"><input type="checkbox" required/>Entiendo que se cerrarán las sesiones de todos los dispositivos si el cambio se confirma.</label><NexusButton type="submit" busy={busy}>{busy?'Procesando…':'Cambiar contraseña'}</NexusButton></fieldset><Notice notice={notice}/></form>
}
export function SessionActions(){
 const router=useRouter(),[busy,setBusy]=useState(false),[notice,setNotice]=useState<Result|null>(null),lock=useRef(false)
 async function revoke(scope:'others'|'global'){if(lock.current||!window.confirm(scope==='global'?'¿Cerrar todas las sesiones, incluida esta?':'¿Cerrar las sesiones de los demás dispositivos?'))return;lock.current=true;setBusy(true);setNotice(null)
 try{const r=await submitAccount({action:scope});setNotice(r);if(r.ok){if(scope==='global')router.replace('/?security=signedout');else router.refresh()}}finally{lock.current=false;setBusy(false)}}
 return <div><div className="op-buttons"><NexusButton variant="secondary" disabled={busy} onClick={()=>void revoke('others')}>Cerrar otras sesiones</NexusButton><NexusButton variant="danger" disabled={busy} onClick={()=>void revoke('global')}>Cerrar todas las sesiones</NexusButton></div><Notice notice={notice}/></div>
}
