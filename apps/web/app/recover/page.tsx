import Link from 'next/link'
import {RecoveryForm} from '../../features/account/forms'
import {AuthShell} from '../../features/account/auth-shell'
export const dynamic='force-dynamic'
export const metadata={title:'Recuperar acceso | AgroDespacho'}
export default function Recover(){return <AuthShell eyebrow="RECUPERACIÓN DE ACCESO" title="Recuperar contraseña" description="Solicita un enlace o código de un solo uso para el correo asociado a tu cuenta."><RecoveryForm/><details className="nx-auth-helper"><summary>¿No recibiste las instrucciones?</summary><p>Comprueba el correo no deseado y solicita nuevas instrucciones cuando el proveedor lo permita. Si recibes un enlace, ábrelo en el navegador donde funciona AgroDespacho. Si recibes un código de seis u ocho dígitos, introdúcelo aquí. No compartas el enlace ni el código. No se confirma la existencia de cuentas.</p></details><div className="nx-auth-links"><Link href="/" replace prefetch={false}>Volver al inicio de sesión <span aria-hidden="true">↗</span></Link></div></AuthShell>}
