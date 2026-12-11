import {RecordExplorer} from '../../../features/operations/record-explorer'
import {RecordSummary} from '../../../features/operations/nexus-operations'
import {filterText,filterUUID,filterChoice} from '../../../features/operations/query-filters'
import {OperationalPagination} from '../../../features/operations/operational-pagination'
import Link from 'next/link'
import {redirect} from 'next/navigation'
import {supabase} from '../../../lib/supabase'
import {ScaleDeviceForm,type ScaleDevice} from '../../../features/operations/scale-forms'
import {EcosystemHero,ControlStatus,InspectionFacts,ReviewCoverage} from '../../../features/design/nexus-ecosystem'
import {NexusDataTable} from '../../../features/design/nexus-data-table'
import '../operations.css'
export const dynamic='force-dynamic'
export default async function Scales({searchParams}:{searchParams:Promise<{org?:string;page?:string;branch?:string;q?:string;state?:string}>}){
 const p=await searchParams,client=await supabase(),{data:{user}}=await client.auth.getUser()
 if(!user)redirect('/')
 const members=await client.from('memberships').select('organization_id,role').eq('user_id',user.id).eq('active',true).in('role',['owner','admin','logistics','accountant'])
 if(members.error)return <main className="workspace"><p role="alert">No se pudieron verificar permisos.</p></main>
 const member=members.data?.find(m=>m.organization_id===p.org)||(!p.org?members.data?.[0]:undefined)
 if(!member)redirect('/')
 const org=member.organization_id,admin=['owner','admin'].includes(member.role),n=Number(p.page),page=Number.isSafeInteger(n)&&n>0?Math.min(n,10000):1,size=25
 const branch=filterUUID(p.branch),q=filterText(p.q,100),state=filterChoice(p.state,['active','inactive','expired','valid'] as const)
 const href=(pg=1)=>'/operations/scales?'+new URLSearchParams({org,page:String(pg),branch,q,state})
 const company=await client.from('organizations').select('timezone').eq('id',org).single()
 if(company.error||!company.data)return <main className="workspace"><p role="alert">No se pudo consultar la empresa.</p></main>
 const parts=new Intl.DateTimeFormat('en-CA',{timeZone:company.data.timezone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()),today=['year','month','day'].map(k=>parts.find(x=>x.type===k)?.value).join('-')
 let deviceList=client.from('scale_devices').select('*',{count:'exact'}).eq('organization_id',org)
 if(branch)deviceList=deviceList.eq('branch_id',branch)
 if(q)deviceList=deviceList.ilike('code','%'+q+'%')
 if(state==='active'||state==='inactive')deviceList=deviceList.eq('active',state==='active')
 if(state==='expired')deviceList=deviceList.lt('verification_valid_until',today)
 if(state==='valid')deviceList=deviceList.eq('active',true).gte('verification_valid_until',today)
 const [branches,devices]=await Promise.all([
 client.from('branches').select('id,name,active').eq('organization_id',org).order('name').limit(500),
 deviceList.order('code').order('id').range((page-1)*size,page*size-1)
 ])
 const failed=[company,branches,devices].some(q=>q.error)||!company.data
 const count=devices.count
 const activeBranches=(branches.data??[]).filter(b=>b.active)
 return <div className="shell"><aside><span className="brand">AGRODESPACHO</span><small>BÁSCULAS ELECTRÓNICAS</small><nav><Link href={'/operations/weighing?org='+org}>Conciliación de pesajes</Link><Link href={'/operations/warehouse?org='+org}>Almacenes</Link></nav></aside><main className="workspace"><header><div><h1>Dispositivos de pesaje</h1><p>Perfiles de comunicación, vigencias y control de cambios.</p></div><Link href={href(page)}>Actualizar</Link></header>
 <section className="panel"><p>Se admiten dos perfiles seriales ASCII de peso bruto estable en kilogramos, con tramas terminadas en CR o LF. Confirma la salida y parámetros con el fabricante. No todos los indicadores utilizan estos formatos. El navegador no verifica la identidad física ni la certificación metrológica del dispositivo.</p></section>
 {failed?<section className="panel"><p role="alert">No se pudo verificar la información. Operaciones deshabilitadas.</p></section>:<>
 <EcosystemHero area="transport" eyebrow="WEIGHING DEVICES" title="Medición con trazabilidad." description="Perfiles de comunicación y vigencias registradas. No certifica identidad física, calibración ni conexión actual." metrics={[{label:'Dispositivos de la consulta',value:count},{label:'Activos en página',value:(devices.data??[]).filter(d=>d.active).length},{label:'Vigencia vencida en página',value:(devices.data??[]).filter(d=>d.verification_valid_until<today).length}]} action={{href:'/operations/weighing?org='+org,label:'Conciliación de pesajes'}}/>
 {admin&&<section className="panel"><h2>Nuevo dispositivo</h2><ScaleDeviceForm org={org} branches={activeBranches}/></section>}
 <section className="panel"><h2>Dispositivos ({count??'—'})</h2><form method="get" action="/operations/scales" className="op-grid"><input type="hidden" name="org" value={org}/><label>Código del dispositivo<input type="search" name="q" defaultValue={q} maxLength={100}/></label><label>Sucursal<select name="branch" defaultValue={branch}><option value="">Todas</option>{branch&&!(branches.data??[]).some(b=>b.id===branch)&&<option value={branch}>Sucursal seleccionada</option>}{(branches.data??[]).map(b=><option key={b.id} value={b.id}>{b.name}</option>)}</select></label><label>Estado<select name="state" defaultValue={state}><option value="">Todos</option><option value="active">Activos</option><option value="inactive">Deshabilitados</option><option value="expired">Vigencia vencida</option><option value="valid">Activos con vigencia</option></select></label><button>Consultar</button><Link href={'/operations/scales?'+new URLSearchParams({org})}>Limpiar filtros</Link></form><RecordExplorer key={[org,page,branch,q,state].join(':')} label="básculas" records={((devices.data??[]) as ScaleDevice[]).map(d=>({id:d.id+':'+d.revision,search:[d.code,d.name,d.serial_number,d.protocol,d.verification_valid_until,(branches.data??[]).find(b=>b.id===d.branch_id)?.name].join(' '),status:!d.active?'inactive':d.verification_valid_until<today?'expired':'active',statusLabel:!d.active?'Deshabilitado':d.verification_valid_until<today?'Vigencia vencida':'Activo',content:<details className="op-record nx-op-record"><RecordSummary area="transport" title={d.code+' · '+d.name} subtitle={(branches.data??[]).find(b=>b.id===d.branch_id)?.name??d.branch_id} status={!d.active?'inactive':d.verification_valid_until<today?'reserved':'active'} statusLabel={!d.active?'Deshabilitado':d.verification_valid_until<today?'Vigencia vencida':'Activo'}/><div className="nx-op-record-body"><p>Serie: {d.serial_number} · Sucursal: {(branches.data??[]).find(b=>b.id===d.branch_id)?.name??d.branch_id}</p><p>Perfil {d.protocol} · {d.baud_rate} baud · {d.data_bits} bits · {d.parity} · {d.stop_bits} parada</p><ControlStatus label={d.active?'Activo':'Deshabilitado'} tone={d.active?'info':'neutral'}/> <ControlStatus label={d.verification_valid_until<today?'Vigencia vencida':'Vigencia registrada'} tone={d.verification_valid_until<today?'warning':'neutral'}/><InspectionFacts items={[{label:'Capacidad',value:d.capacity_kg+' kg'},{label:'División',value:d.division_kg+' kg'},{label:'Revisión',value:d.revision},{label:'Vigencia registrada hasta',value:d.verification_valid_until,detail:d.verification_reference}]}/>{admin&&<ScaleDeviceForm org={org} branches={activeBranches} device={d}/>}</div></details>}))}/>{count===0&&<p>No hay dispositivos en esta consulta.</p>}<OperationalPagination page={page} size={size} count={devices.count} loaded={devices.data?.length??0} href={p=>href(p)}/></section></>}
 </main></div>
}
