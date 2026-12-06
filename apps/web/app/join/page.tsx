import Link from 'next/link'
import {supabase} from '../../lib/supabase'
import {JoinForm} from '../../features/admin/forms'
export const dynamic='force-dynamic'
export default async function Join(){
 const client=await supabase(),{data:{user}}=await client.auth.getUser()
 return <main className="workspace"><section className="panel"><h1>Unirse a una empresa</h1>{user?<><p>Sesión: {user.email}. Debe coincidir con el correo confirmado al que se emitió la invitación.</p><JoinForm/></>:<p>Primero <Link href="/">inicia sesión</Link> con la cuenta invitada. Después vuelve a esta pantalla.</p>}<p>La invitación no crea cuentas de autenticación ni concede acceso a otras empresas.</p><Link href="/">Volver al inicio</Link></section></main>
}
