'use client'
import {useState,useRef,type FormEvent} from 'react'
import {useRouter} from 'next/navigation'
type Result={ok:boolean;message:string;revoked?:boolean}
async function submitAccount(p:Record<string,string>):Promise<Result>{
 try{const response=await fetch('/api/account',{method:'POST',headers:{'Content-Type':'application/json'},cache:'no-store',credentials:'same-origin',body:JSON.stringify(p)});const result=await response.json();return {ok:result.ok===true,message:typeof result.message==='string'?result.message:'Resultado no confirmado.',revoked:result.revoked===true}}catch{return {ok:false,message:'No se pudo confirmar el resultado. Verifica la conexión.'}}
}
const read=(f:FormData,k:string)=>String(f.get(k)??'')
function validate(p:string,repeat:string){if(p!==repeat)return 'Las contraseñas no coinciden.';if(Array.from(p).length<12||new TextEncoder().encode(p).length>72)return 'Utiliza al menos 12 caracteres y hasta 72 bytes.';return ''}
export function RecoveryForm(){
 const [email,setEmail]=useState(''),[stage,setStage]=useState<'request'|'code'|'done'>('request'),[busy,setBusy]=useState(false),[notice,setNotice]=useState(''),lock=useRef(false)
 async function send(e:FormEvent<HTMLFormElement>){
  e.preventDefault();if(lock.current)return;lock.current=true;setBusy(true);setNotice('')
  try{const data=new FormData(e.currentTarget)
   if(stage==='request'){const r=await submitAccount({action:'request',email:email.trim()});setNotice(r.message);if(r.ok)setStage('code')}
   else{const password=read(data,'password'),error=validate(password,read(data,'repeat'));if(error){setNotice(error);return}
    const r=await submitAccount({action:'recover',email:email.trim(),code:read(data,'code').trim(),password});setNotice(r.message);if(r.ok)setStage('done')}
  }finally{lock.current=false;setBusy(false)}
 }
 return <div>{stage!=='done'&&<form onSubmit={send}><fieldset disabled={busy}><label>Correo electrónico<input type="email" value={email} onChange={e=>setEmail(e.target.value)} readOnly={stage==='code'} required maxLength={254} autoComplete="email"/></label>{stage==='code'&&<><label>Código recibido<input name="code" required inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6}/></label><label>Nueva contraseña<input name="password" type="password" required autoComplete="new-password" minLength={12} maxLength={72}/></label><label>Repite la nueva contraseña<input name="repeat" type="password" required autoComplete="new-password" minLength={12} maxLength={72}/></label></>}<button>{busy?'Procesando…':stage==='request'?'Solicitar código':'Cambiar contraseña'}</button></fieldset></form>}{stage==='code'&&<button className="secondary" type="button" disabled={busy} onClick={()=>{setStage('request');setNotice('')}}>Volver / solicitar otro código</button>}{notice&&<p role="status">{notice}</p>}</div>
}
export function PasswordForm(){
 const router=useRouter(),[busy,setBusy]=useState(false),[notice,setNotice]=useState(''),lock=useRef(false)
 async function send(e:FormEvent<HTMLFormElement>){e.preventDefault();if(lock.current)return;const form=e.currentTarget,f=new FormData(form),password=read(f,'password'),error=validate(password,read(f,'repeat'));if(error){setNotice(error);return}
 lock.current=true;setBusy(true);try{const r=await submitAccount({action:'change',current:read(f,'current'),password});setNotice(r.message);if(r.ok){form.reset();if(r.revoked)router.replace('/?security=changed')}}finally{lock.current=false;setBusy(false)}}
 return <form onSubmit={send}><fieldset disabled={busy}><label>Contraseña actual<input name="current" type="password" autoComplete="current-password" required maxLength={1024}/></label><label>Nueva contraseña<input name="password" type="password" autoComplete="new-password" required minLength={12} maxLength={72}/></label><label>Confirmación<input name="repeat" type="password" autoComplete="new-password" required minLength={12} maxLength={72}/></label><label className="confirm"><input type="checkbox" required/>Entiendo que se cerrarán las sesiones de todos los dispositivos si el cambio se confirma.</label><button>{busy?'Procesando…':'Cambiar contraseña'}</button></fieldset>{notice&&<p role="status">{notice}</p>}</form>
}
export function SessionActions(){
 const router=useRouter(),[busy,setBusy]=useState(false),[notice,setNotice]=useState(''),lock=useRef(false)
 async function revoke(scope:'others'|'global'){if(lock.current||!window.confirm(scope==='global'?'¿Cerrar todas las sesiones, incluida esta?':'¿Cerrar las sesiones de los demás dispositivos?'))return;lock.current=true;setBusy(true)
 try{const r=await submitAccount({action:scope});setNotice(r.message);if(r.ok){if(scope==='global')router.replace('/?security=signedout');else router.refresh()}}finally{lock.current=false;setBusy(false)}}
 return <div><div className="op-buttons"><button type="button" disabled={busy} onClick={()=>void revoke('others')}>Cerrar otras sesiones</button><button type="button" className="secondary" disabled={busy} onClick={()=>void revoke('global')}>Cerrar todas las sesiones</button></div>{notice&&<p role="status">{notice}</p>}</div>
}
