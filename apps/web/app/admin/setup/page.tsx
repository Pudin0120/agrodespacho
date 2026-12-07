import Link from 'next/link'
import {redirect} from 'next/navigation'
import {supabase} from '../../../lib/supabase'
import {SetupConfiguration,SetupConfirm,type SetupProfile} from '../../../features/admin/setup-forms'
import {EcosystemHero,ControlStatus,InspectionFacts} from '../../../features/design/nexus-ecosystem'
import {NexusDataTable} from '../../../features/design/nexus-data-table'
import '../../operations/operations.css'
export const dynamic='force-dynamic'
const core=[['owner','Propietario activo','/admin','members'],['branch','Sucursal activa','/admin','branches'],['preferences','Parámetros de empresa','/admin','settings'],['supplier','Productor o proveedor activo','/operations/catalog',''],['customer','Cliente activo','/operations/catalog',''],['catalog','Producto con presentación activa','/operations/catalog',''],['driver','Conductor con licencia vigente','/operations/catalog',''],['vehicle','Vehículo activo con capacidad','/operations/catalog','']] as const
const finance=[['cash_account','Cuenta de caja o banco activa','/finance/treasury',''],['ledger_accounts','Cuentas contables imputables','/finance/ledger',''],['ledger_period','Período contable actual abierto','/finance/ledger',''],['internal_series','Serie documental interna vigente','/finance/documents',''],['independent_reviewer','Dos usuarios financieros autorizados','/admin','members']] as const
type Readiness={core:Record<string,boolean>;finance:Record<string,boolean>;core_ready:boolean;finance_baseline_ready:boolean}
export default async function Setup({searchParams}:{searchParams:Promise<{org?:string}>}){
 const params=await searchParams,client=await supabase(),{data:{user}}=await client.auth.getUser()
 if(!user)redirect('/')
 const {data:members,error:memberError}=await client.from('memberships').select('organization_id,role').eq('user_id',user.id).eq('active',true).in('role',['owner','admin'])
 if(memberError)return <main className="workspace"><p role="alert">No se pudo comprobar el acceso.</p></main>
 const member=members?.find(m=>m.organization_id===params.org)||(!params.org?members?.[0]:undefined)
 if(!member)redirect('/')
 const org=member.organization_id
 const [company,profileResult,readinessResult]=await Promise.all([client.from('organizations').select('name,country_code,currency_code,timezone').eq('id',org).single(),client.from('company_setup_profiles').select('business_mode,migration_mode,intended_start,revision,confirmed_at,confirmed_revision,confirmation_note,confirmation_snapshot').eq('organization_id',org).maybeSingle(),client.rpc('company_setup_readiness',{org})])
 const profile=profileResult.data as SetupProfile|null,readiness=readinessResult.data as Readiness|null
 const failed=[company,profileResult,readinessResult].some(r=>r.error)||!readiness||!company.data
 const today=new Intl.DateTimeFormat('en-CA',{timeZone:company.data?.timezone??'America/Bogota',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date())
 const confirmed=!!profile?.confirmed_at&&profile.confirmed_revision===profile.revision&&readiness?.core_ready===true
 const link=(path:string,tab:string)=>path+'?'+new URLSearchParams({org,...(tab?{tab}:{})})
 return <div className="shell"><aside><span className="brand">AGRODESPACHO</span><small>PUESTA EN MARCHA</small><nav><Link href={link('/admin','overview')}>Administración empresarial</Link><Link href={link('/','')}>Centro de operaciones</Link><Link href={link('/admin/setup','')} aria-current="page">Preparación de empresa</Link><Link href={'/admin/imports?'+new URLSearchParams({org})}>Importación de catálogos</Link><Link href={'/admin/opening?'+new URLSearchParams({org})}>Saldos de apertura</Link></nav></aside><main className="workspace"><header><div><h1>Asistente de puesta en marcha</h1><p>{company.data?.name??'Empresa'} · {company.data?.currency_code}</p></div><Link href={link('/admin/setup','')}>Actualizar comprobación</Link></header>
 {failed?<section className="panel"><p role="alert">No se pudieron confirmar los requisitos de preparación.</p></section>:<>
 <EcosystemHero area="admin" eyebrow="ONBOARDING CONTROL" title="Una puesta en marcha con evidencia." description="Verifica requisitos operativos y financieros antes de confirmar la preparación interna. No es una autorización de producción." metrics={[{label:'Requisitos operativos',value:core.filter(([k])=>readiness!.core[k]===true).length+' / '+core.length},{label:'Requisitos financieros',value:finance.filter(([k])=>readiness!.finance[k]===true).length+' / '+finance.length},{label:'Confirmación',value:confirmed?'Vigente':'Pendiente'}]} action={{href:'/admin?org='+org,label:'Administración'}}/>
 <section className="panel"><h2>Planificación empresarial</h2><SetupConfiguration key={profile?.revision??0} org={org} profile={profile} today={today}/>{profile?.migration_mode==='legacy_import'&&<p>La migración histórica requiere archivos y revisión de saldos; no se considera realizada por elegir esta opción.</p>}</section>
 <section className="panel"><h2>Preparación operativa ({core.filter(([k])=>readiness!.core[k]).length}/{core.length})</h2><div className="nx-eco-checklist">{core.map(([k,label,path,tab])=><article className="nx-eco-check" key={k}><div><strong>{label}</strong><ControlStatus label={readiness!.core[k]===true?'Disponible':readiness!.core[k]===false?'Pendiente':'No informado'} tone={readiness!.core[k]===true?'success':'warning'}/></div><Link href={link(path,tab)}>Configurar o consultar →</Link></article>)}</div></section>
 <section className="panel"><h2>Preparación financiera básica ({finance.filter(([k])=>readiness!.finance[k]).length}/{finance.length})</h2><div className="nx-eco-checklist">{finance.map(([k,label,path,tab])=><article className="nx-eco-check" key={k}><div><strong>{label}</strong><ControlStatus label={readiness!.finance[k]===true?'Disponible':readiness!.finance[k]===false?'Pendiente':'No informado'} tone={readiness!.finance[k]===true?'success':'warning'}/></div><Link href={link(path,tab)}>Configurar o consultar →</Link></article>)}</div><p>Las comprobaciones verifican existencia y vigencia básica; no certifican el plan contable, impuestos, saldos de apertura ni emisión DIAN.</p></section>
 <section className="panel"><h2>Confirmación interna</h2><p>{confirmed?'Preparación operativa confirmada para la versión vigente.':profile?.confirmed_at?'Confirmación anterior desactualizada o requisitos incompletos.':'Sin confirmación vigente.'}</p>{profile?.confirmed_at&&<p>Última confirmación: {profile.confirmed_at} · versión {profile.confirmed_revision} · {profile.confirmation_note}</p>}{profile&&readiness!.core_ready&&member.role==='owner'&&!confirmed&&<SetupConfirm org={org} revision={profile.revision}/>}<p>La confirmación no habilita ni bloquea los módulos existentes. Es un control interno, no una autorización de producción.</p></section>
 </>}
 </main></div>
}
