import Link from 'next/link'
import {redirect} from 'next/navigation'
import {supabase} from '../../../lib/supabase'
import {PartyForm,RoleForm,DriverForm,VehicleForm,PresentationForm,type PartyOption} from '../../../features/catalog/forms'
import '../operations.css'
export const dynamic='force-dynamic'
const labels:Record<string,string>={producer:'Productor',supplier:'Proveedor',customer:'Cliente',broker:'Intermediario',driver:'Conductor',vehicle_owner:'Propietario de vehículo',carrier:'Transportador',loader:'Cargador',unloader:'Descargador'}
const tabs=[['parties','Terceros y conductores'],['vehicles','Vehículos'],['presentations','Presentaciones']] as const
export default async function Catalog({searchParams}:{searchParams:Promise<{org?:string;tab?:string;page?:string}>}){
 const params=await searchParams,client=await supabase(),{data:{user}}=await client.auth.getUser()
 if(!user)redirect('/')
 const {data:members,error:memberError}=await client.from('memberships').select('organization_id,role').eq('user_id',user.id).eq('active',true).in('role',['owner','admin','commercial','logistics','accountant'])
 if(memberError)return <main className="workspace"><p role="alert">No se pudieron verificar permisos.</p><Link href="/">Volver</Link></main>
 const member=members?.find(m=>m.organization_id===params.org)||(!params.org?members?.[0]:undefined)
 if(!member)redirect('/')
 const org=member.organization_id,trade=['owner','admin','commercial'].includes(member.role),transport=['owner','admin','logistics'].includes(member.role)
 const tab=tabs.find(t=>t[0]===params.tab)?.[0]??'parties',page=Math.max(1,Math.min(10000,Number.isSafeInteger(Number(params.page))?Number(params.page):1)),size=25
 const href=(t:string,p=1)=>'/operations/catalog?'+new URLSearchParams({org,tab:t,page:String(p)})
 const empty=Promise.resolve({data:[],error:null,count:null})
 const [partiesQ,vehiclesQ,preQ,productQ,ownerRolesQ]=await Promise.all([
 tab==='parties'?client.from('parties').select('id,display_name,person_type,active,municipality',{count:'exact'}).eq('organization_id',org).order('display_name').order('id').range((page-1)*size,page*size-1):empty,
 tab==='vehicles'?client.from('vehicles').select('id,plate,vehicle_type,brand,model_year,capacity_kg,active',{count:'exact'}).eq('organization_id',org).order('plate').order('id').range((page-1)*size,page*size-1):empty,
 tab==='presentations'?client.from('presentations').select('id,product_id,name,unit,nominal_kg,active',{count:'exact'}).eq('organization_id',org).order('name').order('id').range((page-1)*size,page*size-1):empty,
 tab==='presentations'?client.from('products').select('id,name,sku,active').eq('organization_id',org).order('name').limit(1000):empty,
 tab==='vehicles'&&transport?client.from('party_roles').select('party_id').eq('organization_id',org).eq('role','vehicle_owner').limit(500):empty
 ])
 const ids=(partiesQ.data??[]).map(p=>p.id),ownerIds=(ownerRolesQ.data??[]).map(p=>p.party_id)
 const [rolesQ,driversQ,ownersQ]=await Promise.all([
 ids.length?client.from('party_roles').select('party_id,role').eq('organization_id',org).in('party_id',ids):empty,
 ids.length?client.from('driver_profiles').select('party_id,license_category,license_expires_on,active').eq('organization_id',org).in('party_id',ids):empty,
 ownerIds.length?client.from('parties').select('id,display_name,person_type,active').eq('organization_id',org).eq('active',true).in('id',ownerIds).order('display_name'):empty])
 const error=[partiesQ,vehiclesQ,preQ,productQ,ownerRolesQ,rolesQ,driversQ,ownersQ].some(q=>q.error)
 const names=Object.fromEntries((productQ.data??[]).map(p=>[p.id,p.name])),count=tab==='parties'?partiesQ.count:tab==='vehicles'?vehiclesQ.count:preQ.count
 return <div className="shell"><aside><span className="brand">AGRODESPACHO</span><small>CATÁLOGOS OPERATIVOS</small><nav><Link href={'/operations?org='+org}>Operaciones</Link><Link href={'/?org='+org}>Productos agrícolas</Link>{tabs.map(([t,l])=><Link key={t} href={href(t)} aria-current={tab===t?'page':undefined}>{l}</Link>)}</nav></aside><main className="workspace"><header><div><h1>{tabs.find(t=>t[0]===tab)?.[1]}</h1><p className="muted">Datos maestros · Ámbito de la empresa seleccionada</p></div></header>
 {error?<section className="panel"><p role="alert">No se pudo consultar el catálogo. Registro deshabilitado.</p></section>:<>
 {tab==='parties'&&<><section className="panel"><h2>Registrar tercero</h2>{trade||transport?<PartyForm org={org} trade={trade} transport={transport}/>:<p>Acceso de consulta.</p>}</section><section className="panel"><h2>Terceros registrados</h2>{(partiesQ.data??[]).map(p=>{const roles=(rolesQ.data??[]).filter(r=>r.party_id===p.id).map(r=>r.role),driver=(driversQ.data??[]).find(d=>d.party_id===p.id);return <details className="op-record" key={p.id}><summary>{p.display_name} · {p.active?'Activo':'Inactivo'}</summary><p>{roles.map(r=>labels[r]??r).join(', ')||'Sin rol'} · {p.municipality??'Sin municipio'}</p>{driver&&<p>Licencia: {driver.license_category??'—'} · Vencimiento {driver.license_expires_on??'Sin fecha'} · {driver.active?'Activo':'Inactivo'}</p>}{p.active&&(trade||transport)&&<RoleForm org={org} party={p} trade={trade} transport={transport} existing={roles}/>} {p.active&&transport&&p.person_type==='natural'&&<DriverForm org={org} party={p}/>}</details>})}{!partiesQ.data?.length&&<p>No hay terceros registrados.</p>}</section></>}
 {tab==='vehicles'&&<><section className="panel"><h2>Registrar vehículo</h2>{transport?<VehicleForm org={org} owners={(ownersQ.data??[]) as PartyOption[]}/>:<p>Acceso de consulta.</p>}</section><section className="panel"><h2>Vehículos registrados</h2><div className="table-wrap"><table><thead><tr>{['Placa','Tipo','Marca','Modelo','Capacidad kg','Estado'].map(t=><th key={t}>{t}</th>)}</tr></thead><tbody>{(vehiclesQ.data??[]).map(v=><tr key={v.id}><td>{v.plate}</td><td>{v.vehicle_type}</td><td>{v.brand??'—'}</td><td>{v.model_year??'—'}</td><td>{v.capacity_kg??'—'}</td><td>{v.active?'Activo':'Inactivo'}</td></tr>)}</tbody></table></div></section></>}
 {tab==='presentations'&&<><section className="panel"><h2>Registrar presentación</h2>{trade?<PresentationForm org={org} products={(productQ.data??[]).filter(p=>p.active)}/>:<p>Acceso de consulta.</p>}</section><section className="panel"><h2>Presentaciones registradas</h2><div className="table-wrap"><table><thead><tr>{['Producto','Presentación','Unidad','Peso nominal kg','Estado'].map(t=><th key={t}>{t}</th>)}</tr></thead><tbody>{(preQ.data??[]).map(p=><tr key={p.id}><td>{names[p.product_id]??p.product_id.slice(0,8)}</td><td>{p.name}</td><td>{p.unit}</td><td>{p.nominal_kg??'Variable'}</td><td>{p.active?'Activa':'Inactiva'}</td></tr>)}</tbody></table></div></section></>}
 <section className="panel"><div className="op-buttons">{page>1&&<Link href={href(tab,page-1)}>Anterior</Link>}<span>Página {page} · {count??0} registros</span>{page*size<(count??0)&&<Link href={href(tab,page+1)}>Siguiente</Link>}</div><p className="muted">Los registros existentes se conservan. Esta interfaz incorpora altas, roles adicionales y actualización de licencia; edición general y desactivación controlada quedan pendientes. Los selectores auxiliares están limitados.</p></section></>}
 </main></div>
}
