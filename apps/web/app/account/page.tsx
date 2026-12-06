import Link from 'next/link'
import {redirect} from 'next/navigation'
import {supabase} from '../../lib/supabase'
import {MfaSettings} from '../../features/account/mfa-settings'
import {PasswordForm,SessionActions} from '../../features/account/forms'
import '../operations/operations.css'
export const dynamic='force-dynamic'
type Session={current:boolean;created_at:string|null;refreshed_at:string|null;user_agent:string|null}
export default async function Account({searchParams}:{searchParams:Promise<{logout?:string}>}){
 const params=await searchParams
 const client=await supabase(),{data:{user}}=await client.auth.getUser()
 if(!user)redirect('/')
 const [{data,error},factors,aal]=await Promise.all([client.rpc('account_sessions'),client.auth.mfa.listFactors(),client.auth.mfa.getAuthenticatorAssuranceLevel()])
 if(error?.code==='42501')redirect('/')
 const sessions=(data?.sessions??[]) as Session[]
 const date=(d:string|null)=>d?new Intl.DateTimeFormat('es-CO',{dateStyle:'medium',timeStyle:'short',timeZone:'America/Bogota'}).format(new Date(d)):'—'
 return <div className="shell"><aside><span className="brand">AGRODESPACHO</span><nav><Link href="/">Centro de operaciones</Link><Link href="/account">Seguridad de cuenta</Link></nav></aside><main className="workspace"><header><div><h1>Seguridad de cuenta</h1><p>{user.email}</p></div></header>{params.logout==='unconfirmed'&&<p role="alert">No se confirmó el cierre de sesión. Reintenta desde esta pantalla antes de abandonar un dispositivo compartido.</p>}{error?<section className="panel"><p role="alert">No se pudieron comprobar las sesiones. Las acciones están deshabilitadas.</p></section>:<><section className="panel"><h2>Cambiar contraseña</h2><p>Se requiere la contraseña actual. Utiliza una frase larga y exclusiva para este sistema.</p><PasswordForm/></section>{factors.error||aal.error?<section className="panel"><p role="alert">No se pudo consultar el segundo factor.</p></section>:<MfaSettings factors={factors.data.all.map(f=>({id:f.id,friendly_name:f.friendly_name,status:f.status,factor_type:f.factor_type}))} level={aal.data.currentLevel??'aal1'}/>}<section className="panel"><h2>Sesiones activas</h2><p>{data?.count??0} sesiones registradas. Se muestran hasta 50, sin tokens ni direcciones IP. La información de navegador es orientativa.</p>{sessions.map((s,i)=><article className="op-record" key={i}><strong>{s.current?'Esta sesión':'Otra sesión'}</strong><p>{s.user_agent??'Navegador no informado'}</p><p>Creada: {date(s.created_at)} · Última renovación: {date(s.refreshed_at)}</p></article>)}<SessionActions/><p className="muted">Cerrar sesiones no elimina borradores cifrados de campo guardados en otro dispositivo. Bloquea o borra esos espacios localmente cuando corresponda.</p></section></>}</main></div>
}
