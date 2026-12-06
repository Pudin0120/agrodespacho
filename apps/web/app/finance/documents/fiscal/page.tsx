import Link from 'next/link'
import {redirect} from 'next/navigation'
import {supabase} from '../../../../lib/supabase'
import {ProductTaxRule,FiscalReview,FiscalCalculate} from '../../../../features/documents/fiscal-forms'
import '../../../operations/operations.css'
export const dynamic='force-dynamic'
const labels:Record<string,string>={taxed:'Gravado',exempt:'Exento',excluded:'Excluido',draft:'Pendiente',approved:'Aprobado',rejected:'Rechazado',cancelled:'Cancelado',unsupported_kind:'Tipo documental todavía no soportado',tax_reviewed:'Desglose revisado',review_pending:'Pendiente de revisión',missing_product_rule:'Falta regla vigente',calculation_pending:'Listo para calcular'}
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const money=(v:number|string|null|undefined)=>v==null?'—':new Intl.NumberFormat('es-CO',{style:'currency',currency:'COP',minimumFractionDigits:2,maximumFractionDigits:2}).format(Number(v))
type Item={line_id:string;line_no:number;description:string;quantity:string;unit:string;commercial_unit_price:string;commercial_total:string;net_amount:string;vat_amount:string;treatment:string;vat_rate:string;rule_id:string;legal_reference:string}
export default async function Fiscal({searchParams}:{searchParams:Promise<{org?:string;tab?:string;document?:string;page?:string;product?:string}>}){
 const params=await searchParams,client=await supabase(),{data:{user}}=await client.auth.getUser()
 if(!user)redirect('/')
 const {data:members,error:memberError}=await client.from('memberships').select('organization_id,role').eq('user_id',user.id).eq('active',true).in('role',['owner','admin','accountant'])
 if(memberError)return <main className="workspace"><p role="alert">No se pudieron verificar permisos.</p></main>
 const member=members?.find(m=>m.organization_id===params.org)||(!params.org?members?.[0]:undefined)
 if(!member)redirect('/')
 const org=member.organization_id,tab=params.tab==='rules'?'rules':'documents',doc=params.document&&uuid.test(params.document)?params.document:'',product=params.product&&uuid.test(params.product)?params.product:''
 const n=Number(params.page),page=Number.isSafeInteger(n)&&n>0?Math.min(n,10000):1,size=25
 const href=(t=tab,p=1,d=doc,pr=product)=>'/finance/documents/fiscal?'+new URLSearchParams({org,tab:t,page:String(p),...(d?{document:d}:{}),...(pr?{product:pr}:{})})
 const empty=Promise.resolve({data:[],error:null,count:0})
 let ruleQuery=client.from('product_fiscal_rules').select('*',{count:'exact'}).eq('organization_id',org)
 if(product)ruleQuery=ruleQuery.eq('product_id',product)
 let docQuery=client.from('document_fiscal_readiness').select('*',{count:'exact'}).eq('organization_id',org)
 if(doc)docQuery=docQuery.eq('document_id',doc)
 const [company,products,rules,docs]=await Promise.all([
 client.from('organizations').select('timezone,currency_code').eq('id',org).single(),
 tab==='rules'?client.from('products').select('id,name,sku').eq('organization_id',org).eq('active',true).order('name').limit(500):empty,
 tab==='rules'?ruleQuery.order('created_at',{ascending:false}).order('id').range((page-1)*size,page*size-1):empty,
 tab==='documents'?docQuery.order('document_date',{ascending:false}).order('document_id').range((page-1)*size,page*size-1):empty
 ])
 const ids=(docs.data??[]).map(r=>r.calculation_id).filter(Boolean)
 const calculations=ids.length?await client.from('document_fiscal_calculations').select('*').eq('organization_id',org).in('id',ids):await empty
 const selected=doc?await client.from('document_fiscal_calculations').select('*').eq('organization_id',org).eq('document_id',doc).order('created_at',{ascending:false}).limit(50):await empty
 const failed=[company,products,rules,docs,calculations,selected].some(r=>r.error)||!company.data
 const parts=company.data?new Intl.DateTimeFormat('en-CA',{timeZone:company.data.timezone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()):[],today=['year','month','day'].map(k=>parts.find(x=>x.type===k)?.value).join('-')
 const count=(tab==='rules'?rules.count:docs.count)??0
 return <div className="shell"><aside><span className="brand">AGRODESPACHO</span><small>DESGLOSE FISCAL INTERNO</small><nav><Link href={href('documents',1,'','')}>Documentos comerciales</Link><Link href={href('rules',1,'','')}>Reglas por producto</Link><Link href={'/finance/documents?org='+org}>Preparación documental</Link><Link href={'/finance/documents/providers?org='+org}>Proveedores fiscales</Link><Link href={'/finance/documents/factus-preparation?org='+org}>Preparar facturas para Factus</Link></nav></aside><main className="workspace"><header><div><h1>Parametrización tributaria y desglose de facturas</h1><p>IVA por producto · revisión independiente · sin emisión fiscal</p></div><Link href={href(tab,page)}>Actualizar</Link></header>
 {failed?<section className="panel"><p role="alert">No se pudo completar la consulta. Operaciones deshabilitadas.</p></section>:company.data?.currency_code!=='COP'?<section className="panel"><p>Este módulo requiere moneda COP.</p></section>:<>
 <section className="panel"><p>El desglose solo admite ventas propias con total comercial que incluye el IVA aplicable. No cambia los saldos ni contabiliza impuestos. No genera XML, CUFE ni autorización fiscal. La emisión y los documentos de ajuste requieren una integración adicional revisada.</p></section>
 {tab==='rules'?<><section className="panel"><h2>Proponer tratamiento fiscal</h2><ProductTaxRule org={org} products={products.data??[]} today={today}/></section><section className="panel"><h2>Reglas por producto ({count})</h2><form method="get"><input type="hidden" name="org" value={org}/><input type="hidden" name="tab" value="rules"/><label>Producto<select name="product" defaultValue={product}><option value="">Todos</option>{(products.data??[]).map(r=><option key={r.id} value={r.id}>{r.sku} · {r.name}</option>)}</select></label><button>Filtrar</button></form>{(rules.data??[]).map(r=><details className="op-record" key={r.id+':'+r.status}><summary>{(products.data??[]).find(p=>p.id===r.product_id)?.name??r.product_id.slice(0,8)} · {labels[r.treatment]} · {r.vat_rate}% · {labels[r.status]}</summary><p>Vigencia {r.valid_from} a {r.valid_to}</p><p>Fundamento: {r.legal_reference}</p>{r.review_note&&<p>Revisión: {r.review_note}</p>}{r.status==='draft'&&(r.created_by!==user.id?<><FiscalReview org={org} id={r.id} kind="product_tax" decision="approved"/><FiscalReview org={org} id={r.id} kind="product_tax" decision="rejected"/></>:<p>Requiere revisión por otra persona.</p>)}</details>)}</section></>:<section className="panel"><h2>Documentos preparados ({count})</h2>{doc&&<Link href={href('documents',1,'','')}>Mostrar todos los documentos</Link>}{(docs.data??[]).map(r=>{const c=(calculations.data??[]).find(x=>x.id===r.calculation_id);return <details className="op-record" key={r.document_id+':'+r.readiness} open={doc===r.document_id}><summary>{r.internal_reference} · {money(r.base_amount)} · {labels[r.readiness]}</summary><p>{r.document_date} · {r.document_kind}</p>{r.readiness==='missing_product_rule'&&<Link href={href('rules',1,'','')}>Configurar reglas tributarias de los productos</Link>}{r.readiness==='calculation_pending'&&<FiscalCalculate org={org} id={r.document_id}/>}
 {c&&<><p>Total comercial {money(c.commercial_total)} · Base sin IVA {money(c.net_amount)} · IVA {money(c.vat_amount)}</p><div className="table-wrap"><table><thead><tr><th>Producto</th><th>Cantidad</th><th>Tratamiento</th><th>Base</th><th>IVA</th><th>Total</th></tr></thead><tbody>{(c.payload.items as Item[]).map(i=><tr key={i.line_id}><td>{i.description}<small>{i.legal_reference}</small></td><td>{i.quantity} {i.unit}</td><td>{labels[i.treatment]} {i.vat_rate}%</td><td>{money(i.net_amount)}</td><td>{money(i.vat_amount)}</td><td>{money(i.commercial_total)}</td></tr>)}</tbody></table></div><p>Huella: <code>{c.payload_sha256}</code></p>{c.status==='draft'&&c.created_by!==user.id&&<><FiscalReview org={org} id={c.id} kind="fiscal_calc" decision="approved"/><FiscalReview org={org} id={c.id} kind="fiscal_calc" decision="rejected"/></>}{c.status==='draft'&&<FiscalReview org={org} id={c.id} kind="fiscal_calc" decision="cancelled"/>}{c.review_note&&<p>Revisión: {c.review_note}</p>}</>}
 {r.readiness==='tax_reviewed'&&<Link href={'/finance/documents/factus-preparation?'+new URLSearchParams({org,document:r.document_id})}>Preparar representación Factus</Link>}<Link href={href('documents',1,r.document_id,'')}>Historial del cálculo</Link></details>})}{doc&&<div><h3>Historial de revisiones (últimas 50)</h3>{(selected.data??[]).map(c=><p key={c.id}>{c.created_at} · {labels[c.status]} · Base {money(c.net_amount)} · IVA {money(c.vat_amount)} · {c.review_note??'Sin revisión'}</p>)}</div>}</section>}
 {!count&&<p>No hay registros en esta consulta.</p>}<div className="op-buttons">{page>1&&<Link href={href(tab,page-1)}>Anterior</Link>}<span>Página {page}</span>{page*size<count&&<Link href={href(tab,page+1)}>Siguiente</Link>}</div></>}
 </main></div>
}
