import Link from 'next/link'
import {redirect} from 'next/navigation'
import {supabase} from '../../lib/supabase'
import {ProvisionForm} from '../../features/admin/provision-form'
import {AuthShell,AuthNotice} from '../../features/account/auth-shell'
import '../operations/operations.css'
export const dynamic='force-dynamic'
export default async function Provision(){
 const client=await supabase(),{data:{user}}=await client.auth.getUser()
 if(!user)redirect('/')
 const {data,error}=await client.rpc('company_provisioning_status')
 return <AuthShell eyebrow="ALTA EMPRESARIAL" title="Crear empresa" description="La creación inicial requiere una autorización individual, vigente y de un solo uso emitida por el operador. No es un registro público.">{error?<AuthNotice tone="danger">No se pudo comprobar la autorización.</AuthNotice>:data==='available'?<><AuthNotice tone="info">Autorización disponible. Registra los datos de tu empresa y sede inicial.</AuthNotice><ProvisionForm/></>:<AuthNotice tone="warning">{data==='email_unverified'?'Confirma primero tu correo electrónico.':'No tienes una autorización disponible. Si ya creaste una empresa, regresa al inicio.'}</AuthNotice>}<p className="nx-auth-helper"><Link href="/">Volver a mis empresas</Link></p></AuthShell>
}
