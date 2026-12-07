import Link from 'next/link'
import {RecoveryForm} from '../../features/account/forms'
import {AuthShell} from '../../features/account/auth-shell'
export const dynamic='force-dynamic'
export const metadata={title:'Recuperar acceso | AgroDespacho'}
export default function Recover(){return <AuthShell eyebrow="RECUPERACIÓN DE ACCESO" title="Recuperar contraseña" description="Solicita un código de un solo uso para el correo asociado a tu cuenta."><RecoveryForm/><details className="nx-auth-helper"><summary>¿No recibiste el código?</summary><p>Comprueba el correo no deseado y solicita otro cuando el proveedor lo permita. Si recibes un enlace en vez de un código, el operador debe revisar la plantilla de recuperación de Supabase. No compartas ni pegues ese enlace aquí. No se confirma la existencia de cuentas.</p></details><div className="nx-auth-links"><Link href="/">Volver al inicio de sesión <span aria-hidden="true">↗</span></Link></div></AuthShell>}
