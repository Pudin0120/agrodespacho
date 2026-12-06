import Link from 'next/link'
import {redirect} from 'next/navigation'
import {supabase} from '../../../lib/supabase'
import {AcquisitionProfileForm,AcquisitionProfileReview} from '../../../features/sipsa/acquisition-forms'
import '../operations.css'
export const dynamic='force-dynamic'
const statuses:Record<string,string>={draft:'Por revisar',approved:'Aprobado',rejected:'Rechazado',retired:'Retirado'}
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export default async function SipsaAcquisition({searchParams}:{searchParams:Promise<{org?:string;tab?:string;page?:string;id?:string}>}){
 const p=await searchParams,client=await supabase(),{data:{user}}=await client.auth.getUser()
 if(!user)redirect('/')
 const members=await client.from('memberships').select('organization_id,role').eq('user_id',user.id).eq('active',true).in('role',['owner','admin','commercial','accountant'])
 if(members.error)return <main className="workspace"><p role="alert">No se pudieron verificar permisos.</p></main>
 const member=members.data?.find(m=>m.organization_id===p.org)||(!p.org?members.data?.[0]:undefined)
 if(!member)redirect('/')
 const org=member.organization_id,admin=['owner','admin'].includes(member.role),tab=p.tab==='profiles'?'profiles':'acquisitions',n=Number(p.page),page=Number.isSafeInteger(n)&&n>0?Math.min(n,10000):1,size=25,id=p.id&&uuid.test(p.id)?p.id:''
 const href=(t=tab,pg=1,key='')=>'/operations/sipsa-acquisition?'+new URLSearchParams({org,tab:t,page:String(pg),...(key?{id:key}:{})})
 const empty={data:[],error:null,count:0}
 const [company,profiles,acquisitions,freshness,detail,batches]=await Promise.all([
 client.from('organizations').select('currency_code,timezone').eq('id',org).single(),
 tab==='profiles'?client.from('sipsa_acquisition_profiles').select('*',{count:'exact'}).eq('organization_id',org).order('created_at',{ascending:false}).order('id').range((page-1)*size,page*size-1):empty,
 tab==='acquisitions'?client.from('sipsa_acquisition_status').select('*',{count:'exact'}).eq('organization_id',org).order('publication_date',{ascending:false}).order('created_at',{ascending:false}).order('id').range((page-1)*size,page*size-1):empty,
 client.from('sipsa_acquisition_freshness').select('*').eq('organization_id',org).order('latest_staged_date',{ascending:false}).limit(100),
 id?client.from('sipsa_acquisition_status').select('*').eq('organization_id',org).eq('id',id).maybeSingle():{data:null,error:null},
 id?client.from('sipsa_acquisition_batches').select('part_no,import_id').eq('organization_id',org).eq('acquisition_id',id).order('part_no').limit(40):empty
 ])
 const ids=(batches.data??[]).map(b=>b.import_id),imports=ids.length?await client.from('sipsa_imports').select('id,status,row_count,review_note').eq('organization_id',org).in('id',ids):empty
 const acqIds=(acquisitions.data??[]).map(a=>a.id)
 const current=acqIds.length?await client.from('sipsa_current_acquisitions').select('id').eq('organization_id',org).in('id',acqIds):empty
 const failed=[company,profiles,acquisitions,freshness,detail,batches,imports,current].some(x=>x.error)||!company.data||company.data.currency_code!=='COP'||(detail.data&&Number(detail.data.batch_count)!==ids.length)
 const count=(tab==='profiles'?profiles.count:acquisitions.count)??0
 const parts=company.data?new Intl.DateTimeFormat('en-CA',{timeZone:company.data.timezone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()):[],today=['year','month','day'].map(k=>parts.find(x=>x.type===k)?.value).join('-')
 const age=(d:string)=>Math.round((Date.parse(today+'T00:00:00Z')-Date.parse(d+'T00:00:00Z'))/86400000)
 return <div className="shell"><aside><span className="brand">AGRODESPACHO</span><small>ADQUISICIÓN SIPSA</small><nav><Link href={href('acquisitions')}>Adquisiciones y vigencia</Link><Link href={href('profiles')}>Perfiles de lectura</Link><Link href={'/operations/sipsa?org='+org}>Revisión de importaciones</Link><Link href={'/operations/intelligence?org='+org}>Inteligencia comercial</Link></nav></aside><main className="workspace"><header><div><h1>Adquisición de anexos oficiales SIPSA</h1><p>Origen, normalización, revisión y actualización de referencias.</p></div><Link href={href(tab,page,id)}>Actualizar</Link></header>
 <section className="panel"><p>El trabajador externo recupera anexos XLSX diarios del DANE cuando está habilitado y tiene un perfil aprobado. No se asume que el trabajador esté ejecutándose; consulta el historial. No se interpreta un día sin publicación como un precio cero.</p><a href="https://www.dane.gov.co/index.php/estadisticas-por-tema/agropecuario/sistema-de-informacion-de-precios-sipsa/componente-precios-mayoristas" target="_blank" rel="noreferrer">Consultar publicaciones oficiales</a><p>Las adquisiciones conservan la huella declarada del original y se dividen en lotes. Solo se publican en las comparaciones cuando se aprueban todas sus partes; el archivo original reside en el archivo duradero del trabajador.</p></section>
 {failed?<section className="panel"><p role="alert">No se pudo verificar la información completa o la empresa no opera en COP.</p></section>:<>
 <section className="panel"><h2>Vigencia por perfil</h2>{(freshness.data??[]).map(x=><div className="op-record" key={x.profile_id}><p>Perfil <code>{x.profile_id}</code></p><p>Última fecha adquirida: {x.latest_staged_date} · {age(x.latest_staged_date)} días calendario</p><p>Última fecha completamente revisada: {x.latest_reviewed_date??'Sin aprobación completa'}{x.latest_reviewed_date?' · '+age(x.latest_reviewed_date)+' días calendario':''}</p><p>Pendientes {x.acquisitions_pending} · Con rechazo {x.acquisitions_with_rejection}</p></div>)}{!freshness.data?.length&&<p>No hay adquisiciones registradas.</p>}<p>La antigüedad se mide en días calendario; sábados, domingos y festivos pueden no tener boletín diario.</p></section>
 {tab==='profiles'&&<>{admin&&<section className="panel"><h2>Nuevo perfil</h2><AcquisitionProfileForm org={org}/></section>}<section className="panel"><h2>Perfiles ({count})</h2>{(profiles.data??[]).map(f=><details className="op-record" key={f.id+':'+f.status}><summary>{f.name} · {statuses[f.status]}</summary><p>Identificador: <code>{f.id}</code></p><p>Hoja: {f.sheet_name} · Encabezado: fila {f.header_row} · {f.scope}</p>{Object.entries(f.columns as Record<string,string>).map(([k,v])=><p key={k}>{k}: {v}</p>)}<p>Soporte: {f.unit_evidence} · {f.review_note??'Sin revisión'}</p>{admin&&f.status==='draft'&&f.created_by!==user.id&&<div className="op-grid"><AcquisitionProfileReview org={org} id={f.id} decision="approved"/><AcquisitionProfileReview org={org} id={f.id} decision="rejected"/></div>}{admin&&f.status==='approved'&&<AcquisitionProfileReview org={org} id={f.id} decision="retired"/>}</details>)}</section></>}
 {tab==='acquisitions'&&<section className="panel"><h2>Archivos adquiridos ({count})</h2>{(acquisitions.data??[]).map(a=><div className="op-record" key={a.id}><strong>{a.publication_date} · {a.row_count} observaciones · {a.approved_batches}/{a.batch_count} partes aprobadas</strong><p>{Number(a.rejected_batches)>0?'Con rechazo: no se publica':Number(a.approved_batches)===Number(a.batch_count)?((current.data??[]).some(c=>c.id===a.id)?'Disponible para comparaciones':'Versión histórica sustituida'):'Pendiente de revisión completa'}</p><Link href={href(tab,page,a.id)}>Consultar procedencia y partes</Link></div>)}</section>}
 {detail.data&&<section className="panel"><h2>Detalle de adquisición</h2><p>Publicación: {detail.data.publication_date} · {detail.data.source_bytes} bytes</p><p><a href={detail.data.source_url} rel="noreferrer" target="_blank">Anexo de origen</a></p><p>SHA-256 del original declarado: <code>{detail.data.source_sha256}</code></p><p>Huella normalizada: <code>{detail.data.normalized_sha256}</code></p><p>Archivo: <code>{detail.data.archive_reference}</code> · Perfil {detail.data.profile_snapshot?.name}</p>{(batches.data??[]).map(b=>{const item=(imports.data??[]).find(x=>x.id===b.import_id);return <div key={b.import_id} className="op-record"><Link href={'/operations/sipsa?'+new URLSearchParams({org,tab:'imports',id:b.import_id})}>Parte {b.part_no} · {item?.row_count??'—'} observaciones · {statuses[item?.status??'']??'Sin confirmación'}</Link><p>{item?.review_note??''}</p></div>})}</section>}
 <div className="op-buttons">{page>1&&<Link href={href(tab,page-1)}>Anterior</Link>}<span>Página {page}</span>{page*size<count&&<Link href={href(tab,page+1)}>Siguiente</Link>}</div></>}
 </main></div>
}
