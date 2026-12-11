'use client'
import {useRef,useState,type FormEvent,type ReactNode} from 'react'
import {useRouter} from 'next/navigation'
import {adminOperation,acceptInvitation} from './actions'
import {MutationForm} from '../../lib/mutation-form'
const read=(f:FormData,k:string)=>String(f.get(k)??'').trim()
import {roles,roleLabel} from './roles'
import {modulesForRole} from '../navigation/modules.mjs'
type Payload=Record<string,unknown>
function AdminForm({org,action,label,build,children,disabled=false,submitDisabled=false,onConfirmed}:{org:string;action:string;label:string;build:(f:FormData)=>Payload;children:ReactNode;disabled?:boolean;submitDisabled?:boolean;onConfirmed?:(id:string)=>void}){
 return <MutationForm org={org} action={action} label={label} build={build} disabled={disabled} submitDisabled={submitDisabled} onConfirmed={onConfirmed} execute={adminOperation}>{children}</MutationForm>
}
export function InviteForm({org,owner,capacity=25}:{org:string;owner:boolean;capacity?:number}){
 const router=useRouter(),pending=useRef<{req:string;p:Payload;token:string}|null>(null),inFlight=useRef(false)
 const [busy,setBusy]=useState(false),[uncertain,setUncertain]=useState(false),[notice,setNotice]=useState(''),[token,setToken]=useState('')
 const hex=(bytes:Uint8Array)=>Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('')
 async function submit(e?:FormEvent<HTMLFormElement>){
  e?.preventDefault();if(inFlight.current)return
  if(token||!pending.current&&capacity<=0)return
  const data=e?new FormData(e.currentTarget):null
  inFlight.current=true;setBusy(true);setNotice('')
  try{
   if(!pending.current){if(!data)return;const secret=hex(crypto.getRandomValues(new Uint8Array(32))),digest=hex(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(secret))))
    pending.current={req:crypto.randomUUID(),p:{email:read(data,'email'),role:read(data,'role'),token_digest:digest},token:secret}}
   const r=await adminOperation(org,pending.current.req,'invite.create',pending.current.p)
   if(r.ok){setToken(pending.current.token);pending.current=null;setUncertain(false);setNotice('Invitación registrada. Comparte el código solo con el destinatario.');router.refresh()}
   else{setNotice(r.message);setUncertain(r.retryable);if(!r.retryable)pending.current=null}
  }catch{setNotice('No se confirmó la operación. Reintenta sin cerrar esta pantalla.');setUncertain(Boolean(pending.current))}
  finally{inFlight.current=false;setBusy(false)}
 }
 return <div><form onSubmit={submit} className="operation-form"><fieldset disabled={busy||uncertain||Boolean(token)||capacity<=0}><div className="op-grid"><label>Correo de la cuenta invitada<input name="email" type="email" required maxLength={254}/></label><label>Rol<select name="role" required defaultValue="logistics">{roles.filter(([r])=>r!=='owner'&&(owner||r!=='admin')).map(([r,l])=><option key={r} value={r}>{l}</option>)}</select></label></div><label className="confirm"><input type="checkbox" required/>Confirmo el correo y el rol asignado. Compartiré el código por un canal privado.</label><button>Generar invitación</button></fieldset></form>{capacity<=0&&<p role="status">No hay cupos de invitaciones vigentes disponibles. Revisa las invitaciones pendientes.</p>}{uncertain&&<button type="button" disabled={busy} onClick={()=>void submit()}>Reintentar misma solicitud</button>}{notice&&<p role="status">{notice}</p>}{token&&<div className="panel"><p>Vigencia de 48 horas. El destinatario debe iniciar sesión con el correo confirmado y abrir /join. No se envía un correo automático. El código no podrá volver a consultarse desde el historial.</p><label>Código privado<input readOnly value={token} onFocus={e=>e.currentTarget.select()}/></label><button type="button" onClick={async()=>{try{await navigator.clipboard.writeText(token);setNotice('Código copiado.')}catch{setNotice('Selecciona y copia el código manualmente.')}}}>Copiar código</button> <button type="button" className="secondary" onClick={()=>{setToken('');setNotice('')}}>Cerrar código</button></div>}</div>
}
export type Member={user_id:string;email:string|null;role:string;active:boolean}
export function MemberForm({org,member,owner,lastOwner=false,capacity=25}:{org:string;member:Member;owner:boolean;lastOwner?:boolean;capacity?:number}){
 const [role,setRole]=useState(member.role),[active,setActive]=useState(member.active?'yes':'no'),[confirmed,setConfirmed]=useState(false)
 const changed=role!==member.role||(active==='yes')!==member.active,blocked=lastOwner&&(role!=='owner'||active!=='yes')||!member.active&&active==='yes'&&capacity<=0
 const before=new Map(modulesForRole(member.role).flatMap(g=>g.entries).map(e=>[e.path,e.label])),after=new Map(modulesForRole(role).flatMap(g=>g.entries).map(e=>[e.path,e.label]))
 const added=[...after].filter(([path])=>!before.has(path)),removed=[...before].filter(([path])=>!after.has(path))
 return <AdminForm org={org} action="member.change" label="Guardar vinculación" disabled={confirmed} submitDisabled={!changed||blocked} onConfirmed={()=>setConfirmed(true)} build={f=>({user_id:member.user_id,role:read(f,'role'),active:read(f,'active')==='yes'})}><div className="op-grid"><label>Rol<select name="role" value={role} onChange={e=>setRole(e.target.value)}>{roles.filter(([r])=>owner||!['owner','admin'].includes(r)).map(([r,l])=><option key={r} value={r}>{l}</option>)}</select></label><label>Estado<select name="active" value={active} onChange={e=>setActive(e.target.value)}><option value="yes">Activo</option><option value="no">Suspendido</option></select></label></div><p role="status">{roleLabel(member.role)} → {roleLabel(role)} · {member.active?'Activo':'Suspendido'} → {active==='yes'?'Activo':'Suspendido'}</p>{blocked&&<p role="alert">{lastOwner?'Debe conservarse al menos un propietario activo.':'No hay cupos de miembros activos disponibles.'}</p>}{changed&&<details><summary>Cambios orientativos del directorio ({added.length} incorporados, {removed.length} retirados)</summary>{added.map(([p,l])=><p key={p}>+ {l}</p>)}{removed.map(([p,l])=><p key={p}>− {l}</p>)}{active==='no'&&<p>La suspensión impide el acceso a esta empresa.</p>}</details>}<label className="confirm"><input type="checkbox" required/>Confirmo el cambio de permisos. La suspensión afecta esta empresa, no elimina la cuenta de autenticación. El servidor valida la autorización y los límites definitivos.</label></AdminForm>
}
export type Branch={id:string;name:string;municipality:string|null;address:string|null;active:boolean}
export function BranchForm({org,branch}:{org:string;branch?:Branch}){
 return <AdminForm org={org} action={branch?'branch.change':'branch.create'} label={branch?'Guardar sucursal':'Crear sucursal'} build={f=>({...(branch?{id:branch.id}:{}),name:read(f,'name'),municipality:read(f,'municipality')||null,address:read(f,'address')||null,active:read(f,'active')==='yes'})}><div className="op-grid"><label>Nombre<input name="name" required minLength={2} maxLength={180} defaultValue={branch?.name??''}/></label><label>Municipio<input name="municipality" maxLength={120} defaultValue={branch?.municipality??''}/></label><label>Dirección<input name="address" maxLength={250} defaultValue={branch?.address??''}/></label><label>Estado<select name="active" defaultValue={branch&&!branch.active?'no':'yes'}><option value="yes">Activa</option><option value="no">Inactiva</option></select></label></div></AdminForm>
}
export function RevokeForm({org,id}:{org:string;id:string}){return <AdminForm org={org} action="invite.revoke" label="Revocar invitación" build={()=>({id})}><label className="confirm"><input type="checkbox" required/>Invalidar el código pendiente.</label></AdminForm>}
export function PreferencesForm({org,kg,days}:{org:string;kg:number;days:number}){return <AdminForm org={org} action="preferences.set" label="Guardar umbrales" build={f=>({low_stock_kg:read(f,'kg'),overdue_alert_days:read(f,'days')})}><div className="op-grid"><label>Alerta por existencia disponible inferior a (kg)<input name="kg" type="number" min="0" max="100000000" step="0.001" required defaultValue={kg}/></label><label>Alerta de cartera vencida desde (días)<input name="days" type="number" min="1" max="365" step="1" required defaultValue={days}/></label></div></AdminForm>}
export function RenameForm({org,name}:{org:string;name:string}){return <AdminForm org={org} action="organization.rename" label="Actualizar nombre" build={f=>({name:read(f,'name')})}><label>Nombre empresarial<input name="name" required minLength={2} maxLength={180} defaultValue={name}/></label></AdminForm>}
export function JoinForm(){
 const router=useRouter(),[busy,setBusy]=useState(false),[notice,setNotice]=useState('')
 async function submit(e:FormEvent<HTMLFormElement>){e.preventDefault();if(busy)return;setBusy(true);setNotice('');try{const r=await acceptInvitation(read(new FormData(e.currentTarget),'token'));if(r.ok){router.replace('/?org='+encodeURIComponent(r.id));router.refresh()}else setNotice(r.message)}catch{setNotice('No se pudo confirmar. Reintenta.')}finally{setBusy(false)}}
 return <form onSubmit={submit}><label>Código privado de invitación<input name="token" type="password" autoComplete="off" required pattern="[0-9a-f]{64}" maxLength={64}/></label><button className="nx-auth-submit" disabled={busy} aria-busy={busy}>{busy?'Validando…':'Aceptar invitación'}</button>{notice&&<p role="alert">{notice}</p>}</form>
}
