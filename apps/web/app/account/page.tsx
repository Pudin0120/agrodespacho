import Link from 'next/link'
import {redirect} from 'next/navigation'
import {supabase} from '../../lib/supabase'
import {MfaSettings} from '../../features/account/mfa-settings'
import {PasswordForm,SessionActions} from '../../features/account/forms'
import {AuthGlyph,AuthNotice,NexusMark} from '../../features/account/auth-shell'
import {NexusMetric,NexusStatus} from '../../features/design/primitives'
import {ThemeControl} from '../../features/design/theme-control'
import {MotionControl} from '../../features/design/motion-control'
import {normalizeMotion,NEXUS_MOTION_COOKIE} from '../../features/design/motion.mjs'
import {normalizeTheme,NEXUS_THEME_COOKIE} from '../../features/design/theme'
import {cookies} from 'next/headers'
import {filterUUID} from '../../features/operations/query-filters'
import '../operations/operations.css'
export const dynamic='force-dynamic'
export const metadata={title:'Seguridad de cuenta | AgroDespacho'}
type Session={current:boolean;created_at:string|null;refreshed_at:string|null;user_agent:string|null}
export default async function Account({searchParams}:{searchParams:Promise<{logout?:string;org?:string}>}){
 const params=await searchParams
 const client=await supabase(),{data:{user}}=await client.auth.getUser()
 if(!user)redirect('/')
 const [{data,error},factors,aal]=await Promise.all([client.rpc('account_sessions'),client.auth.mfa.listFactors(),client.auth.mfa.getAuthenticatorAssuranceLevel()])
 if(error?.code==='42501')redirect('/')
 const org=filterUUID(params.org),membership=org?await client.from('memberships').select('organization_id').eq('organization_id',org).eq('user_id',user.id).eq('active',true).maybeSingle():{data:null,error:null},back=membership.data&&!membership.error?'/?'+new URLSearchParams({org}):'/'
 const sessions=(data?.sessions??[]) as Session[]
 const date=(d:string|null)=>{if(!d)return '—';const v=new Date(d);return Number.isNaN(v.valueOf())?'—':new Intl.DateTimeFormat('es-CO',{dateStyle:'medium',timeStyle:'short',timeZone:'America/Bogota'}).format(v)}
 const mfaAvailable=!factors.error&&!aal.error&&!!factors.data&&!!aal.data
 const level=mfaAvailable?aal.data?.currentLevel??'aal1':null
 const preferences=await cookies(),theme=normalizeTheme(preferences.get(NEXUS_THEME_COOKIE)?.value),motion=normalizeMotion(preferences.get(NEXUS_MOTION_COOKIE)?.value)
 return <div className="shell"><aside><Link href={back} className="nx-auth-lockup"><NexusMark/><span><strong>AGRODESPACHO</strong><small>SEGURIDAD</small></span></Link><nav><Link href={back}>Centro de operaciones</Link><Link href="/account" aria-current="page">Seguridad de cuenta</Link></nav></aside><main className="workspace nx-account"><header><Link href={back}>← Centro de operaciones</Link><div className="nx-appearance-controls"><ThemeControl initialTheme={theme}/><MotionControl initialMotion={motion}/></div></header><section className="nx-account-hero"><span className="nx-kicker">NEXUS / IDENTIDAD Y ACCESO</span><h1>Seguridad de cuenta</h1><p>{user.email}</p></section>{params.logout==='unconfirmed'&&<AuthNotice tone="danger">No se confirmó el cierre de sesión. Reintenta desde esta pantalla antes de abandonar un dispositivo compartido.</AuthNotice>}{error?<AuthNotice tone="danger">No se pudieron comprobar las sesiones. Las acciones están deshabilitadas.</AuthNotice>:<><div className="nx-account-summary"><NexusMetric label="Sesiones registradas" value={data?.count??0} detail="Dispositivos y accesos"/><NexusMetric label="Correo" value={<NexusStatus tone={user.email_confirmed_at?'success':'warning'}>{user.email_confirmed_at?'Confirmado':'Pendiente'}</NexusStatus>} detail="Identidad de la cuenta"/><NexusMetric label="Segundo factor" value={<NexusStatus tone={level==='aal2'?'success':level?'warning':'neutral'}>{level==='aal2'?'Verificado':level?'No verificado':'No disponible'}</NexusStatus>} detail="Nivel de esta sesión"/></div><div className="nx-account-grid"><section className="panel"><div className="nx-account-card-title"><AuthGlyph name="key"/><h2>Cambiar contraseña</h2></div><p className="muted">Se requiere la contraseña actual. Utiliza una frase larga y exclusiva para este sistema.</p><PasswordForm/></section>{!mfaAvailable?<section className="panel"><AuthNotice tone="warning">No se pudo consultar el segundo factor.</AuthNotice></section>:<MfaSettings factors={factors.data!.all.map(f=>({id:f.id,friendly_name:f.friendly_name,status:f.status,factor_type:f.factor_type}))} level={level??'aal1'}/>}</div><section className="panel"><div className="nx-account-card-title"><AuthGlyph name="clock"/><h2>Sesiones activas</h2></div><p className="muted">{data?.count??0} sesiones registradas. Se muestran hasta 50, sin tokens ni direcciones IP. La información de navegador es orientativa.</p>{sessions.map((s,i)=><article className="nx-account-session" key={i}><div><NexusStatus tone={s.current?'success':'neutral'}>{s.current?'Esta sesión':'Otra sesión'}</NexusStatus></div><p>{s.user_agent??'Navegador no informado'}</p><small>Creada: {date(s.created_at)} · Última renovación: {date(s.refreshed_at)}</small></article>)}{!sessions.length&&<p className="muted">No se encontraron sesiones para mostrar.</p>}<SessionActions/><p className="nx-auth-helper">Cerrar sesiones no elimina borradores cifrados de campo guardados en otro dispositivo. Bloquea o borra esos espacios localmente cuando corresponda.</p></section></>}</main></div>
}
