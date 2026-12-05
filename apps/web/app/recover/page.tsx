import Link from 'next/link'
import {RecoveryForm} from '../../features/account/forms'
export const dynamic='force-dynamic'
export default function Recover(){return <main className="auth"><section className="panel"><span className="brand">AGRODESPACHO</span><h1>Recuperar contraseña</h1><p>Solicita un código para el correo asociado a tu cuenta. El código se usa una sola vez y nunca debe compartirse.</p><RecoveryForm/><p>Si no recibes el código, comprueba tu correo y solicita uno nuevo cuando el proveedor lo permita. No se confirma la existencia de cuentas.</p><Link href="/">Volver al inicio de sesión</Link></section></main>}
