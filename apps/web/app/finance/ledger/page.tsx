import Link from 'next/link'
import {redirect} from 'next/navigation'
import {supabase} from '../../../lib/supabase'
import {FinanceTransition} from '../../../features/finance/forms'
import {AccountForm,CenterForm,PeriodForm,RuleForm,CashMapForm,ManualVoucher,SourceVoucher,ReverseVoucher,type LedgerAccount,type Center} from '../../../features/ledger/forms'
import {purposes,classes} from '../../../features/ledger/catalog'
import '../../operations/operations.css'
export const dynamic='force-dynamic'
type Voucher={id:string;voucher_no:number|null;business_date:string;description:string;currency_code:string;source_kind:string;status:string;created_by:string;review_note:string|null;reverse_of:string|null}
type Line={id:string;account_id:string;line_no:number;debit:number;credit:number;party_id:string|null;cost_center_id:string|null;memo:string|null}
type Totals={voucher_id:string;debit:number;credit:number;line_count:number}
type Period={id:string;month_start:string;status:string}
type Rule={purpose:string;account_id:string}
type CashMap={cash_account_id:string;account_id:string}
type Source={source_kind:string;source_id:string;business_date:string;currency_code:string;amount:number;label:string}
type Balance={account_id:string;code:string;account_name:string;account_class:string;normal_side:string;currency_code:string;debit:number;credit:number;net_debit:number}
type Journal=Balance&{voucher_id:string;voucher_no:number;business_date:string;description:string;line_id:string;party_id:string|null;cost_center_id:string|null}
const tabs=[['settings','Parametrización'],['sources','Operaciones pendientes'],['vouchers','Comprobantes'],['journal','Libro diario y mayor'],['balances','Balance de comprobación']] as const
const statuses:Record<string,string>={draft:'Borrador',posted:'Contabilizado',rejected:'Rechazado'}
const sourceNames:Record<string,string>={manual:'Manual',treasury:'Tesorería',receivable:'Cartera',producer:'Productor',advance_application:'Aplicación anticipo',transport:'Transporte',reversal:'Reversión',inventory_capital:'Capitalización inventario',inventory_sale:'Costo de venta',inventory_loss:'Pérdida inventario',commission_income:'Ingreso comisión'}
const currency=(n:number|null|undefined,c:string)=>n==null?'—':new Intl.NumberFormat('es-CO',{style:'currency',currency:c,minimumFractionDigits:2,maximumFractionDigits:2}).format(n)
export default async function LedgerPage({searchParams}:{searchParams:Promise<{org?:string;tab?:string;page?:string;voucher?:string;period?:string;account?:string}>}){
 const params=await searchParams,client=await supabase()
 const {data:{user}}=await client.auth.getUser()
 if(!user)redirect('/')
 const {data:members,error:memberError}=await client.from('memberships').select('organization_id,role').eq('user_id',user.id).eq('active',true).in('role',['owner','admin','accountant'])
 const member=members?.find(m=>m.organization_id===params.org)||(!params.org?members?.[0]:undefined)
 if(memberError)return <main className="workspace"><p role="alert">No se pudieron verificar permisos.</p><Link href="/">Volver</Link></main>
 if(!member)redirect('/')
 const org=member.organization_id,admin=['owner','admin'].includes(member.role)
 const {data:company,error:companyError}=await client.from('organizations').select('name,timezone,currency_code').eq('id',org).single()
 if(companyError||!company)return <main className="workspace"><p role="alert">No se pudo consultar la empresa.</p><Link href="/">Volver</Link></main>
 const parts=new Intl.DateTimeFormat('en-CA',{timeZone:company.timezone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()),today=['year','month','day'].map(k=>parts.find(p=>p.type===k)?.value).join('-')
 const tab=tabs.find(([k])=>k===params.tab)?.[0]??'vouchers',page=Math.max(1,Math.min(10000,Number.isSafeInteger(Number(params.page))?Number(params.page):1)),size=25
 const href=(t:string,p=1,extra='')=>'/finance/ledger?org='+encodeURIComponent(org)+'&tab='+t+'&page='+p+extra
 const empty=Promise.resolve({data:[],error:null,count:null})
 const [accountsQ,periodsQ,centersQ,rulesQ,mapsQ,branchesQ,cashQ,partiesQ]=await Promise.all([
 client.from('ledger_accounts').select('id,parent_id,code,name,account_class,normal_side,is_postable,active').eq('organization_id',org).order('code').limit(1000),
 client.from('ledger_periods').select('id,month_start,status').eq('organization_id',org).order('month_start',{ascending:false}).limit(500),
 client.from('cost_centers').select('id,code,name,active').eq('organization_id',org).order('code').limit(500),
 client.from('ledger_rules').select('purpose,account_id').eq('organization_id',org),
 client.from('ledger_cash_maps').select('cash_account_id,account_id').eq('organization_id',org).limit(500),
 tab==='settings'?client.from('branches').select('id,name').eq('organization_id',org).eq('active',true).limit(500):empty,
 tab==='settings'?client.from('cash_accounts').select('id,name,currency_code').eq('organization_id',org).eq('active',true).limit(500):empty,
 tab==='vouchers'?client.from('parties').select('id,display_name').eq('organization_id',org).eq('active',true).order('display_name').limit(1000):empty
 ])
 const accounts=(accountsQ.data??[]) as LedgerAccount[],periods=(periodsQ.data??[]) as Period[],centers=(centersQ.data??[]) as Center[],rules=(rulesQ.data??[]) as Rule[],maps=(mapsQ.data??[]) as CashMap[]
 const selectedPeriod=periods.find(p=>p.id===params.period),selectedAccount=accounts.find(a=>a.id===params.account)
 const controlled=new Set([...maps.map(m=>m.account_id),...rules.filter(r=>['customer_ar','producer_ap','producer_advance','transport_ap','transport_advance','inventory_asset','cost_of_sales','inventory_loss','commission_income'].includes(r.purpose)).map(r=>r.account_id)])
 const mapped=new Set([...maps.map(m=>m.account_id),...rules.map(r=>r.account_id)])
 let jq=client.from('ledger_journal').select('*',{count:'exact'}).eq('organization_id',org)
 if(selectedPeriod)jq=jq.eq('period_id',selectedPeriod.id)
 if(selectedAccount)jq=jq.eq('account_id',selectedAccount.id)
 let bq=client.from(selectedPeriod?'ledger_trial_balance':'ledger_account_balances').select('*',{count:'exact'}).eq('organization_id',org)
 if(selectedPeriod)bq=bq.eq('period_id',selectedPeriod.id)
 const [vouchersQ,sourcesQ,journalQ,balancesQ]=await Promise.all([
 tab==='vouchers'?client.from('ledger_vouchers').select('id,voucher_no,business_date,description,currency_code,source_kind,status,created_by,review_note,reverse_of',{count:'exact'}).eq('organization_id',org).order('created_at',{ascending:false}).order('id').range((page-1)*size,page*size-1):empty,
 tab==='sources'?client.from('ledger_pending_sources').select('*',{count:'exact'}).eq('organization_id',org).order('business_date').order('source_id').range((page-1)*size,page*size-1):empty,
 tab==='journal'?jq.order('business_date').order('voucher_no').order('line_no').range((page-1)*size,page*size-1):empty,
 tab==='balances'?bq.order('code').range((page-1)*size,page*size-1):empty
 ])
 const vouchers=(vouchersQ.data??[]) as Voucher[],selected=vouchers.find(v=>v.id===params.voucher)
 const [totalsQ,linesQ,reverseQ]=await Promise.all([
 vouchers.length?client.from('ledger_voucher_totals').select('voucher_id,debit,credit,line_count').eq('organization_id',org).in('voucher_id',vouchers.map(v=>v.id)):empty,
 selected?client.from('ledger_lines').select('id,account_id,line_no,debit,credit,party_id,cost_center_id,memo').eq('organization_id',org).eq('voucher_id',selected.id).order('line_no').limit(1000):empty,
 selected?client.from('ledger_vouchers').select('id').eq('organization_id',org).eq('reverse_of',selected.id).neq('status','rejected').limit(1):empty
 ])
 const totals=(totalsQ.data??[]) as Totals[],lines=(linesQ.data??[]) as Line[],sources=(sourcesQ.data??[]) as Source[],journal=(journalQ.data??[]) as Journal[],balances=(balancesQ.data??[]) as Balance[]
 const error=[accountsQ,periodsQ,centersQ,rulesQ,mapsQ,branchesQ,cashQ,partiesQ,vouchersQ,sourcesQ,journalQ,balancesQ,totalsQ,linesQ,reverseQ].some(q=>q.error)
 const total=tab==='vouchers'?vouchersQ.count:tab==='sources'?sourcesQ.count:tab==='journal'?journalQ.count:balancesQ.count
 const suffix=(selectedPeriod?'&period='+selectedPeriod.id:'')+(selectedAccount?'&account='+selectedAccount.id:'')
 return <div className="shell"><aside><span className="brand">AGRODESPACHO</span><small>CONTABILIDAD GENERAL</small><nav><Link href={'/?org='+org}>Resumen</Link><Link href={'/finance/treasury?org='+org}>Tesorería</Link>{tabs.map(([key,label])=><Link key={key} aria-current={key===tab?'page':undefined} href={href(key)}>{label}</Link>)}<Link href={'/operations/costing?org='+org+'&tab=valuation'}>Valoración de inventarios</Link><Link href={'/finance/ledger/inventory?org='+org}>Inventario contable y resultados</Link><Link href={'/finance/tax?org='+org}>Gestión fiscal</Link></nav></aside><main className="workspace"><header><div><small>{company.name} · {company.currency_code}</small><h1>{tabs.find(t=>t[0]===tab)?.[1]}</h1><p className="muted">Partida doble · Registros internos · Control de períodos</p></div><Link href={'/?org='+org}>Volver al panel</Link></header>
 {error?<section className="panel"><p role="alert" className="error">No se pudieron consultar los datos contables. No se habilitarán operaciones incompletas.</p></section>:<>
 {tab==='settings'&&<><section className="panel"><h2>Catálogo contable</h2>{admin&&<AccountForm org={org} accounts={accounts}/>}<div className="table-wrap"><table><thead><tr>{['Código','Nombre','Clase','Naturaleza','Superior','Tipo'].map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{accounts.map(a=><tr key={a.id}><td>{a.code}</td><td>{a.name}</td><td>{classes.find(c=>c[0]===a.account_class)?.[1]}</td><td>{a.normal_side==='debit'?'Débito':'Crédito'}</td><td>{accounts.find(x=>x.id===a.parent_id)?.code??'—'}</td><td>{a.is_postable?'Movimiento':'Agrupadora'}</td></tr>)}</tbody></table></div></section>
 <section className="panel"><h2>Centros de costos</h2>{admin&&<CenterForm org={org} branches={(branchesQ.data??[]).map(b=>({value:b.id,label:b.name}))}/>}<div className="roadmap">{centers.map(c=><span key={c.id}>{c.code} · {c.name}</span>)}</div></section>
 <section className="panel"><h2>Períodos contables</h2>{admin&&<PeriodForm org={org} today={today}/>}<div>{periods.map(p=><details className="op-record" key={p.id}><summary>{p.month_start.slice(0,7)} · {p.status==='open'?'Abierto':'Cerrado'}</summary>{admin&&p.status==='open'&&p.month_start.slice(0,7)<today.slice(0,7)&&<FinanceTransition org={org} action="ledger.close" id={p.id} label="Cerrar período definitivamente" reason/>}</details>)}</div></section>
 <section className="panel"><h2>Reglas de contabilización</h2><p className="muted">Parametriza con un contador. Las cuentas puente de compras y consignación requieren regularización contable; no sustituyen impuestos ni regularizaciones de ajustes y costos adicionales. El costo base y las comisiones se procesan en Inventario contable y resultados.</p>{admin&&<RuleForm org={org} accounts={accounts.filter(a=>!mapped.has(a.id))} configured={rules.map(r=>r.purpose)}/>}<div>{purposes.map(([k,label])=><p key={k}>{label}: {accounts.find(a=>a.id===rules.find(r=>r.purpose===k)?.account_id)?.code??'Sin configurar'}</p>)}</div>{admin&&<CashMapForm org={org} accounts={accounts.filter(a=>!mapped.has(a.id))} cashAccounts={(cashQ.data??[]).filter(c=>!maps.some(m=>m.cash_account_id===c.id)).map(c=>({value:c.id,label:c.name+' · '+c.currency_code}))}/>}<p>{maps.length} cuentas de tesorería vinculadas.</p></section></>}
 {tab==='sources'&&<section className="panel"><h2>Operaciones listas para generar comprobante</h2><p className="muted">El sistema toma el importe y la fecha directamente del documento de origen. Los borradores requieren revisión de otro usuario.</p>{!sources.length&&<p>No hay fuentes pendientes en esta consulta.</p>}{sources.map(s=><details className="op-record" key={s.source_kind+s.source_id}><summary>{s.business_date} · {sourceNames[s.source_kind]} · {currency(s.amount,s.currency_code)}</summary><p>{s.label}</p><SourceVoucher org={org} sourceKind={s.source_kind} sourceId={s.source_id}/></details>)}</section>}
 {tab==='vouchers'&&<><section className="panel"><h2>Nuevo comprobante manual</h2><ManualVoucher org={org} accounts={accounts.filter(a=>a.active&&a.is_postable&&!controlled.has(a.id))} centers={centers} parties={(partiesQ.data??[]).map(p=>({value:p.id,label:p.display_name}))} today={today}/></section><section className="panel"><h2>Comprobantes y aprobaciones</h2>{vouchers.map(v=>{const t=totals.find(x=>x.voucher_id===v.id);return <div className="op-record" key={v.id}><p><Link href={href('vouchers',page,'&voucher='+v.id)}>{v.voucher_no?'N.º '+v.voucher_no:v.id.slice(0,8)} · {v.business_date} · {sourceNames[v.source_kind]} · {statuses[v.status]} · {currency(t?.debit,v.currency_code)}</Link></p><p>{v.description}</p></div>})}
 {selected&&<section className="op-stop"><h3>Detalle del comprobante</h3><p>{selected.description} · {statuses[selected.status]}</p><div className="table-wrap"><table><thead><tr>{['Línea','Cuenta','Débito','Crédito','Tercero','Centro','Detalle'].map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{lines.map(l=><tr key={l.id}><td>{l.line_no}</td><td>{accounts.find(a=>a.id===l.account_id)?.code??l.account_id.slice(0,8)}</td><td>{currency(l.debit,selected.currency_code)}</td><td>{currency(l.credit,selected.currency_code)}</td><td>{(partiesQ.data??[]).find(p=>p.id===l.party_id)?.display_name??'—'}</td><td>{centers.find(c=>c.id===l.cost_center_id)?.code??'—'}</td><td>{l.memo??'—'}</td></tr>)}</tbody></table></div><p>Débitos {currency(totals.find(t=>t.voucher_id===selected.id)?.debit,selected.currency_code)} · Créditos {currency(totals.find(t=>t.voucher_id===selected.id)?.credit,selected.currency_code)}</p>{selected.review_note&&<p>{selected.review_note}</p>}{selected.status==='draft'&&<div className="op-grid"><FinanceTransition org={org} id={selected.id} action="ledger.post" label="Aprobar y contabilizar" disabled={selected.created_by===user.id}/><FinanceTransition org={org} id={selected.id} action="ledger.reject" label="Rechazar" reason disabled={selected.created_by===user.id}/></div>}{selected.status==='posted'&&selected.source_kind==='manual'&&!reverseQ.data?.length&&<ReverseVoucher org={org} id={selected.id} today={today}/>}</section>}</section></>}
 {(tab==='journal'||tab==='balances')&&<section className="panel"><h2>Filtros del informe</h2><div className="companies"><Link href={href(tab)}>Todos los períodos</Link>{periods.slice(0,24).map(p=><Link className={selectedPeriod?.id===p.id?'selected':''} key={p.id} href={href(tab,1,'&period='+p.id)}>{p.month_start.slice(0,7)}</Link>)}</div>{tab==='journal'&&<form action="/finance/ledger" method="get"><input type="hidden" name="org" value={org}/><input type="hidden" name="tab" value="journal"/>{selectedPeriod&&<input type="hidden" name="period" value={selectedPeriod.id}/>}<label>Cuenta del libro mayor<select name="account" defaultValue={selectedAccount?.id??''}><option value="">Todas las cuentas</option>{accounts.filter(a=>a.is_postable).map(a=><option key={a.id} value={a.id}>{a.code} · {a.name}</option>)}</select></label><button>Consultar</button></form>}</section>}
 {tab==='journal'&&<section className="panel"><h2>{selectedAccount?'Libro mayor · '+selectedAccount.code:'Libro diario'}</h2><div className="table-wrap"><table><thead><tr>{['Fecha','Comprobante','Cuenta','Concepto','Débito','Crédito'].map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{journal.map(j=><tr key={j.line_id}><td>{j.business_date}</td><td>{j.voucher_no}</td><td>{j.code} · {j.account_name}</td><td>{j.description}</td><td>{currency(j.debit,j.currency_code)}</td><td>{currency(j.credit,j.currency_code)}</td></tr>)}</tbody></table></div></section>}
 {tab==='balances'&&<section className="panel"><h2>{selectedPeriod?'Movimientos del período':'Balance acumulado de movimientos'}</h2><p className="muted">Incluye exclusivamente comprobantes contabilizados. Para un período seleccionado se muestran movimientos netos de ese mes, no saldos iniciales acumulados.</p><div className="table-wrap"><table><thead><tr>{['Código','Cuenta','Débitos','Créditos','Saldo débito','Saldo crédito'].map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{balances.map(b=><tr key={b.account_id}><td>{b.code}</td><td>{b.account_name}</td><td>{currency(b.debit,b.currency_code)}</td><td>{currency(b.credit,b.currency_code)}</td><td>{currency(Math.max(0,Number(b.net_debit)),b.currency_code)}</td><td>{currency(Math.max(0,-Number(b.net_debit)),b.currency_code)}</td></tr>)}</tbody></table></div></section>}
 {tab!=='settings'&&<section className="panel"><div className="op-buttons">{page>1&&<Link href={href(tab,page-1,suffix)}>Página anterior</Link>}<span>Página {page} · {total??0} registros</span>{page*size<(total??0)&&<Link href={href(tab,page+1,suffix)}>Siguiente página</Link>}</div></section>}</>}</main></div>
}
