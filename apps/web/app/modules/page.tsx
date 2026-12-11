import Link from 'next/link'
import {redirect} from 'next/navigation'
import {supabase} from '../../lib/supabase'
import {modulesForRole,roleLabels} from '../../features/navigation/modules.mjs'
import {ModuleDirectory} from '../../features/navigation/directory'
export const dynamic='force-dynamic'
export const metadata={title:'Módulos | AgroDespacho ERP'}
export default async function Modules({searchParams}:{searchParams:Promise<{org?:string;q?:string;area?:string}>}){
 const p=await searchParams,client=await supabase(),{data:{user},error:authError}=await client.auth.getUser()
 if(authError||!user)redirect('/')
 const [members,companies]=await Promise.all([client.from('memberships').select('organization_id,role').eq('user_id',user.id).eq('active',true),client.from('organizations').select('id,name,currency_code').order('name')])
 if(members.error||companies.error)return <main className="workspace"><section className="panel"><h1>Directorio de módulos</h1><p role="alert">No se pudieron verificar las empresas y permisos. No se muestran accesos.</p><Link href="/">Volver al inicio</Link></section></main>
 const available=(companies.data??[]).filter(c=>(members.data??[]).some(m=>m.organization_id===c.id))
 const selected=available.find(c=>c.id===p.org)??(!p.org&&available.length===1?available[0]:undefined)
 const member=(members.data??[]).find(m=>m.organization_id===selected?.id)
 const groups=member?modulesForRole(member.role):[]
 return <div className="shell"><aside><span className="brand">AGRODESPACHO</span><small>DIRECTORIO EMPRESARIAL</small><nav><Link href={selected?'/?org='+selected.id:'/'}>Resumen</Link><Link href={selected?'/modules?org='+selected.id:'/modules'} aria-current="page">Todos los módulos</Link><Link href={selected?"/account?"+new URLSearchParams({org:selected.id}):"/account"}>Seguridad de cuenta</Link></nav></aside><main className="workspace"><header><div><small>ESPACIO DE TRABAJO</small><h1>Directorio de módulos</h1><p className="muted">{selected&&member?selected.name+' · '+(roleLabels[member.role]??'Sin rol reconocido')+' · '+selected.currency_code:'Selecciona una empresa autorizada'}</p></div></header><section className="panel"><h2>Empresa activa</h2><div className="companies" aria-label="Seleccionar empresa">{available.map(c=><Link className={c.id===selected?.id?'selected':undefined} aria-current={c.id===selected?.id?'true':undefined} key={c.id} href={'/modules?org='+c.id}>{c.name}</Link>)}</div>{!selected&&<><p className="muted">{available.length?'Selecciona una empresa explícitamente. No se cambiará de empresa automáticamente.':'Tu sesión está activa, pero no tienes empresas activas. Solicita acceso a un administrador.'}</p>{!available.length&&<div className="op-buttons"><Link href="/join">Aceptar invitación</Link><Link href="/provision">Crear empresa autorizada</Link></div>}</>}</section>{selected&&member&&<ModuleDirectory key={[selected.id,member.role,typeof p.q==='string'?p.q.slice(0,160):'',typeof p.area==='string'?p.area:''].join(':')} org={selected.id} groups={groups} initialQuery={typeof p.q==='string'?p.q.slice(0,160):''} initialGroup={typeof p.area==='string'?p.area:'all'}/>}</main></div>
}
