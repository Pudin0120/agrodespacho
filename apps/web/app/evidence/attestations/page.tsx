import {OperationalPagination} from '../../../features/operations/operational-pagination'
import Link from 'next/link'
import {redirect} from 'next/navigation'
import {supabase} from '../../../lib/supabase'
import {AttestationRequest,AttestationSign,AttestationDecision} from '../../../features/evidence/attestation-forms'
import {categoryLabel} from '../../../features/evidence/catalog'
import {EcosystemHero,ControlStatus,InspectionFacts,ProcessCoverage} from '../../../features/design/nexus-ecosystem'
import {NexusDataTable} from '../../../features/design/nexus-data-table'
import '../../operations/operations.css'
export const dynamic='force-dynamic'
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const categories=['dispatch_photo','delivery_proof','invoice_original','payment_proof','unloading_proof','lot_receipt']
const states:Record<string,string>={pending:'Pendiente',signed:'Aceptado',declined:'Declinado',cancelled:'Cancelado',expired:'Vencido',expired_pending:'Vencido por conciliar'}
export default async function Attestations({searchParams}:{searchParams:Promise<{org?:string;id?:string;page?:string;state?:string;mine?:string}>}){
 const p=await searchParams,client=await supabase(),{data:{user}}=await client.auth.getUser()
 if(!user)redirect('/')
 const members=await client.from('memberships').select('organization_id,role').eq('user_id',user.id).eq('active',true).in('role',['owner','admin','accountant','logistics'])
 if(members.error)return <main className="workspace"><p role="alert">No se pudieron verificar permisos.</p></main>
 const member=members.data?.find(m=>m.organization_id===p.org)||(!p.org?members.data?.[0]:undefined)
 if(!member)redirect('/')
 const org=member.organization_id,admin=['owner','admin'].includes(member.role),id=p.id&&uuid.test(p.id)?p.id:'',n=Number(p.page),page=Number.isSafeInteger(n)&&n>0?Math.min(n,10000):1,size=25
 const state=typeof p.state==='string'&&Object.hasOwn(states,p.state)?p.state:'all',mine=p.mine==='1'
 const href=(pg=1,key='')=>'/evidence/attestations?'+new URLSearchParams({org,page:String(pg),state,...(mine?{mine:'1'}:{}),...(key?{id:key}:{})})
 let list=client.from('document_attestation_status').select('id,evidence_id,signer_id,purpose,statement,evidence_sha256,evidence_snapshot,ocr_snapshot,requested_by,requested_at,expires_at,effective_status,status,decided_at,decision_note,signed_sha256,envelope_integrity',{count:'exact'}).eq('organization_id',org)
 if(state!=='all')list=list.eq('effective_status',state)
 if(mine)list=list.eq('signer_id',user.id)
 const empty={data:[],error:null,count:0},single={data:null,error:null}
 const [records,evidence,selected,people,aal,jobs]=await Promise.all([
 list.order('requested_at',{ascending:false}).order('id').range((page-1)*size,page*size-1),
 admin?client.from('evidence_files').select('id,original_name,category,captured_on').eq('organization_id',org).eq('status','approved').not('verified_at','is',null).in('category',categories).order('created_at',{ascending:false}).limit(100):empty,
 admin&&id?client.from('evidence_files').select('id,original_name,category,captured_on,declared_sha256').eq('organization_id',org).eq('status','approved').not('verified_at','is',null).in('category',categories).eq('id',id).maybeSingle():single,
 admin?client.from('memberships').select('user_id,role').eq('organization_id',org).eq('active',true).neq('user_id',user.id).in('role',['owner','admin','accountant','logistics']).limit(500):empty,
 client.auth.mfa.getAuthenticatorAssuranceLevel(),
 admin&&id?client.from('ocr_jobs').select('id').eq('organization_id',org).eq('evidence_id',id).eq('status','approved').limit(20):empty
 ])
 const jobIds=(jobs.data??[]).map(j=>j.id),reviews=jobIds.length?await client.from('ocr_reviews').select('id,reviewed_at').eq('organization_id',org).eq('decision','approved').in('job_id',jobIds):empty
 const failed=[records,evidence,selected,people,jobs,reviews].some(x=>x.error),mfa=!aal.error&&aal.data?.currentLevel==='aal2',count=records.count
 const signers=(people.data??[]).filter(m=>['owner','admin'].includes(m.role)||(m.role==='accountant'&&['invoice_original','payment_proof','unloading_proof'].includes(selected.data?.category??''))||(m.role==='logistics'&&['dispatch_photo','delivery_proof','lot_receipt'].includes(selected.data?.category??''))).map(m=>({id:m.user_id,label:m.role+' · '+m.user_id}))
 return <div className="shell"><aside><span className="brand">AGRODESPACHO</span><small>ACEPTACIÓN DOCUMENTAL</small><nav><Link href={'/evidence?org='+org}>Expedientes privados</Link><Link href={'/evidence/ocr?org='+org}>Extracción OCR</Link><Link href={href()}>Solicitudes y aceptaciones</Link></nav></aside><main className="workspace"><header><div><h1>Constancias electrónicas internas</h1><p>Identidad autenticada, propósito explícito, evidencia exacta y trazabilidad.</p></div><Link href={href(page,id)}>Actualizar</Link></header>
 <section className="panel"><p>La aceptación interna requiere una cuenta autorizada, MFA y revisión voluntaria del archivo. No es una firma digital certificada, no identifica a terceros no registrados y no sustituye la firma fiscal ni acredita por sí sola cumplimiento legal. El SHA-256 permite comprobar integridad del contenido, no la identidad del emisor fuera de este sistema.</p><p>Sesión actual: {mfa?'MFA de nivel 2':'Sin MFA de nivel 2 confirmado'}.</p></section>
 {failed?<section className="panel"><p role="alert">No se pudo verificar la información. Operaciones deshabilitadas.</p></section>:<>
 <EcosystemHero area="fiscal" eyebrow="DOCUMENT ATTESTATIONS" title="Aceptaciones internas con integridad verificable." description="Cuenta autorizada, revisión voluntaria y huellas de contenido. No equivale a firma digital certificada." metrics={[{label:'Solicitudes de la consulta',value:count},{label:'Pendientes en página',value:(records.data??[]).filter(a=>a.effective_status==='pending').length},{label:'MFA de sesión',value:mfa?'Nivel 2 confirmado':'No confirmado'}]} action={{href:'/evidence?org='+org,label:'Expedientes privados'}}/>
 {admin&&<section className="panel"><h2>Nueva solicitud</h2><form method="get"><input name="org" type="hidden" value={org}/><label>Archivo aprobado (últimos 100)<select name="id" required defaultValue={id}><option value="">Seleccionar</option>{(evidence.data??[]).map(e=><option key={e.id} value={e.id}>{e.original_name} · {categoryLabel(e.category)} · {e.captured_on}</option>)}{selected.data&&!(evidence.data??[]).some(e=>e.id===selected.data?.id)&&<option value={selected.data.id}>{selected.data.original_name}</option>}</select></label><button>Consultar</button></form>{selected.data&&<><p><a href={'/api/evidence?id='+selected.data.id} download>Descargar original verificado</a> · <code>{selected.data.declared_sha256}</code></p><AttestationRequest key={selected.data.id} org={org} evidence={selected.data.id} category={selected.data.category} signers={signers} reviews={(reviews.data??[]).map(r=>({id:r.id,label:'Revisión '+r.reviewed_at}))}/></>}</section>}
 <section className="panel"><h2>Solicitudes ({count??'—'})</h2><form method="get" action="/evidence/attestations" className="op-grid"><input type="hidden" name="org" value={org}/>{id&&<input type="hidden" name="id" value={id}/>}<label>Estado<select name="state" defaultValue={state}><option value="all">Todos</option>{Object.entries(states).map(([k,l])=><option key={k} value={k}>{l}</option>)}</select></label><label className="confirm"><input type="checkbox" name="mine" value="1" defaultChecked={mine}/>Solo solicitudes dirigidas a mí</label><button>Consultar</button><Link href={'/evidence/attestations?'+new URLSearchParams({org})}>Limpiar filtros</Link></form>{(records.data??[]).map(a=><details className="op-record" key={a.id+':'+a.effective_status}><summary>{a.evidence_snapshot?.original_name??a.evidence_id} · {states[a.effective_status]}{a.signer_id===user.id?' · Tu aceptación':''}</summary><p>{a.statement}</p><p>Firmante: {a.signer_id} · solicitante: {a.requested_by}</p><ControlStatus label={states[a.effective_status]??a.effective_status} tone={a.effective_status==='signed'?'success':a.effective_status==='expired_pending'||a.effective_status==='pending'?'warning':'neutral'}/><InspectionFacts items={[{label:'Solicitud registrada',value:a.requested_at},{label:'Vencimiento',value:a.expires_at},{label:'Tu aceptación',value:a.signer_id===user.id?'Sí':'No'}]}/><p><a href={'/api/evidence?id='+a.evidence_id} download>Descargar original con verificación de integridad</a></p><p>Huella original: <code>{a.evidence_sha256}</code></p>{a.ocr_snapshot&&<details><summary>Campos OCR revisados incluidos en la solicitud</summary>{Object.entries(a.ocr_snapshot.corrected_fields??{}).map(([k,v])=><p key={k}>{k}: {String(v)}</p>)}</details>}
 {a.effective_status==='pending'&&a.signer_id===user.id&&<><AttestationSign org={org} id={a.id} sha={a.evidence_sha256} statement={a.statement} mfa={mfa}/><AttestationDecision org={org} id={a.id} action="attestation.decline"/></>}
 {a.effective_status==='pending'&&(admin||a.requested_by===user.id)&&<AttestationDecision org={org} id={a.id} action="attestation.cancel"/>}
 {a.effective_status==='expired_pending'&&<AttestationDecision org={org} id={a.id} action="attestation.expire"/>}
 {a.status==='signed'&&<><p>Integridad del sobre: {a.envelope_integrity?'Coincide':'No confirmada'} · {a.decided_at}</p><p><code>{a.signed_sha256}</code></p>{a.envelope_integrity&&<a href={'/api/evidence/attestation?'+new URLSearchParams({org,id:a.id})} download>Descargar constancia JSON y huella verificable</a>}</>}
 {a.decision_note&&<p>{a.decision_note}</p>}</details>)}{count===0&&<p>No hay solicitudes visibles.</p>}<OperationalPagination page={page} size={size} count={records.count} loaded={records.data?.length??0} href={p=>href(p,id)}/></section></>}
 </main></div>
}
