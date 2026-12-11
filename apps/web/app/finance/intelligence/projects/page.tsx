import Link from 'next/link'
import {redirect} from 'next/navigation'
import {supabase} from '../../../../lib/supabase'
import {ProjectComparisonWorkspace} from '../../../../features/financial-intelligence/project-comparison-workspace'
import {ProductiveProjectWorkspace} from '../../../../features/financial-intelligence/productive-project-workspace'
import {FinancialHero} from '../../../../features/finance/nexus-finance'
import '../../../operations/operations.css'
export const dynamic='force-dynamic'
export default async function ProjectsPage({searchParams}:{searchParams:Promise<{org?:string|string[]}>}){
 const p=await searchParams,client=await supabase(),{data:{user},error}=await client.auth.getUser()
 if(error||!user)redirect('/')
 const members=await client.from('memberships').select('organization_id').eq('user_id',user.id).eq('active',true).in('role',['owner','admin','accountant'])
 if(members.error)return <main className="workspace"><p role="alert">No se pudieron verificar los permisos.</p></main>
 const member=typeof p.org==='string'?members.data?.find(m=>m.organization_id===p.org):p.org===undefined&&members.data?.length===1?members.data[0]:undefined
 if(!member)return <main className="workspace"><h1>Selecciona una empresa autorizada</h1><Link href="/">Mis empresas</Link></main>
 const org=member.organization_id,company=await client.from('organizations').select('name,currency_code').eq('id',org).single()
 if(company.error||!company.data||! /^[A-Z]{3}$/.test(company.data.currency_code))return <main className="workspace"><p role="alert">No se pudo verificar la moneda de la empresa.</p><Link href={'/finance/intelligence?org='+org}>Regresar</Link></main>
 return <div className="shell"><aside><span className="brand">AGRODESPACHO</span><small>FINANCIAL INTELLIGENCE 360</small><nav><Link href={'/finance/intelligence?org='+org}>Estados históricos</Link><Link href={'/finance/intelligence/scenarios?org='+org}>Escenarios prospectivos</Link><Link href={'/finance/intelligence/analysis?org='+org}>Decisiones financieras</Link><Link aria-current="page" href={'/finance/intelligence/projects?org='+org}>Proyectos productivos</Link><Link href={'/?org='+org}>Centro de operaciones</Link></nav></aside><main className="workspace"><header><div><small>{company.data.name}</small><h1>Evaluación de proyectos productivos</h1><p>Inversiones agrícolas con flujos incrementales de largo plazo.</p></div></header>
 <FinancialHero eyebrow="NEXUS / CAPITAL INTELLIGENCE" title="Evalúa la próxima inversión de tu empresa." description="Planifica bodegas, maquinaria, clasificación, transporte o infraestructura mediante flujos explícitos de hasta veinte años. Los cálculos son independientes de la contabilidad oficial y no autorizan desembolsos." stats={[{label:'Horizonte máximo',value:'20 años'},{label:'Moneda',value:company.data.currency_code},{label:'Modo',value:'Simulación local'}]}/>
 <ProductiveProjectWorkspace key={'project:'+org} currency={company.data.currency_code}/>
 <ProjectComparisonWorkspace key={'comparison:'+org} currency={company.data.currency_code}/>
 <section className="panel"><h2>Integración con la planificación empresarial</h2><p>Para evaluar inversiones con movimientos de partida doble, financiación registrada y liquidez mensual, utiliza la comparación de revisiones prospectivas del ERP.</p><Link href={'/finance/intelligence/analysis?org='+org}>Abrir análisis de escenarios →</Link></section>
 </main></div>
}
