import Link from 'next/link'
import {supabase} from '../../lib/supabase'
import {JoinForm} from '../../features/admin/forms'
import {AuthShell,AuthNotice} from '../../features/account/auth-shell'
export const dynamic='force-dynamic'
export const metadata={title:'Aceptar invitación | AgroDespacho'}
export default async function Join(){
 const client=await supabase(),{data:{user}}=await client.auth.getUser()
 return <AuthShell eyebrow="ACCESO POR INVITACIÓN" title="Unirse a una empresa" description="Vincula tu cuenta a un espacio empresarial mediante una invitación autorizada.">{user?<><AuthNotice tone="success"><strong>Sesión activa</strong>{user.email}. Debe coincidir con el correo confirmado al que se emitió la invitación.</AuthNotice><JoinForm/></>:<><AuthNotice tone="info">Primero inicia sesión con la cuenta invitada. Te devolveremos automáticamente a esta pantalla.</AuthNotice><Link className="nx-home-hero-link" href="/?next=%2Fjoin">Iniciar sesión <span aria-hidden="true">↗</span></Link></>}<p className="nx-auth-helper">La invitación no crea cuentas de autenticación ni concede acceso a otras empresas.</p></AuthShell>
}
