import Link from 'next/link'
import {redirect} from 'next/navigation'
import {supabase} from '../../../../lib/supabase'
import {FinancialHero} from '../../../../features/finance/nexus-finance'
import {NexusDataTable} from '../../../../features/design/nexus-data-table'
import {efficiencyDimensions,evidenceReasons,parseEfficiencyScope,loadLogisticsEvidence,filterLogisticsEvidence,type LogisticsEvidence,type LogisticsEvidenceRow,type LogisticsEvidenceFilter} from '../../../../features/analytics/logistics-efficiency.mjs'
import '../../../operations/operations.css'
import '../../analytics.css'
export const dynamic='force-dynamic'
const eligibilityLabels:Record<string,string>={all:'Todas',cost_weight:'Incluida en costo/kg conocido',reviewed_cost_weight:'Incluida en costo/kg revisado',contribution_weight:'Incluida en contribución/kg',commercial:'Incluida en simulación comercial',excluded_commercial:'Excluida de la simulación comercial'}
const currencyText=(v:string|null,currency:string)=>v===null?'—':v+' '+currency
const route='/analytics/logistics-efficiency/evidence'
async function references(client:Awaited<ReturnType<typeof supabase>>,org:string,rows:LogisticsEvidenceRow[]){
 const ids=[...new Set(rows.map(r=>r.dispatch_id))]
 if(!ids.length)return {} as Record<string,string>
 const q=await client.from('dispatches').select('id,reference').eq('organization_id',org).in('id',ids)
 const names:Record<string,string>={}
 if(!q.error)for(const d of q.data??[])if(d.id&&d.reference)names[d.id]=d.reference
 return names
}
type ReviewConditions={differences_resolved:boolean|null;freight_settled:boolean|null;registered_contracts_settled:boolean|null}
async function reviewConditions(client:Awaited<ReturnType<typeof supabase>>,org:string,rows:LogisticsEvidenceRow[]){
 const ids=rows.map(r=>r.dispatch_item_id),conditions:Record<string,ReviewConditions>={},duplicates=new Set<string>()
 if(!ids.length)return conditions
 const q=await client.from('dispatch_item_profitability').select('dispatch_item_id,differences_resolved,freight_settled,registered_contracts_settled').eq('organization_id',org).in('dispatch_item_id',ids)
 if(q.error)return conditions
 for(const d of q.data??[]){
  if(typeof d.dispatch_item_id!=='string'||duplicates.has(d.dispatch_item_id))continue
  if(Object.hasOwn(conditions,d.dispatch_item_id)){delete conditions[d.dispatch_item_id];duplicates.add(d.dispatch_item_id);continue}
  conditions[d.dispatch_item_id]={differences_resolved:typeof d.differences_resolved==='boolean'?d.differences_resolved:null,freight_settled:typeof d.freight_settled==='boolean'?d.freight_settled:null,registered_contracts_settled:typeof d.registered_contracts_settled==='boolean'?d.registered_contracts_settled:null}
 }
 return conditions
}
export default async function LogisticsEvidencePage({searchParams}:{searchParams:Promise<Record<string,string|string[]|undefined>>}){
 const raw=await searchParams,q=new URLSearchParams()
 for(const [k,v] of Object.entries(raw)){if(Array.isArray(v))for(const item of v)q.append(k,item);else if(typeof v==='string')q.append(k,v)}
 const client=await supabase(),{data:{user},error}=await client.auth.getUser()
 if(error||!user)redirect('/')
 const members=await client.from('memberships').select('organization_id').eq('user_id',user.id).eq('active',true).in('role',['owner','admin','accountant'])
 if(members.error)return <main className="workspace"><p role="alert">No se pudieron verificar los permisos.</p></main>
 const requested=q.get('org'),member=requested?members.data?.find(m=>m.organization_id===requested):members.data?.length===1?members.data[0]:undefined
 if(!member||q.getAll('org').length>1)return <main className="workspace"><h1>Selecciona una empresa autorizada</h1><Link href="/">Mis empresas</Link></main>
 const org=member.organization_id,company=await client.from('organizations').select('name,timezone,currency_code').eq('id',org).single()
 if(company.error||!company.data)return <main className="workspace"><p role="alert">No se pudo consultar la empresa.</p></main>
 const parts=new Intl.DateTimeFormat('en-CA',{timeZone:company.data.timezone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()),today=['year','month','day'].map(k=>parts.find(p=>p.type===k)?.value).join('-')
 const scopeFields={from:q.get('from')??today.slice(0,7)+'-01',to:q.get('to')??today,dimension:q.get('dimension')??'vehicle'}
 const filter={reason:q.get('reason')??'flagged',group:q.get('group')??'',month:q.get('month')??'',dispatch:q.get('dispatch')??'',eligibility:q.get('eligibility')??'all'} as LogisticsEvidenceFilter
 let result:LogisticsEvidence|null=null,rows:LogisticsEvidenceRow[]=[],failed=false,filterFailed=false,page=1,size=50
 try{
  if(['org','from','to','dimension','reason','group','month','dispatch','eligibility','page','size'].some(k=>q.getAll(k).length>1))throw Error('scope')
  const scope=parseEfficiencyScope(new URLSearchParams(scopeFields),today)
  const rawPage=q.get('page')??'1',rawSize=q.get('size')??'50'
  if(!/^\d{1,4}$/.test(rawPage)||Number(rawPage)<1||!['25','50','100'].includes(rawSize))throw Error('pagination')
  page=Number(rawPage);size=Number(rawSize)
  result=await loadLogisticsEvidence(client,org,scope,company.data.currency_code,today)
  if(result.status==='calculated')try{rows=filterLogisticsEvidence(result,filter)}catch{filterFailed=true}
 }catch{failed=true}
 const pages=Math.max(1,Math.ceil(rows.length/size));page=Math.min(page,pages)
 const visible=rows.slice((page-1)*size,page*size),[names,conditions]=await Promise.all([references(client,org,visible),reviewConditions(client,org,visible)])
 const back='/analytics/logistics-efficiency?'+new URLSearchParams({org,...scopeFields})
 const href=(patch:Record<string,string>)=>route+'?'+new URLSearchParams({org,...scopeFields,...filter,size:String(size),page:'1',...patch})
 const summary=result?.summary
 const issueLabel=(k:string)=>evidenceReasons[k as keyof typeof evidenceReasons]??k
 return <div className="shell"><aside><span className="brand">AGRODESPACHO</span><small>INTELIGENCIA EMPRESARIAL</small><nav><Link href={back}>Eficiencia logística</Link><Link aria-current="page" href={route+'?org='+org}>Evidencia de partidas</Link><Link href={'/operations?'+new URLSearchParams({org,tab:'dispatch'})}>Control de viajes y entregas</Link><Link href={'/finance/intelligence?org='+org}>Financial Intelligence 360</Link></nav></aside><main className="workspace"><header><div><small>{company.data.name}</small><h1>Evidencia de economía logística y comercial</h1><p>Localiza partidas que entran o quedan fuera de cada cálculo.</p></div><Link href={back}>Volver al análisis</Link></header>
 <FinancialHero eyebrow="NEXUS / SOURCE EVIDENCE" title="Cada indicador, con sus partidas de origen." description="Consulta los registros que respaldan el peso, costo, contribución y simulación comercial. Las observaciones no implican por sí solas errores contables." stats={[{label:'Partidas consultadas',value:result?.loaded_rows??null},{label:'Partidas con observaciones',value:summary?.flagged_rows??null},{label:'Base comercial conciliada',value:summary?.commercial_rows??null}]}/>
 <section className="panel"><h2>Ámbito de consulta</h2><form method="get"><input type="hidden" name="org" value={org}/><div className="op-grid"><label>Desde<input type="date" name="from" max={today} required defaultValue={scopeFields.from}/></label><label>Hasta<input type="date" name="to" max={today} required defaultValue={scopeFields.to}/></label><label>Agrupación<select name="dimension" defaultValue={scopeFields.dimension}>{Object.entries(efficiencyDimensions).map(([k,label])=><option key={k} value={k}>{label}</option>)}</select></label></div><button>Consultar partidas</button></form>{failed&&<p role="alert">No se pudo consultar la fuente. Comprueba el intervalo y los permisos.</p>}</section>
 {result?.status==='window_too_large'&&<section className="panel"><p role="alert">El intervalo contiene {result.total_rows} partidas y supera el límite de lectura. Reduce el intervalo; no se genera una lista parcial como si fuera completa.</p></section>}
 {summary&&<><section className="panel"><h2>Conciliación de cobertura</h2><p>Se consultaron {result!.loaded_rows} partidas al {result!.as_of}. La moneda del análisis es {result!.currency_code}. La fuente es revisable y esta lectura no es una instantánea transaccional congelada.</p>
 <dl className="nx-eco-facts"><div><dt>Moneda activa</dt><dd>{summary.active_currency_rows}</dd></div><div><dt>Otras monedas</dt><dd>{summary.excluded_currency_rows}</dd></div><div><dt>Sin observaciones detectadas</dt><dd>{summary.clean_rows}</dd></div><div><dt>Con observaciones</dt><dd>{summary.flagged_rows}</dd></div></dl>
 <NexusDataTable label="Inclusión en los cálculos" columns={[{label:'Indicador'},{label:'Partidas elegibles',numeric:true},{label:'Consultar'}]} rows={([['cost_weight',summary.cost_weight_rows],['reviewed_cost_weight',summary.reviewed_cost_weight_rows],['contribution_weight',summary.contribution_weight_rows],['commercial',summary.commercial_rows]] as const).map(([k,n])=>({id:k,search:eligibilityLabels[k],cells:[eligibilityLabels[k],n+' / '+summary.active_currency_rows,<Link href={href({reason:'all',eligibility:k,group:'',month:'',dispatch:''})}>Ver partidas</Link>]}))}/>
 <NexusDataTable label="Observaciones detectadas" columns={[{label:'Condición'},{label:'Partidas',numeric:true},{label:'Consultar'}]} rows={Object.entries(summary.reason_counts).map(([k,n])=>({id:k,search:issueLabel(k),cells:[issueLabel(k),n,<Link href={href({reason:k,eligibility:'all',group:'',month:'',dispatch:''})}>Ver coincidencias</Link>]}))}/>
 <p>Una partida puede tener varias observaciones. La suma de categorías no es el número de partidas únicas. Un costo aprobado igual a cero puede significar que no existe asignación registrada; no se interpreta automáticamente como transporte gratuito. El indicador de revisión exige las condiciones del modelo operativo.</p></section>
 <section className="panel"><h2>Filtrar evidencia</h2><form method="get"><input type="hidden" name="org" value={org}/>{Object.entries(scopeFields).map(([k,v])=><input type="hidden" key={k} name={k} value={v}/>)}<div className="op-grid"><label>Observación<select name="reason" defaultValue={filter.reason}><option value="flagged">Con observaciones</option><option value="all">Todas</option><option value="clean">Sin observaciones</option>{Object.entries(evidenceReasons).map(([k,label])=><option key={k} value={k}>{label}</option>)}</select></label><label>Inclusión en indicador<select name="eligibility" defaultValue={filter.eligibility}>{Object.entries(eligibilityLabels).map(([k,label])=><option key={k} value={k}>{label}</option>)}</select></label><label>Identificador de grupo<input name="group" maxLength={36} defaultValue={filter.group} placeholder="UUID o unassigned"/></label><label>Mes inicial (AAAA-MM-01)<input name="month" type="date" defaultValue={filter.month} max={today}/></label><label>Identificador de despacho<input name="dispatch" maxLength={36} defaultValue={filter.dispatch}/></label><label>Filas por página<select name="size" defaultValue={String(size)}>{[25,50,100].map(n=><option key={n} value={n}>{n}</option>)}</select></label></div><button>Aplicar filtros</button> <Link href={href({reason:'all',eligibility:'all',group:'',month:'',dispatch:''})}>Limpiar filtros</Link></form>
 {filterFailed?<p role="alert">Los filtros no son válidos. El mes debe comenzar el día 01 y los identificadores deben ser válidos.</p>:<>
 <p role="status">{rows.length?((page-1)*size+1)+'–'+Math.min(page*size,rows.length):'0'} de {rows.length} partidas coincidentes.</p>
 <NexusDataTable label="Partidas de origen" searchable={false} columns={[{label:'Fecha'},{label:'Despacho'},{label:'Partida y grupo'},{label:'Modalidad / moneda'},{label:'Peso kg',numeric:true},{label:'Cantidad despachada / aceptada'},{label:'Costo logístico',numeric:true},{label:'Contribución',numeric:true},{label:'Revisión'},{label:'Observaciones'}]} rows={visible.map(r=>({id:r.dispatch_item_id,search:r.dispatch_item_id,cells:[r.completion_date,<><Link href={href({dispatch:r.dispatch_id,reason:'all',eligibility:'all',group:'',month:''})}>{names[r.dispatch_id]??r.dispatch_id}</Link><small> · {r.dispatch_id}</small></>,<><code>{r.dispatch_item_id}</code><small> · Grupo: <Link href={href({group:r.group_key,dispatch:'',month:''})}>{r.group_key}</Link></small></>,(r.modality??'—')+' / '+r.currency_code,r.weight_kg??'—',(r.shipped_quantity??'—')+' / '+(r.accepted_quantity??'—')+' '+r.unit,currencyText(r.approved_logistics_cost,r.currency_code),currencyText(r.provisional_contribution,r.currency_code),r.reviewed?'Completa':'Incompleta',r.issues.length?r.issues.map(issueLabel).join(' · '):'Sin observaciones']}))}/>
 <details><summary>Condiciones complementarias de revisión de las partidas visibles</summary><p>Consulta complementaria al modelo de rentabilidad del despacho. Estos indicadores se leen después de la consulta principal y pueden cambiar. No se atribuye una causa específica a las observaciones si no está registrada.</p><NexusDataTable label="Condiciones actuales de revisión" columns={[{label:'Despacho'},{label:'Partida'},{label:'Diferencias resueltas'},{label:'Flete liquidado'},{label:'Contratos registrados resueltos'}]} rows={visible.map(r=>{const c=conditions[r.dispatch_item_id],flag=(v:boolean|null|undefined)=>v==null?'No disponible':v?'Sí':'No';return {id:r.dispatch_item_id,search:r.dispatch_item_id+' '+(names[r.dispatch_id]??r.dispatch_id),cells:[names[r.dispatch_id]??r.dispatch_id,r.dispatch_item_id,flag(c?.differences_resolved),flag(c?.freight_settled),flag(c?.registered_contracts_settled)]}})}/><p>El modelo de revisión general también considera la contribución y condiciones de descarga. Estas tres señales no constituyen por sí solas una revisión completa.</p></details>
 <p><Link href={'/api/analytics/logistics-efficiency/evidence?'+new URLSearchParams({org,...scopeFields,...filter})}>Exportar todas las coincidencias JSON</Link>. La exportación vuelve a consultar los datos; puede diferir de lo mostrado si hubo modificaciones entre consultas.</p>
 <nav aria-label="Paginación de evidencia"><Link href={href({page:'1'})}>Primera</Link> · {page>1&&<Link href={href({page:String(page-1)})}>Anterior</Link>} · Página {page} de {pages} · {page<pages&&<Link href={href({page:String(page+1)})}>Siguiente</Link>} · <Link href={href({page:String(pages)})}>Última</Link></nav>
 <p>Los identificadores permiten localizar la partida y el despacho en el sistema. <Link href={'/operations?'+new URLSearchParams({org,tab:'dispatch'})}>Consultar control de viajes y entregas</Link> (listado operativo reciente). La evidencia es de solo lectura; los cambios deben realizarse mediante los flujos operativos autorizados.</p>
 </>}
 </section></>}
 </main></div>
}
