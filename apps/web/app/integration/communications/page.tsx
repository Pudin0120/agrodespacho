import Link from 'next/link'
import {redirect} from 'next/navigation'
import {supabase} from '../../../lib/supabase'
import {ConsentForm,TemplateForm,PrepareCommunication,CommunicationDecision,eventLabels,channelLabels} from '../../../features/integration/communication-forms'
import '../../operations/operations.css'
export const dynamic='force-dynamic'
const states:Record<string,string>={draft:'Borrador',ready:'Listo para gestión externa',cancelled:'Cancelado',manual_dispatched:'Envío manual registrado',accepted:'Aceptado por proveedor',delivered:'Entregado',read:'Leído',failed:'Fallido',uncertain:'Resultado incierto',approved:'Aprobada',rejected:'Rechazada',retired:'Retirada',granted:'Autorizado',revoked:'Revocado'}
const mask=(a:string)=>a.includes('@')?a.slice(0,2)+'…@'+a.split('@').at(-1):'…'+a.slice(-4)
export default async function Communications({searchParams}:{searchParams:Promise<{org?:string;tab?:string;page?:string;state?:string}>}){
 const p=await searchParams,client=await supabase(),{data:{user}}=await client.auth.getUser()
 if(!user)redirect('/')
 const members=await client.from('memberships').select('organization_id,role').eq('user_id',user.id).eq('active',true).in('role',['owner','admin','accountant'])
 if(members.error)return <main className="workspace"><p role="alert">No se pudieron verificar permisos.</p></main>
 const member=members.data?.find(m=>m.organization_id===p.org)||(!p.org?members.data?.[0]:undefined)
 if(!member)redirect('/')
 const org=member.organization_id,admin=['owner','admin'].includes(member.role),tab=['queue','consents','templates'].includes(p.tab??'')?p.tab!:'queue',n=Number(p.page),page=Number.isSafeInteger(n)&&n>0?Math.min(n,10000):1,size=25,state=['draft','ready','cancelled','manual_dispatched','accepted','delivered','read','failed','uncertain'].includes(p.state??'')?p.state!:''
 const href=(t=tab,pg=1,s=state)=>'/integration/communications?'+new URLSearchParams({org,tab:t,page:String(pg),...(s?{state:s}:{})})
 const empty={data:[],error:null,count:0}
 let queue=client.from('communication_outbox').select('*',{count:'exact'}).eq('organization_id',org);if(state)queue=queue.eq('status',state)
 const [parties,consents,templates,candidates,messages]=await Promise.all([
 client.from('parties').select('id,display_name,phone,email').eq('organization_id',org).eq('active',true).order('display_name').limit(500),
 tab==='consents'?client.from('communication_consents').select('*',{count:'exact'}).eq('organization_id',org).order('changed_at',{ascending:false}).order('id').range((page-1)*size,page*size-1):empty,
 tab==='templates'?client.from('communication_templates').select('*',{count:'exact'}).eq('organization_id',org).order('created_at',{ascending:false}).order('id').range((page-1)*size,page*size-1):empty,
 tab==='queue'?client.from('communication_candidates').select('*').eq('organization_id',org).order('business_date',{ascending:false}).order('source_id').limit(500):empty,
 tab==='queue'?queue.order('created_at',{ascending:false}).order('id').range((page-1)*size,page*size-1):empty
 ])
 const messageIds=(messages.data??[]).map(m=>m.id)
 const events=messageIds.length?await client.from('communication_events').select('*').eq('organization_id',org).in('message_id',messageIds).order('occurred_at',{ascending:false}).limit(500):empty
 const failed=[parties,consents,templates,candidates,messages,events].some(q=>q.error),count=(tab==='queue'?messages.count:tab==='consents'?consents.count:templates.count)??0
 const partyName=(id:string)=>(parties.data??[]).find(p=>p.id===id)?.display_name??id.slice(0,8)
 const options=(candidates.data??[]).map(c=>({source_id:c.source_id,party_id:c.party_id,event_kind:c.event_kind,label:c.label+' · '+partyName(c.party_id)+' · '+c.business_date}))
 return <div className="shell"><aside><span className="brand">AGRODESPACHO</span><small>COMUNICACIONES EXTERNAS</small><nav><Link href={href('queue',1,'')}>Cola de comunicaciones</Link><Link href={href('consents',1,'')}>Consentimientos</Link><Link href={href('templates',1,'')}>Plantillas</Link><Link href={'/integration?org='+org}>Integración empresarial</Link></nav></aside><main className="workspace"><header><div><h1>WhatsApp y correo transaccional</h1><p>Autorización por titular, revisión de contenido y seguimiento de evidencias.</p></div><Link href={href(tab,page)}>Actualizar</Link></header>
 <section className="panel"><p>Solo comunicaciones de operaciones existentes. No se envían campañas, no se importan listas de números y no se deduce autorización de un contacto registrado. El envío automático está desactivado; los estados externos requieren evidencia. Un mensaje listo no significa enviado.</p></section>
 {failed?<section className="panel"><p role="alert">No se pudo verificar la información. Operaciones deshabilitadas.</p></section>:<>
 {tab==='consents'&&<>{admin&&<section className="panel"><h2>Nueva autorización</h2><ConsentForm org={org} parties={parties.data??[]}/></section>}<section className="panel"><h2>Autorizaciones ({count})</h2>{(consents.data??[]).map(c=><details className="op-record" key={c.id+':'+c.revision}><summary>{partyName(c.party_id)} · {channelLabels[c.channel]} · {states[c.status]}</summary><p>{mask(c.address)} · {c.purpose==='logistics'?'Logística':'Liquidaciones'} · revisión {c.revision}</p><p>Soporte: {c.evidence_reference}</p>{admin&&<ConsentForm org={org} parties={parties.data??[]} existing={c}/>}</details>)}</section></>}
 {tab==='templates'&&<>{admin&&<section className="panel"><h2>Nueva plantilla</h2><TemplateForm org={org}/></section>}<section className="panel"><h2>Plantillas ({count})</h2>{(templates.data??[]).map(t=><details className="op-record" key={t.id+':'+t.status}><summary>{eventLabels[t.event_kind]} · {channelLabels[t.channel]} · {states[t.status]}</summary><p>{t.provider_name} · {t.language_code}</p><p style={{whiteSpace:'pre-wrap'}}>{t.body}</p><p>Soporte: {t.approval_reference} · {t.review_note??'Sin revisión'}</p>{admin&&t.status==='draft'&&t.created_by!==user.id&&<div className="op-grid"><CommunicationDecision org={org} id={t.id} action="communication.template_review" decision="approved" label="Aprobar plantilla"/><CommunicationDecision org={org} id={t.id} action="communication.template_review" decision="rejected" label="Rechazar plantilla"/></div>}{admin&&t.status==='approved'&&<CommunicationDecision org={org} id={t.id} action="communication.template_retire" label="Retirar plantilla"/>}</details>)}</section></>}
 {tab==='queue'&&<><section className="panel"><h2>Preparar comunicación</h2><PrepareCommunication org={org} candidates={options}/></section><section className="panel"><h2>Cola ({count})</h2><form method="get"><input type="hidden" name="org" value={org}/><input type="hidden" name="tab" value="queue"/><label>Estado<select name="state" defaultValue={state}><option value="">Todos</option>{['draft','ready','cancelled','manual_dispatched','accepted','delivered','read','failed','uncertain'].map(s=><option key={s} value={s}>{states[s]}</option>)}</select></label><button>Consultar</button></form>
 {(messages.data??[]).map(m=><details className="op-record" key={m.id+':'+m.status}><summary>{eventLabels[m.event_kind]} · {partyName(m.party_id)} · {states[m.status]}</summary><p>{channelLabels[m.channel]} · {mask(m.recipient_address)} · Consentimiento v{m.consent_revision}</p><p style={{whiteSpace:'pre-wrap'}}>{m.rendered_body}</p><p>Plantilla: {m.template_snapshot?.provider_name} · {m.review_note??'Sin revisión'}</p>
 {admin&&m.status==='draft'&&m.created_by!==user.id&&<div className="op-grid"><CommunicationDecision org={org} id={m.id} action="communication.review" decision="ready" label="Aprobar para gestión externa"/><CommunicationDecision org={org} id={m.id} action="communication.review" decision="cancelled" label="Rechazar borrador"/></div>}
 {['draft','ready'].includes(m.status)&&<CommunicationDecision org={org} id={m.id} action="communication.cancel" label="Cancelar comunicación"/>}
 {admin&&m.status==='ready'&&<><p>Registra únicamente una comunicación efectivamente realizada por el canal autorizado, previa verificación del consentimiento y de la operación. No se inicia un envío desde esta pantalla.</p><CommunicationDecision org={org} id={m.id} action="communication.manual" label="Registrar envío externo efectuado" external/></>}
 {admin&&['manual_dispatched','uncertain','accepted','delivered'].includes(m.status)&&<CommunicationDecision org={org} id={m.id} action="communication.external_status" label="Registrar estado comprobado" external options={m.status==='delivered'?['read']:m.status==='accepted'?['delivered','read','failed']:['accepted','delivered','read','failed']}/>}
 <h3>Historial</h3>{(events.data??[]).filter(e=>e.message_id===m.id).map(e=><p key={e.id}>{states[e.event_kind]} · {e.occurred_at} · {e.origin} · {e.evidence_reference}</p>)}</details>)}</section></>}
 {!count&&<p>Sin registros en esta consulta.</p>}<div className="op-buttons">{page>1&&<Link href={href(tab,page-1)}>Anterior</Link>}<span>Página {page}</span>{page*size<count&&<Link href={href(tab,page+1)}>Siguiente</Link>}</div></>}
 </main></div>
}
