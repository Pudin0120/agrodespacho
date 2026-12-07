'use client'
import {useState,useRef} from 'react'
import {NexusButton,NexusStatus} from '../design/primitives'
import {PasswordField} from './password-field'
import {useRouter} from 'next/navigation'
type Factor={id:string;friendly_name?:string|null;status:string;factor_type:string}
export function MfaSettings({factors,level}:{factors:Factor[];level:string}){
 const router=useRouter(),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[secret,setSecret]=useState<{factorId:string;secret:string}|null>(null),[password,setPassword]=useState(''),[code,setCode]=useState(''),[factorId,setFactorId]=useState(''),[ok,setOk]=useState(false)
 const lock=useRef(false)
 async function send(action:string,id?:string){
  if(lock.current)return;lock.current=true;setBusy(true);setMessage('');setOk(false)
  try{
   const body=action==='enroll'?{action,password}:action==='verify'?{action,factorId:id,code}:{action,factorId:id}
   setPassword('');setCode('')
   const r=await fetch('/api/account/mfa',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),cache:'no-store',credentials:'same-origin'})
   const d=await r.json()
   if(!r.ok||!d.ok){setMessage(d.message??'No se confirmó la operación.');router.refresh();return}
   if(action==='enroll'){setSecret({factorId:d.factorId,secret:d.secret});setFactorId(d.factorId);setMessage('Agrega la clave en tu autenticador y confirma el código.');setOk(true);router.refresh()}
   else{setSecret(null);setFactorId('');setOk(true);setMessage(action==='verify'?'Segundo factor verificado para esta sesión.':'Configuración pendiente descartada.');router.refresh()}
  }catch{setMessage('No se confirmó la operación. Actualiza la pantalla antes de repetir.')}
  finally{lock.current=false;setBusy(false)}
 }
 const totp=factors.filter(f=>f.factor_type==='totp'),pending=totp.filter(f=>f.status==='unverified'),verified=factors.some(f=>f.status==='verified')
 return <section className="panel"><div className="module-heading"><h2>Autenticación multifactor (MFA)</h2><NexusStatus tone={level==='aal2'?'success':'warning'}>{level==='aal2'?'Sesión verificada':'Segundo factor pendiente'}</NexusStatus></div><p>Sesión actual: {level==='aal2'?'Segundo factor verificado':'Segundo factor no verificado'}. Requerido para aceptar documentos electrónicos internos. No sustituye el control de permisos de las demás operaciones.</p>
 {(!verified||level==='aal2')&&!pending.length&&!secret&&<form onSubmit={e=>{e.preventDefault();void send('enroll')}} className="operation-form"><PasswordField id="mfa-password" label="Contraseña actual" autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)} required maxLength={1024}/><NexusButton type="submit" busy={busy}>Configurar autenticador TOTP</NexusButton></form>}
 {secret&&<div className="nx-account-secret"><p>En tu aplicación autenticadora añade una cuenta de tipo TOTP, con seis dígitos y período de 30 segundos, utilizando esta clave manual. No compartas la clave ni la guardes en capturas.</p><code>{secret.secret}</code><p><button type="button" className="secondary" disabled={busy} onClick={()=>setSecret(null)}>Ocultar clave</button></p></div>}
 {(totp.length||secret)&&<form className="operation-form" onSubmit={e=>{e.preventDefault();void send('verify',factorId)}}><label>Autenticador<select required value={factorId} onChange={e=>setFactorId(e.target.value)}><option value="">Seleccionar</option>{totp.map(f=><option key={f.id} value={f.id}>{f.friendly_name??f.id.slice(0,8)} · {f.status==='verified'?'Verificado':'Pendiente'}</option>)}{secret&&!totp.some(f=>f.id===secret.factorId)&&<option value={secret.factorId}>Nuevo autenticador</option>}</select></label><label>Código de seis dígitos<input value={code} onChange={e=>setCode(e.target.value)} inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required/></label><NexusButton type="submit" busy={busy} disabled={!factorId}>Verificar segundo factor</NexusButton></form>}
 {pending.map(f=><p key={f.id}><button type="button" className="secondary" disabled={busy} onClick={()=>void send('discard',f.id)}>Descartar configuración pendiente {f.friendly_name??f.id.slice(0,8)}</button></p>)}
 <p className="muted">No se permite retirar factores verificados desde esta pantalla. Conserva acceso seguro a tu autenticador. La aplicación no guarda la clave de configuración en el almacenamiento local.</p>{message&&<p role={ok?'status':'alert'}>{message}</p>}</section>
}
