import Link from 'next/link'
import {redirect} from 'next/navigation'
import {supabase} from '../../../lib/supabase'
import {lookupCommandReceipt} from '../../../lib/command-execution'
import {EcosystemHero,ControlStatus,InspectionFacts} from '../../../features/design/nexus-ecosystem'
import {NexusDataTable} from '../../../features/design/nexus-data-table'
import '../../operations/operations.css'
export const dynamic='force-dynamic'
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const date=(v:string)=>Number.isFinite(Date.parse(v))?new Intl.DateTimeFormat('es-CO',{dateStyle:'short',timeStyle:'short',timeZone:'America/Bogota'}).format(new Date(v)):'Fecha no disponible'
export default async function Receipts({searchParams}:{searchParams:Promise<{org?:string;req?:string}>}){
 const params=await searchParams,client=await supabase(),{data:{user}}=await client.auth.getUser()
 if(!user)redirect('/')
 const {data:members,error}=await client.from('memberships').select('organization_id,role').eq('user_id',user.id).eq('active',true).in('role',['owner','admin','commercial','logistics','accountant'])
 if(error)return <main className="workspace"><p role="alert">No se pudo verificar el acceso.</p></main>
 const member=members?.find(m=>m.organization_id===params.org)||(!params.org?members?.[0]:undefined)
 if(!member)redirect('/')
 const org=member.organization_id,raw=typeof params.req==='string'?params.req.trim():'',req=uuid.test(raw)?raw.toLowerCase():''
 const receipt=req?await lookupCommandReceipt(client,org,req):null
 return <div className="shell"><aside><span className="brand">AGRODESPACHO</span><small>INTEGRIDAD OPERATIVA</small><nav><Link href={'/?'+new URLSearchParams({org})}>Inicio</Link><Link href={'/integration?'+new URLSearchParams({org})}>Centro de operaciones</Link><Link href={'/integration/receipts?'+new URLSearchParams({org})} aria-current="page">Confirmación de solicitudes</Link></nav></aside><main className="workspace"><header><div><h1>Confirmación de operaciones</h1><p>Consulta del resultado registrado de una solicitud propia.</p></div></header>
 <EcosystemHero area="integration" eyebrow="COMMAND RECEIPTS" title="Una referencia. Un resultado verificable." description="Consulta solicitudes propias de la empresa seleccionada. Un resultado sin confirmación no equivale a fallo."/><section className="panel"><form action="/integration/receipts" method="get" className="operation-form"><input type="hidden" name="org" value={org}/><label>Referencia de solicitud<input name="req" required pattern="[0-9a-fA-F-]{36}" maxLength={36} defaultValue={raw.slice(0,36)} autoComplete="off" spellCheck={false}/></label><button>Consultar confirmación</button></form><p>Solo se consultan solicitudes propias de la empresa seleccionada; no se muestran datos de entrada ni resultados confidenciales.</p></section>
 {params.req&&!req&&<section className="panel"><p role="alert">Referencia inválida.</p></section>}
 {req&&<section className="panel"><h2>Resultado de consulta</h2><div className="op-buttons"><Link href={'/integration/receipts?'+new URLSearchParams({org,req})}>Volver a consultar</Link><Link href={'/integration/receipts?'+new URLSearchParams({org})}>Consultar otra referencia</Link></div>{receipt?.status==='confirmed'?<><div role="status"><ControlStatus label="Solicitud confirmada por la base de datos" tone="success"/></div><InspectionFacts items={[{label:'Referencia',value:<code>{receipt.request_id}</code>},{label:'Operación',value:receipt.action},{label:'Registro asociado',value:<code>{receipt.result_id??'Sin identificador disponible'}</code>},{label:'Registrada',value:date(receipt.recorded_at)}]}/><p>La confirmación de la solicitud no implica necesariamente la aprobación comercial, contable o fiscal del documento asociado.</p></>:receipt?.status==='conflict'?<p role="alert">La referencia presenta un conflicto. Consulta el registro de origen antes de crear otra solicitud.</p>:receipt?.status==='not_confirmed'?<p role="status">No se encontró una confirmación propia. Esto no demuestra que la operación haya fallado: puede estar en ejecución, no generar comprobante o corresponder a otra referencia. No repitas la operación con una referencia nueva sin comprobar el origen.</p>:<p role="alert">No se pudo confirmar la consulta. Intenta nuevamente.</p>}</section>}
 </main></div>
}
