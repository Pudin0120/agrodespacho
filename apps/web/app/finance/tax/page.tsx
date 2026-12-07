import Link from 'next/link'
import {EcosystemHero,ControlStatus,InspectionFacts,ComplianceBoundary} from '../../../features/design/nexus-ecosystem'
import {NexusDataTable} from '../../../features/design/nexus-data-table'
import {formatFinancialAmount} from '../../../features/finance/financial-model.mjs'
import {redirect} from 'next/navigation'
import {supabase} from '../../../lib/supabase'
import {FinanceTransition} from '../../../features/finance/forms'
import {ProfileForm,UnitForm,RuleForm,AssessmentForm,type TaxRule,type TaxSource} from '../../../features/tax/forms'
import '../../operations/operations.css'
export const dynamic='force-dynamic'
const tabs=[['profiles','Perfiles fiscales'],['units','UVT'],['rules','Reglas fiscales'],['assessments','Evaluaciones'],['summary','Consolidado mensual'],['documents','Revisión documental']] as const
const tables={profiles:'tax_profiles',units:'tax_reference_units',rules:'tax_rules',assessments:'tax_assessments',summary:'tax_monthly_review',documents:'tax_document_review_queue'}
const state:Record<string,string>={draft:'Por aprobar',approved:'Aprobado',rejected:'Rechazado',applicable:'Aplicable',excluded:'No aplicable',prior_collected:'Recaudo anterior acreditado',review_profile:'Verificar perfil fiscal',review_support_document:'Revisar documento soporte',review_supplier_invoice:'Revisar factura del proveedor',review_sales_document:'Revisar documento de venta'}
const types:Record<string,string>={vat:'IVA',income_withholding:'Retención en renta',ica_withholding:'ReteICA',potato_levy:'Cuota fomento papa',other:'Otro'}
const money=(n:number|null|undefined)=>n==null?'—':new Intl.NumberFormat('es-CO',{style:'currency',currency:'COP',minimumFractionDigits:2}).format(n)
type Reviewable={id:string;status:string;created_by:string;review_note:string|null}
type Profile=Reviewable&{party_id:string|null;valid_from:string;valid_to:string|null;regime:string;vat_status:string;invoice_status:string;withholding_agent:string;self_withholder:string;municipality_code:string|null;responsibilities:string[];evidence_reference:string}
type Unit=Reviewable&{tax_year:number;amount_cop:number;legal_reference:string}
type Assessment=Reviewable&{source_kind:string;source_id:string;party_id:string;business_date:string;tax_kind:string;jurisdiction:string;decision:string;original_base:number;threshold_cop:number;taxable_base:number;rate_percent:number;amount:number;evidence_reference:string;decision_reason:string}
type Summary={month_start:string;tax_kind:string;jurisdiction:string;approved_count:number;pending_count:number;prior_collected_count:number;reviewed_amount:number|null;pending_amount:number|null}
type Document={source_kind:string;source_id:string;party_id:string;business_date:string;label:string;gross_amount:number;invoice_status:string|null;document_route:string}
export default async function TaxPage({searchParams}:{searchParams:Promise<{org?:string;tab?:string;page?:string}>}){
 const params=await searchParams,client=await supabase(),{data:{user}}=await client.auth.getUser()
 if(!user)redirect('/')
 const userId=user.id
 const {data:members,error:membershipError}=await client.from('memberships').select('organization_id,role').eq('user_id',user.id).eq('active',true).in('role',['owner','admin','accountant'])
 const member=members?.find(m=>m.organization_id===params.org)||(!params.org?members?.[0]:undefined)
 if(membershipError)return <main className="workspace"><p role="alert">No se pudieron verificar permisos.</p><Link href="/">Volver</Link></main>
 if(!member)redirect('/')
 const org=member.organization_id
 const {data:company,error:companyError}=await client.from('organizations').select('name,timezone,currency_code').eq('id',org).single()
 if(companyError||!company)return <main className="workspace"><p role="alert">No se pudo consultar la empresa.</p><Link href="/">Volver</Link></main>
 const parts=new Intl.DateTimeFormat('en-CA',{timeZone:company.timezone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()),today=['year','month','day'].map(k=>parts.find(p=>p.type===k)?.value).join('-')
 const tab=tabs.find(t=>t[0]===params.tab)?.[0]??'assessments',page=Math.max(1,Math.min(10000,Number.isSafeInteger(Number(params.page))?Number(params.page):1)),size=25
 const href=(t:string,p=1)=>'/finance/tax?org='+encodeURIComponent(org)+'&tab='+t+'&page='+p
 const empty=Promise.resolve({data:[],error:null,count:null})
 let q=client.from(tables[tab]).select('*',{count:'exact'}).eq('organization_id',org)
 q=tab==='summary'?q.order('month_start',{ascending:false}).order('tax_kind').order('jurisdiction'):tab==='documents'?q.order('business_date',{ascending:false}).order('source_id'):q.order('created_at',{ascending:false}).order('id')
 const [rowsQ,partiesQ,productsQ,sourcesQ,rulesQ]=await Promise.all([q.range((page-1)*size,page*size-1),
 ['profiles','assessments','documents'].includes(tab)?client.from('parties').select('id,display_name').eq('organization_id',org).order('display_name').limit(1000):empty,
 tab==='rules'?client.from('products').select('id,name').eq('organization_id',org).order('name').limit(1000):empty,
 tab==='assessments'?client.from('tax_source_documents').select('*').eq('organization_id',org).order('business_date',{ascending:false}).limit(500):empty,
 tab==='assessments'?client.from('tax_rules').select('*').eq('organization_id',org).eq('status','approved').order('code').limit(500):empty])
 const rows=rowsQ.data??[],names=Object.fromEntries((partiesQ.data??[]).map(p=>[p.id,p.display_name]))
 const error=[rowsQ,partiesQ,productsQ,sourcesQ,rulesQ].some(x=>x.error)
 function review(r:Reviewable,prefix:string){return r.status==='draft'?<div className="op-grid"><FinanceTransition org={org} id={r.id} action={prefix+'.approve'} label="Aprobar" disabled={r.created_by===userId}/><FinanceTransition org={org} id={r.id} action={prefix+'.reject'} label="Rechazar" reason disabled={r.created_by===userId}/></div>:r.review_note?<p>Revisión: {r.review_note}</p>:null}
 return <div className="shell"><aside><span className="brand">AGRODESPACHO</span><small>GESTIÓN FISCAL COLOMBIA</small><nav><Link href={'/?org='+org}>Resumen</Link><Link href={'/finance/ledger?org='+org}>Contabilidad</Link>{tabs.map(([k,l])=><Link key={k} aria-current={tab===k?'page':undefined} href={href(k)}>{l}</Link>)}<Link href={'/finance/tax/obligations?org='+org}>Obligaciones fiscales</Link><Link href={'/finance/tax/potato?org='+org}>Cuota de fomento de la papa</Link><Link href={'/finance/documents?org='+org}>Documentos comerciales</Link></nav></aside><main className="workspace"><header><div><small>{company.name} · {company.currency_code}</small><h1>{tabs.find(t=>t[0]===tab)?.[1]}</h1><p className="muted">Evaluaciones fiscales con evidencia y revisión independiente</p></div><Link href={'/finance/treasury?org='+org}>Tesorería</Link></header>
 {company.currency_code!=='COP'?<section className="panel"><p>El módulo fiscal inicial requiere una organización en COP.</p></section>:error?<section className="panel"><p role="alert">No se pudieron consultar los datos fiscales. Operaciones deshabilitadas.</p></section>:<>
 <EcosystemHero area="fiscal" eyebrow="TAX GOVERNANCE" title="Evaluaciones tributarias con evidencia." description="Perfiles, unidades de referencia, reglas y evaluaciones sujetas a revisión independiente. No es una declaración." metrics={[{label:'Registros del filtro',value:rowsQ.count},{label:'Vista',value:tabs.find(t=>t[0]===tab)?.[1]},{label:'Moneda',value:company.currency_code}]} action={{href:'/finance/tax/obligations?org='+org,label:'Obligaciones fiscales'}}/><ComplianceBoundary mode="internal"/><section className="panel"><p className="muted">Módulo de evaluación, no de declaración. Los descuentos y pagos aprobados se gestionan en Obligaciones fiscales. Usa normas, fechas y bases verificadas por el responsable tributario. No modifica saldos operativos, no emite documentos DIAN y no presume que todas las obligaciones estén cubiertas.</p>
 {tab==='profiles'&&<ProfileForm org={org} parties={(partiesQ.data??[]).map(p=>({value:p.id,label:p.display_name}))} today={today}/>}
 {tab==='units'&&<UnitForm org={org} today={today}/>}
 {tab==='rules'&&<RuleForm org={org} products={(productsQ.data??[]).map(p=>({value:p.id,label:p.name}))} today={today}/>}
 {tab==='assessments'&&<AssessmentForm org={org} sources={(sourcesQ.data??[]) as TaxSource[]} rules={(rulesQ.data??[]) as TaxRule[]} partyNames={names}/>}
 </section><section className="panel"><h2>Historial y revisión</h2>{!rows.length&&<p>No existen registros en esta consulta.</p>}
 {tab==='profiles'&&(rows as Profile[]).map(r=><details className="op-record" key={r.id}><summary>{r.party_id?names[r.party_id]??r.party_id.slice(0,8):'Empresa actual'} · {r.valid_from} a {r.valid_to??'sin fecha final'} · {state[r.status]}</summary><p>Régimen {r.regime} · IVA {r.vat_status} · Facturación {r.invoice_status} · Retenedor {r.withholding_agent} · Autorretenedor {r.self_withholder}</p><p>Municipio {r.municipality_code??'—'} · Responsabilidades {r.responsibilities.join(', ')||'—'} · Evidencia {r.evidence_reference}</p>{review(r,'tax.profile')}</details>)}
 {tab==='units'&&(rows as Unit[]).map(r=><details className="op-record" key={r.id}><summary>UVT {r.tax_year} · {money(r.amount_cop)} · {state[r.status]}</summary><p>{r.legal_reference}</p>{review(r,'tax.unit')}</details>)}
 {tab==='rules'&&(rows as TaxRule[]).map(r=><details className="op-record" key={r.id}><summary>{r.code} · {r.name} · {r.rate_percent}% · {state[r.status]}</summary><p>{types[r.tax_kind]} · {r.jurisdiction} · {r.source_kind} · Base {r.base_kind}</p><p>Vigencia {r.valid_from} a {r.valid_to??'sin fecha final'} · Umbral {r.threshold} {r.threshold_unit} · {r.threshold_mode}</p><p>{r.legal_reference}</p>{review(r,'tax.rule')}</details>)}
 {tab==='assessments'&&(rows as Assessment[]).map(r=><details className="op-record" key={r.id}><summary>{r.business_date} · {types[r.tax_kind]} · {names[r.party_id]??r.party_id.slice(0,8)} · {money(r.amount)} · {state[r.status]}</summary><p>Fuente {r.source_kind} · {r.source_id.slice(0,8)} · Jurisdicción {r.jurisdiction}</p><p>Base original {money(r.original_base)} · Umbral {money(r.threshold_cop)} · Base gravable {money(r.taxable_base)} · Tarifa {r.rate_percent}%</p><p>{state[r.decision]} · {r.decision_reason} · Evidencia {r.evidence_reference}</p>{review(r,'tax.assess')}</details>)}
 {tab==='summary'&&<NexusDataTable label="Consolidado mensual de evaluaciones" scope="Página actual; valores COP por concepto y jurisdicción." columns={[{label:'Mes'},{label:'Concepto'},{label:'Jurisdicción'},{label:'Aprobadas',numeric:true},{label:'Por revisar',numeric:true},{label:'Recaudo previo',numeric:true},{label:'Valor revisado',numeric:true},{label:'Valor pendiente',numeric:true}]} rows={(rows as Summary[]).map(r=>({id:r.month_start+r.tax_kind+r.jurisdiction,search:[r.month_start,types[r.tax_kind],r.jurisdiction].join(' '),cells:[r.month_start.slice(0,7),types[r.tax_kind],r.jurisdiction,r.approved_count,r.pending_count,r.prior_collected_count,formatFinancialAmount(r.reviewed_amount,'COP'),formatFinancialAmount(r.pending_amount,'COP')]}))}/>}
 {tab==='documents'&&<><NexusDataTable label="Revisión documental" scope="Página actual; clasificación preliminar, no emisión fiscal." columns={[{"label":"Fecha"},{"label":"Origen"},{"label":"Tercero"},{"label":"Importe bruto","numeric":true},{"label":"Revisión sugerida"}]} rows={(rows as Document[]).map(r=>({id:r.source_kind+r.source_id,search:[r.business_date,r.label,r.source_id,names[r.party_id]??r.party_id,state[r.document_route]??r.document_route].join(' '),cells:[r.business_date,r.label+' · '+r.source_id.slice(0,8),names[r.party_id]??r.party_id.slice(0,8),money(r.gross_amount),state[r.document_route]??r.document_route]}))}/><p className="muted">La clasificación es preliminar. Verifica si corresponde documento soporte, factura u otro documento según cada operación.</p></>}
 </section><section className="panel"><div className="op-buttons">{page>1&&<Link href={href(tab,page-1)}>Anterior</Link>}<span>Página {page} · {rowsQ.count??0} registros</span>{page*size<(rowsQ.count??0)&&<Link href={href(tab,page+1)}>Siguiente</Link>}</div><small>Listas auxiliares limitadas; los cálculos y permisos definitivos se verifican en PostgreSQL.</small></section></>}</main></div>
}
