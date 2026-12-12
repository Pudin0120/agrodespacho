'use client'
import {useState,useRef,useEffect,type FormEvent} from 'react'
import {useRouter} from 'next/navigation'
import {NexusButton,NexusField} from '../design/primitives'
import {PasswordField} from './password-field'
type Result={ok:boolean;message:string;revoked?:boolean}
async function submitAccount(p:Record<string,string>):Promise<Result>{
 try{const response=await fetch('/api/account',{method:'POST',headers:{'Content-Type':'application/json'},cache:'no-store',credentials:'same-origin',body:JSON.stringify(p)});const result=await response.json();return {ok:response.ok&&result.ok===true,message:typeof result.message==='string'?result.message:'Resultado no confirmado.',revoked:result.revoked===true}}catch{return {ok:false,message:'No se pudo confirmar el resultado. Verifica la conexión.'}}
}
const read=(f:FormData,k:string)=>String(f.get(k)??'')
function validate(p:string,repeat:string){if(p!==repeat)return 'Las contraseñas no coinciden.';if(Array.from(p).length<12||new TextEncoder().encode(p).length>72||p.includes('\u0000'))return 'Utiliza al menos 12 caracteres y hasta 72 bytes.';return ''}
function Notice({notice}:{notice:Result|null}){return notice?<div role={notice.ok?'status':'alert'} className={'nx-auth-notice nx-auth-notice--'+(notice.ok?'success':'danger')}>{notice.message}</div>:null}
type RecoveryLink={access_token:string;refresh_token:string}|{token_hash:string}
export function RecoveryForm(){
 const [email,setEmail]=useState(''),[stage,setStage]=useState<'request'|'code'|'link'|'done'>('request'),[busy,setBusy]=useState(false),[notice,setNotice]=useState<Result|null>(null),lock=useRef(false),link=useRef<RecoveryLink|null>(null)
 useEffect(()=>{
  function inspect(){
  const hash=new URLSearchParams(window.location.hash.slice(1)),query=new URLSearchParams(window.location.search)
  const params=hash.get('type')==='recovery'||hash.has('error_code')?hash:query
  const type=params.get('type'),token=params.get('token_hash')
  if(type==='recovery'||params.has('error_code')){
   link.current=null;setStage('request');setNotice(null)
   const access=hash.get('access_token'),refresh=hash.get('refresh_token')
   // Keep credentials only in component memory; remove them from the visible URL and history.
   for(const key of ['type','token_hash','access_token','refresh_token','error','error_code','error_description','code'])query.delete(key)
   window.history.replaceState(window.history.state,'',window.location.pathname+(query.size?'?'+query.toString():''))
   if(type==='recovery'&&token&&/^[A-Za-z0-9_-]{16,1024}$/.test(token)){link.current={token_hash:token};setStage('link')}
   else if(hash.get('type')==='recovery'&&access&&refresh){link.current={access_token:access,refresh_token:refresh};setStage('link')}
   else setNotice({ok:false,message:'El enlace no es válido o ha vencido. Solicita otro.'})
  }
  }
  inspect()
  window.addEventListener('hashchange',inspect)
  return ()=>window.removeEventListener('hashchange',inspect)
 },[])
 async function send(e:FormEvent<HTMLFormElement>){
  e.preventDefault();if(lock.current)return;lock.current=true;setBusy(true);setNotice(null)
  try{const data=new FormData(e.currentTarget)
   if(stage==='request'){const r=await submitAccount({action:'request',email:email.trim()});setNotice(r);if(r.ok)setStage('code')}
   else{const password=read(data,'password'),error=validate(password,read(data,'repeat'));if(error){setNotice({ok:false,message:error});return}
    const credentials=link.current
    if(stage==='link'&&!credentials){setNotice({ok:false,message:'El enlace ya no está disponible. Solicita otro.'});return}
    const r=stage==='link'&&credentials?await submitAccount({action:'token_hash' in credentials?'recover_token':'recover_link',...credentials,password}):await submitAccount({action:'recover',email:email.trim(),code:read(data,'code').trim(),password});setNotice(r);if(r.ok){link.current=null;setStage('done')}}
  }finally{lock.current=false;setBusy(false)}
 }
 const index=stage==='request'?0:stage==='done'?2:1
 return <div><ol className="nx-auth-progress" aria-label="Etapas de recuperación">{['Correo','Nueva contraseña','Confirmación'].map((s,i)=><li key={s} aria-current={i===index?'step':undefined} data-complete={i<index}>{String(i+1).padStart(2,'0')} · {s}</li>)}</ol>{stage!=='done'&&<form method="post" onSubmit={send} className="nx-auth-form"><fieldset disabled={busy}>{stage!=='link'&&<NexusField id="recovery-email" label="Correo electrónico" type="email" value={email} onChange={e=>setEmail(e.target.value)} readOnly={stage==='code'} required maxLength={254} autoComplete="email"/>}{stage==='code'&&<NexusField id="recovery-code" label="Código recibido" name="code" required inputMode="numeric" autoComplete="one-time-code" pattern="(?:[0-9]{6}|[0-9]{8})" maxLength={8} placeholder="Código de correo" hint="Utiliza el código más reciente."/>}{(stage==='code'||stage==='link')&&<><PasswordField id="recovery-password" label="Nueva contraseña" name="password" required autoComplete="new-password" minLength={12} maxLength={72} hint="Al menos 12 caracteres y hasta 72 bytes."/><PasswordField id="recovery-repeat" label="Repite la nueva contraseña" name="repeat" required autoComplete="new-password" minLength={12} maxLength={72}/></>}<NexusButton type="submit" busy={busy} className="nx-auth-submit">{busy?'Procesando…':stage==='request'?'Enviar instrucciones':'Cambiar contraseña'}</NexusButton></fieldset></form>}{stage==='code'&&<p className="nx-auth-helper">Si recibiste un enlace, ábrelo en el navegador para cambiar tu contraseña. Solo usa este campo si recibiste un código de seis u ocho dígitos.</p>}{(stage==='code'||stage==='link')&&<NexusButton variant="secondary" className="nx-auth-secondary" disabled={busy} onClick={()=>{link.current=null;setStage('request');setNotice(null)}}>Volver / solicitar nuevas instrucciones</NexusButton>}<Notice notice={notice}/>{stage==='done'&&<div className="nx-auth-links"><a href="/">Iniciar sesión con la nueva contraseña ↗</a></div>}</div>
}
export function PasswordForm(){
 const router=useRouter(),[busy,setBusy]=useState(false),[notice,setNotice]=useState<Result|null>(null),lock=useRef(false)
 async function send(e:FormEvent<HTMLFormElement>){e.preventDefault();if(lock.current)return;const form=e.currentTarget,f=new FormData(form),password=read(f,'password'),error=validate(password,read(f,'repeat'));if(error){setNotice({ok:false,message:error});return}
 lock.current=true;setBusy(true);setNotice(null);try{const r=await submitAccount({action:'change',current:read(f,'current'),password});setNotice(r);if(r.ok){form.reset();if(r.revoked)router.replace('/?security=changed')}}finally{lock.current=false;setBusy(false)}}
 return <form method="post" onSubmit={send}><fieldset disabled={busy}><PasswordField id="change-current" label="Contraseña actual" name="current" autoComplete="current-password" required maxLength={1024}/><PasswordField id="change-password" label="Nueva contraseña" name="password" autoComplete="new-password" required minLength={12} maxLength={72} hint="Al menos 12 caracteres y hasta 72 bytes."/><PasswordField id="change-repeat" label="Confirmación" name="repeat" autoComplete="new-password" required minLength={12} maxLength={72}/><label className="confirm"><input type="checkbox" required/>Entiendo que se cerrarán las sesiones de todos los dispositivos si el cambio se confirma.</label><NexusButton type="submit" busy={busy}>{busy?'Procesando…':'Cambiar contraseña'}</NexusButton></fieldset><Notice notice={notice}/></form>
}
export function SessionActions(){
 const router=useRouter(),[busy,setBusy]=useState(false),[notice,setNotice]=useState<Result|null>(null),lock=useRef(false)
 async function revoke(scope:'others'|'global'){if(lock.current||!window.confirm(scope==='global'?'¿Cerrar todas las sesiones, incluida esta?':'¿Cerrar las sesiones de los demás dispositivos?'))return;lock.current=true;setBusy(true);setNotice(null)
 try{const r=await submitAccount({action:scope});setNotice(r);if(r.ok){if(scope==='global')router.replace('/?security=signedout');else router.refresh()}}finally{lock.current=false;setBusy(false)}}
 return <div><div className="op-buttons"><NexusButton variant="secondary" disabled={busy} onClick={()=>void revoke('others')}>Cerrar otras sesiones</NexusButton><NexusButton variant="danger" disabled={busy} onClick={()=>void revoke('global')}>Cerrar todas las sesiones</NexusButton></div><Notice notice={notice}/></div>
}
