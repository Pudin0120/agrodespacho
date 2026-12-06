import Link from 'next/link'
import {redirect} from 'next/navigation'
import {supabase} from '../../../lib/supabase'
import {BankImport} from '../../../features/treasury/bank-import'
import {GroupReconciliation,ReviewGroup} from '../../../features/treasury/group-forms'
import type {Statement,Journal} from '../../../features/treasury/forms'
import '../../operations/operations.css'
export const dynamic='force-dynamic'
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const money=(n:number|string,c:string)=>new Intl.NumberFormat('es-CO',{style:'currency',currency:c}).format(Number(n))
export default async function Reconciliation({searchParams}:{searchParams:Promise<{org?:string;account?:string;id?:string;page?:string;from?:string;to?:string}>}){
 const p=await searchParams,client=await supabase(),{data:{user}}=await client.auth.getUser()
 if(!user)redirect('/')
 const {data:members,error:memberError}=await client.from('memberships').select('organization_id,role').eq('user_id',user.id).eq('active',true).in('role',['owner','admin','accountant'])
 if(memberError)return <main className="workspace"><p role="alert">No se pudieron verificar los permisos.</p></main>
 const member=members?.find(m=>m.organization_id===p.org)||(!p.org?members?.[0]:undefined)
 if(!member)redirect('/')
 const org=member.organization_id,accountQuery=await client.from('cash_accounts').select('id,name,currency_code').eq('organization_id',org).eq('account_kind','bank').order('name').limit(500)
 const account=(accountQuery.data??[]).find(a=>a.id===p.account)||(!p.account?accountQuery.data?.[0]:undefined)
 const id=p.id&&uuid.test(p.id)?p.id:'',n=Number(p.page),page=Number.isSafeInteger(n)&&n>0?Math.min(n,10000):1,size=25
 const href=(a=account?.id??'',i='',pg=1)=>'/finance/reconciliation?'+new URLSearchParams({org,...(a?{account:a}:{}),...(i?{id:i}:{}),page:String(pg)})
 const empty=Promise.resolve({data:[],error:null,count:0})
 const [lines,movements,groups,selected]=await Promise.all([
 account?client.from('bank_group_available_lines').select('*',{count:'exact'}).eq('organization_id',org).eq('account_id',account.id).order('business_date',{ascending:false}).order('statement_id').limit(100):empty,
 account?client.from('bank_group_available_movements').select('*',{count:'exact'}).eq('organization_id',org).eq('account_id',account.id).order('business_date',{ascending:false}).order('movement_id').limit(100):empty,
 account?client.from('bank_groups').select('*',{count:'exact'}).eq('organization_id',org).eq('account_id',account.id).order('created_at',{ascending:false}).order('id').range((page-1)*size,page*size-1):empty,
 id&&account?client.from('bank_groups').select('*').eq('organization_id',org).eq('account_id',account.id).eq('id',id).maybeSingle():Promise.resolve({data:null,error:null})
 ])
 const imports=account?await client.from('bank_import_batches').select('id,source_label,row_count,total_in,total_out,created_at').eq('organization_id',org).eq('account_id',account.id).order('created_at',{ascending:false}).limit(25):await empty
 const g=selected.data
 const [gl,gm]=await Promise.all([g?client.from('bank_group_lines').select('statement_id').eq('organization_id',org).eq('group_id',g.id):empty,g?client.from('bank_group_movements').select('movement_id').eq('organization_id',org).eq('group_id',g.id):empty])
 const [sl,mv]=await Promise.all([(gl.data??[]).length?client.from('bank_reconciliation_queue').select('*').eq('organization_id',org).in('statement_id',(gl.data??[]).map(l=>l.statement_id)):empty,(gm.data??[]).length?client.from('cash_journal').select('*').eq('organization_id',org).in('movement_id',(gm.data??[]).map(m=>m.movement_id)):empty])
 const failed=[accountQuery,lines,movements,groups,selected,gl,gm,sl,mv,imports].some(r=>r.error)
 return <div className="shell"><aside><span className="brand">AGRODESPACHO</span><small>CONCILIACIÓN AGRUPADA</small><nav><Link href={'/finance/treasury?'+new URLSearchParams({org,tab:'reconciliation'})}>Conciliación individual y extractos</Link><Link href={'/finance/ledger?'+new URLSearchParams({org})}>Contabilidad</Link>{(accountQuery.data??[]).map(a=><Link key={a.id} href={href(a.id)}>{a.name}</Link>)}</nav></aside><main className="workspace"><header><div><h1>Conciliación bancaria agrupada</h1><p>Conciliación exacta de cobros y pagos registrados.</p></div><Link href={href()}>Actualizar</Link></header>
 {failed?<section className="panel"><p role="alert">No se pudo consultar la información financiera. Operaciones deshabilitadas.</p></section>:!account?<section className="panel"><p>Selecciona una cuenta bancaria.</p></section>:<>
 <section className="panel"><h2>Importar extracto bancario</h2><BankImport key={account.id} org={org} account={account.id}/><h3>Últimas 25 importaciones</h3>{(imports.data??[]).map(b=><div className="op-record" key={b.id}><strong>{b.source_label} · {b.row_count} registros</strong><p>Ingresos {money(b.total_in,account.currency_code)} · Egresos {money(b.total_out,account.currency_code)} · {b.created_at}</p><small>Referencia de importación: {b.id}</small></div>)}</section>
 <section className="panel"><h2>{account.name} · {account.currency_code}</h2><p>La propuesta aparta los registros hasta su revisión independiente. Solo una aprobación los marca como conciliados; no se registran pagos, cobros ni asientos contables adicionales.</p><p>Registros disponibles: {lines.count??0} líneas de extracto y {movements.count??0} movimientos. Se muestran hasta 100 de cada uno, por fecha reciente.</p><GroupReconciliation key={account.id} org={org} account={account.id} lines={(lines.data??[]) as Statement[]} movements={(movements.data??[]) as Journal[]}/></section>
 <section className="panel"><h2>Historial de propuestas ({groups.count??0})</h2>{(groups.data??[]).map(r=><div className="op-record" key={r.id}><strong>{money(r.signed_amount,account.currency_code)} · {r.status==='approved'?'Aprobada':r.status==='rejected'?'Rechazada':'Pendiente de revisión'}</strong><p>{r.created_at} · {r.reason}</p><Link href={href(account.id,r.id,page)}>Consultar</Link></div>)}<div className="op-buttons">{page>1&&<Link href={href(account.id,'',page-1)}>Anterior</Link>}<span>Página {page}</span>{page*size<(groups.count??0)&&<Link href={href(account.id,'',page+1)}>Siguiente</Link>}</div></section>
 {g&&<section className="panel" key={g.id+':'+g.status}><h2>Detalle del grupo · {money(g.signed_amount,account.currency_code)}</h2><p>{g.reason} · {g.status}</p><div className="op-grid"><div><h3>Extracto</h3>{(sl.data??[]).map(r=><p key={r.statement_id}>{r.external_id} · {r.business_date} · {money(r.signed_amount,account.currency_code)}</p>)}</div><div><h3>Diario</h3>{(mv.data??[]).map(r=><p key={r.movement_id}>{r.external_reference} · {r.business_date} · {r.direction==='out'?'−':''}{money(r.amount,account.currency_code)}</p>)}</div></div>{g.review_note&&<p>Revisión: {g.review_note}</p>}{g.status==='draft'&&(g.created_by===user.id?<p>Otro usuario financiero debe revisar la propuesta.</p>:<><details><summary>Aprobar grupo</summary><ReviewGroup org={org} id={g.id} decision="approved"/></details><details><summary>Rechazar grupo</summary><ReviewGroup org={org} id={g.id} decision="rejected"/></details></>)}</section>}
 </>}
 </main></div>
}
