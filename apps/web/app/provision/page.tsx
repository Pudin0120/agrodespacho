import Link from 'next/link'
import {redirect} from 'next/navigation'
import {supabase} from '../../lib/supabase'
import {ProvisionForm} from '../../features/admin/provision-form'
import '../operations/operations.css'
export const dynamic='force-dynamic'
export default async function Provision(){
 const client=await supabase(),{data:{user}}=await client.auth.getUser()
 if(!user)redirect('/')
 const {data,error}=await client.rpc('company_provisioning_status')
 return <main className="workspace"><section className="panel"><h1>Crear empresa</h1><p>La creación inicial requiere una autorización individual, vigente y de un solo uso emitida por el operador de la plataforma. No es un registro público.</p>{error?<p role="alert">No se pudo comprobar la autorización.</p>:data==='available'?<ProvisionForm/>:<p>{data==='email_unverified'?'Confirma primero tu correo electrónico.':'No tienes una autorización disponible. Si ya creaste una empresa, regresa al inicio.'}</p>}<Link href="/">Volver a mis empresas</Link></section></main>
}
