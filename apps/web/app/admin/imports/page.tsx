import {filterText,filterChoice} from '../../../features/operations/query-filters'
import {OperationalPagination} from '../../../features/operations/operational-pagination'
import Link from 'next/link'
import {EcosystemHero,ControlStatus,InspectionFacts} from '../../../features/design/nexus-ecosystem'
import {NexusDataTable} from '../../../features/design/nexus-data-table'
import {redirect} from 'next/navigation'
import {supabase} from '../../../lib/supabase'
import {ImportStage,ImportFinalize} from '../../../features/admin/import-forms'
import '../../operations/operations.css'
export const dynamic='force-dynamic'
const kinds:Record<string,string>={products:'Productos',parties:'Terceros y conductores',vehicles:'Vehículos',presentations:'Presentaciones'}
const states:Record<string,string>={validated:'Validado',invalid:'Con errores',committed:'Importado',cancelled:'Cancelado'}
const errors:Record<string,string>={duplicate_in_file:'Identificador repetido en el archivo',duplicate_existing:'Identificador existente en el catálogo',reference_unavailable:'Referencia ausente, inactiva o ambigua',invalid_fields:'Campos inválidos o incompletos'}
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const date=(v:string)=>new Intl.DateTimeFormat('es-CO',{dateStyle:'short',timeStyle:'short',timeZone:'America/Bogota'}).format(new Date(v))
type Batch={id:string;catalog_kind:string;source_name:string;row_count:number;invalid_count:number;status:string;revision:number;created_at:string;content_sha256:string;finalized_at:string|null}
const fields='id,catalog_kind,source_name,row_count,invalid_count,status,revision,created_at,content_sha256,finalized_at'
export default async function CatalogImports({searchParams}:{searchParams:Promise<{org?:string;id?:string;state?:string;page?:string;q?:string;kind?:string}>}){
 const params=await searchParams,client=await supabase(),{data:{user}}=await client.auth.getUser()
 if(!user)redirect('/')
 const {data:members,error:memberError}=await client.from('memberships').select('organization_id,role').eq('user_id',user.id).eq('active',true).in('role',['owner','admin'])
 if(memberError)return <main className="workspace"><p role="alert">No se pudo verificar el acceso.</p></main>
 const member=members?.find(m=>m.organization_id===params.org)||(!params.org?members?.[0]:undefined)
 if(!member)redirect('/')
 const org=member.organization_id,id=params.id&&uuid.test(params.id)?params.id:'',state=Object.prototype.hasOwnProperty.call(states,params.state??'')?params.state!:'all'
 const n=Number(params.page),page=Number.isSafeInteger(n)&&n>0?Math.min(n,10000):1,size=25
 const q=filterText(params.q,120),kind=filterChoice(params.kind,['products','parties','vehicles','presentations'] as const)
 const href=(s=state,p=1,detail='')=>'/admin/imports?'+new URLSearchParams({org,state:s,page:String(p),q,kind,...(detail?{id:detail}:{})})
 let query=client.from('catalog_imports').select(fields,{count:'exact'}).eq('organization_id',org)
 if(state!=='all')query=query.eq('status',state)
 if(q)query=query.ilike('source_name','%'+q+'%')
 if(kind)query=query.eq('catalog_kind',kind)
 const [batches,selected]=await Promise.all([query.order('created_at',{ascending:false}).order('id').range((page-1)*size,page*size-1),id?client.from('catalog_imports').select(fields).eq('organization_id',org).eq('id',id).maybeSingle():Promise.resolve({data:null,error:null})])
 const j=selected.data as Batch|null
 const lines=j?await client.from('catalog_import_rows').select('row_no,status,error_code,result_id').eq('organization_id',org).eq('import_id',j.id).order('row_no').limit(200):{data:[],error:null}
 const failed=[batches,selected,lines].some(r=>r.error),count=batches.count
 return <div className="shell"><aside><span className="brand">AGRODESPACHO</span><small>MIGRACIÓN DE CATÁLOGOS</small><nav><Link href={'/admin/setup?'+new URLSearchParams({org})}>Puesta en marcha</Link><Link href={'/operations/catalog?'+new URLSearchParams({org})}>Catálogos</Link><Link href={href('all')} aria-current="page">Importaciones</Link><Link href={'/admin/opening?'+new URLSearchParams({org})}>Saldos de apertura</Link></nav></aside><main className="workspace"><header><div><h1>Importación masiva de catálogos</h1><p>Correspondencia de campos, validación previa y creación transaccional de registros.</p></div><Link href={href(state,page,id)}>Actualizar</Link></header>
 {failed?<section className="panel"><p role="alert">No se pudo comprobar la información. Operaciones deshabilitadas.</p></section>:<>
 <EcosystemHero area="admin" eyebrow="CATALOG MIGRATION" title="Importar con validación y control." description="Correspondencia de campos, errores por fila y confirmación transaccional. Un lote validado aún no equivale a registros creados." metrics={[{label:'Lotes de la consulta',value:count},{label:'Lotes con errores en página',value:(batches.data??[]).filter(b=>Number(b.invalid_count)>0).length},{label:'Página',value:page}]} action={{href:'/admin/setup?org='+org,label:'Puesta en marcha'}}/><ImportStage key={org} org={org}/>
 <section className="panel"><h2>Lotes registrados</h2><form method="get" action="/admin/imports" className="op-grid"><input type="hidden" name="org" value={org}/><input type="hidden" name="state" value={state}/><label>Archivo<input name="q" type="search" defaultValue={q} maxLength={120}/></label><label>Catálogo<select name="kind" defaultValue={kind}><option value="">Todos</option>{Object.entries(kinds).map(([k,l])=><option key={k} value={k}>{l}</option>)}</select></label><button>Consultar</button><Link href={'/admin/imports?'+new URLSearchParams({org})}>Limpiar filtros</Link></form><nav className="op-buttons">{Object.entries({all:'Todos',...states}).map(([k,v])=><Link key={k} href={href(k)} aria-current={k===state?'page':undefined}>{v}</Link>)}</nav>
 <NexusDataTable label="Lotes de importación" scope="Página actual; la validación no implica aplicación." columns={[{label:'Archivo'},{label:'Catálogo'},{label:'Registros',numeric:true},{label:'Errores',numeric:true},{label:'Estado'},{label:'Fecha'},{label:'Detalle'}]} rows={((batches.data??[]) as Batch[]).map(b=>({id:b.id,search:[b.source_name,kinds[b.catalog_kind],states[b.status],date(b.created_at)].join(' '),cells:[b.source_name,kinds[b.catalog_kind],b.row_count,b.invalid_count,<ControlStatus label={states[b.status]??b.status} tone={Number(b.invalid_count)>0?'warning':'neutral'}/>,date(b.created_at),<Link href={href(state,page,b.id)}>Consultar</Link>]}))}/>{!batches.data?.length&&<p>No hay lotes en esta consulta.</p>}
 <OperationalPagination page={page} size={size} count={batches.count} loaded={batches.data?.length??0} href={p=>href(state,p)}/></section>
 {j&&<section className="panel" key={j.id+':'+j.revision}><h2>{j.source_name} · {states[j.status]}</h2><Link href={href(state,page)}>Cerrar expediente</Link><p>{kinds[j.catalog_kind]} · {j.row_count} registros · {j.invalid_count} inválidos</p><div className="nx-trip-facts"><div><small>Registros</small><strong>{j.row_count}</strong></div><div><small>Con errores</small><strong>{j.invalid_count}</strong></div><div><small>Sin error informado</small><strong>{Math.max(0,Number(j.row_count)-Number(j.invalid_count))}</strong></div></div><p>Huella del contenido normalizado: <code>{j.content_sha256}</code></p>{j.finalized_at&&<p>Finalizado: {date(j.finalized_at)}</p>}
 {j.status==='validated'&&<ImportFinalize org={org} id={j.id} revision={j.revision}/>}
 {['validated','invalid'].includes(j.status)&&<ImportFinalize org={org} id={j.id} revision={j.revision} cancel/>}
 {j.status==='invalid'&&<p>Corrige el archivo original y crea un lote nuevo. Las filas de este lote no se pueden confirmar; su contenido temporal ya fue descartado.</p>}
 <h3>Resultado por registro (sin datos personales)</h3><NexusDataTable label="Validación de filas" scope="Hasta 200 filas del lote; válido no significa importado." columns={[{"label":"Registro","numeric":true},{"label":"Validación"},{"label":"Observación"},{"label":"Identificador creado"}]} rows={(lines.data??[]).map(r=>({id:String(r.row_no),search:[r.row_no,r.status==='valid'?'Válido':r.status==='committed'?'Importado':'Inválido',r.error_code?errors[r.error_code]:'',r.result_id].join(' '),cells:[r.row_no,r.status==='valid'?'Válido':r.status==='committed'?'Importado':'Inválido',r.error_code?errors[r.error_code]??'Error de validación':'—',r.result_id??'—']}))}/></section>}
 </>}
 </main></div>
}
