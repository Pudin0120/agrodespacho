import Link from 'next/link'
import {redirect} from 'next/navigation'
import {supabase} from '../../../lib/supabase'
import {loadClosedBaseline,type ClosedBaseline} from '../../../features/financial-intelligence/closed-ledger.mjs'
import {FinancialIntelligenceLauncher} from '../../../features/financial-intelligence/financial-launcher'
import '../../../features/financial-intelligence/financial-launcher.css'
import {IndicatorPanel} from '../../../features/financial-intelligence/indicator-panel'
import {loadApprovedStatements,type ApprovedStatements} from '../../../features/financial-intelligence/historical-statements.mjs'
import {loadHistoricalSeries,type HistoricalSeries} from '../../../features/financial-intelligence/historical-series.mjs'
import {ClassificationForm,ClassificationReview} from '../../../features/financial-intelligence/forms'
import {bucketLabels,blockerLabels} from '../../../features/financial-intelligence/labels'
import {FinancialHero,FinancialStatus,MoneyCards} from '../../../features/finance/nexus-finance'
import {formatFinancialAmount} from '../../../features/finance/financial-model.mjs'
import {NexusDataTable} from '../../../features/design/nexus-data-table'
import '../../operations/operations.css'
export const dynamic='force-dynamic'
type Version={id:string;period_id:string;revision:number;status:'draft'|'approved'|'rejected';note:string;created_by:string;reviewed_by:string|null;review_note:string|null;created_at:string}
type Frozen={account_id:string;account_code:string;account_name:string;bucket:string;cumulative_debit:string;cumulative_credit:string;month_debit:string;month_credit:string}
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const historyBlockers:Record<string,string>={incomplete_months:'meses sin datos aprobados',multiple_currencies:'monedas diferentes',classification_or_account_continuity_changed:'cambios de clasificación o discontinuidades contables'}
export default async function FinancialIntelligence({searchParams}:{searchParams:Promise<{org?:string;period?:string;version?:string}>}){
 const p=await searchParams,client=await supabase(),{data:{user},error:authError}=await client.auth.getUser()
 if(authError||!user)redirect('/')
 const {data:members,error:membersError}=await client.from('memberships').select('organization_id,role').eq('user_id',user.id).eq('active',true).in('role',['owner','admin','accountant'])
 if(membersError)return <main className="workspace"><p role="alert">No se pudieron verificar los permisos.</p></main>
 const member=members?.find(m=>m.organization_id===p.org)||(!p.org?members?.[0]:undefined)
 if(!member)return <main className="workspace"><section className="panel" aria-label="Acceso financiero restringido"><h1>Acceso financiero restringido</h1><p role="alert">No tienes autorización para consultar esta empresa o módulo.</p><Link href="/">Volver al inicio</Link></section></main>
 const org=member.organization_id
 const [company,periods]=await Promise.all([client.from('organizations').select('name,currency_code').eq('id',org).single(),client.from('ledger_close_snapshots').select('period_id,month_start,currency_code').eq('organization_id',org).order('month_start',{ascending:false}).limit(120)])
 if(company.error||!company.data||periods.error)return <main className="workspace"><p role="alert">No se pudo cargar la fuente contable.</p></main>
 const available=periods.data??[],period=available.find(r=>r.period_id===p.period)||(!p.period?available[0]:undefined)
 const href=(id?:string,version?:string)=>'/finance/intelligence?'+new URLSearchParams({org,...(id?{period:id}:{}),...(version?{version}:{})})
 const currency=period?.currency_code??company.data.currency_code
 const fmt=(v:unknown)=>formatFinancialAmount(v,currency)
 let versions:Version[]=[],baseline:ClosedBaseline|null=null,statements:ApprovedStatements|null=null,frozen:Frozen[]=[],selected:Version|undefined,failed=false,history:HistoricalSeries|null=null,historyFailed=false
 if(period){
  const vq=await client.from('fi_classification_status').select('id,period_id,revision,status,note,created_by,reviewed_by,review_note,created_at',{count:'exact'}).eq('organization_id',org).eq('period_id',period.period_id).order('revision',{ascending:false}).limit(100)
  if(vq.error||vq.count!==vq.data?.length)failed=true
  else{
   versions=(vq.data??[]) as Version[]
   selected=p.version&&uuid.test(p.version)?versions.find(v=>v.id===p.version):!p.version?versions[0]:undefined
   if(p.version&&!selected)failed=true
   if(!failed){
    try{
     if(selected){
      const lines:Frozen[]=[];let cursor:string|undefined
      for(;;){
       let q=client.from('fi_classification_lines').select('account_id,account_code,account_name,bucket,cumulative_debit::text,cumulative_credit::text,month_debit::text,month_credit::text').eq('organization_id',org).eq('version_id',selected.id).order('account_id',{ascending:true}).limit(250)
       if(cursor)q=q.gt('account_id',cursor)
       const r=await q
       if(r.error||!r.data)throw Error('source')
       if(!r.data.length)break
       for(const row of r.data as unknown as Frozen[]){if(!uuid.test(row.account_id)||(cursor&&row.account_id<=cursor)||lines.length>=2000)throw Error('source');lines.push(row);cursor=row.account_id}
      }
      frozen=lines
     }
     statements=await loadApprovedStatements(client,org,period.period_id,selected?.status==='approved'?selected.id:null)
     baseline=await loadClosedBaseline(client,org,period.period_id)
     try{history=await loadHistoricalSeries(client,org,period.month_start,12,selected?.status==='approved'?selected.id:null)}catch{historyFailed=true}
    }catch{failed=true}
   }
  }
 }
 return <div className="shell"><aside><span className="brand">AGRODESPACHO</span><small>FINANCIAL INTELLIGENCE 360</small><nav><Link aria-current="page" href={href(period?.period_id)}>Inteligencia financiera</Link><Link href={'/finance/intelligence/scenarios?org='+org}>Escenarios prospectivos</Link><Link href={'/finance/intelligence/benchmark?'+new URLSearchParams({org,...(period?{end:period.month_start}:{}),...(selected?.status==='approved'?{version:selected.id}:{})})}>Benchmark empresarial</Link><Link href={'/finance/intelligence/sector?org='+org}>Benchmark sectorial</Link><Link href={'/finance/intelligence/macro?org='+org}>Inteligencia macroeconómica</Link><Link href={'/finance/intelligence/forecast?'+new URLSearchParams({org,...(period?{end:period.month_start}:{}),...(selected?.status==='approved'?{version:selected.id}:{})})}>Modelos predictivos</Link><Link href={'/finance/intelligence/projects?org='+org}>Proyectos productivos</Link><Link href={'/finance/intelligence/brief?'+new URLSearchParams({org,...(period&&selected?.status==='approved'?{period:period.period_id,version:selected.id}:{})})}>Asistente financiero</Link><Link href={'/finance/intelligence/reports?'+new URLSearchParams({org,...(period&&selected?.status==='approved'?{period:period.period_id,version:selected.id}:{})})}>Informes gerenciales</Link><Link href={'/finance/intelligence/working-capital?org='+org}>Capital de trabajo</Link><Link href={'/finance/intelligence/seasonal-financing?org='+org}>Financiación estacional</Link><Link href={'/finance/intelligence/working-capital/history?'+new URLSearchParams({org,...(period?{end:period.month_start}:{}),...(selected?.status==='approved'?{version:selected.id}:{})})}>Ciclo de caja histórico</Link><Link href={'/finance/ledger/closing?org='+org}>Cierres contables</Link><Link href={'/finance/ledger?org='+org}>Libro contable</Link><Link href={'/finance/liquidity?org='+org}>Liquidez</Link></nav></aside><main className="workspace"><header><div><small>{company.data.name}</small><h1>Financial Intelligence 360</h1><p>Estados históricos y bases financieras verificables.</p></div><Link href={href(period?.period_id,selected?.id)}>Actualizar</Link></header>
 <FinancialHero eyebrow="FINANCIAL INTELLIGENCE 360" title="Cada decisión comienza con una base verificable." description="Estados de gestión derivados del diario cerrado, clasificación revisada y apertura de simulación separada de los libros oficiales." stats={[{label:'Mes cerrado',value:period?.month_start.slice(0,7)??null},{label:'Versión aprobada',value:statements?.classification.revision??null},{label:'Base de proyección',value:statements?.projection.ready?'Validada':'No habilitada'}]} action={{href:'/finance/ledger/closing?org='+org,label:'Consultar cierres'}}/>
 <FinancialIntelligenceLauncher org={org} period={period?.period_id} month={period?.month_start} version={statements?.classification.id} projectionReady={statements?.projection.ready===true}/>
 <section className="panel"><h2>Período cerrado</h2>{available.length?<form method="get"><input type="hidden" name="org" value={org}/><label>Mes<select name="period" defaultValue={period?.period_id??''}><option value="">Seleccionar</option>{available.map(r=><option key={r.period_id} value={r.period_id}>{r.month_start.slice(0,7)} · {r.currency_code}</option>)}</select></label><button>Consultar</button></form>:<p>No existen instantáneas de cierre. Completa primero el cierre del libro contable.</p>}</section>
 {failed?<section className="panel"><p role="alert">No se pudo validar el módulo o todas sus fuentes. Se han deshabilitado las operaciones de clasificación y proyección.</p></section>:period&&<>
 <section className="panel"><h2>Versiones de clasificación</h2>{versions.length?<div className="table-wrap"><table><thead><tr><th>Versión</th><th>Estado</th><th>Motivo</th><th>Acción</th></tr></thead><tbody>{versions.map(v=><tr key={v.id}><td>{v.revision}</td><td><FinancialStatus status={v.status}/></td><td>{v.note}</td><td><Link href={href(period.period_id,v.id)} aria-current={selected?.id===v.id?'page':undefined}>Consultar</Link></td></tr>)}</tbody></table></div>:<p>No hay versiones de clasificación para este mes.</p>}</section>
 {selected&&<section className="panel"><h2>Detalle congelado · versión {selected.revision}</h2><p>{selected.note}</p><NexusDataTable label="Clasificación histórica" scope="Cuentas y movimientos conservados en la versión." columns={[{label:'Cuenta'},{label:'Categoría'},{label:'Débito acumulado',numeric:true},{label:'Crédito acumulado',numeric:true},{label:'Débito del mes',numeric:true},{label:'Crédito del mes',numeric:true}]} rows={frozen.map(r=>({id:r.account_id,search:r.account_code+' '+r.account_name+' '+(bucketLabels[r.bucket]??r.bucket),cells:[r.account_code+' · '+r.account_name,bucketLabels[r.bucket]??r.bucket,fmt(r.cumulative_debit),fmt(r.cumulative_credit),fmt(r.month_debit),fmt(r.month_credit)]}))}/>
 {selected.status==='draft'&&<ClassificationReview org={org} version={selected.id} disabled={selected.created_by===user.id}/>}
 {selected.review_note&&<p>Decisión: {selected.review_note}</p>}</section>}
 {statements&&<><section className="panel"><h2>Situación financiera · versión aprobada {statements.classification.revision}</h2><MoneyCards currency={currency} items={[{label:'Activos',value:statements.balance_sheet.total_assets,tone:'primary'},{label:'Pasivos',value:statements.balance_sheet.total_liabilities},{label:'Patrimonio total',value:statements.balance_sheet.total_equity},{label:'Capital de trabajo',value:statements.balance_sheet.working_capital}]}/><NexusDataTable label="Situación financiera por categoría" columns={[{label:'Categoría'},{label:'Saldo',numeric:true}]} rows={Object.entries(statements.balance_sheet.buckets).map(([k,v])=>({id:k,search:bucketLabels[k]??k,cells:[bucketLabels[k]??k,fmt(v)]}))}/></section>
 <section className="panel"><h2>Resultados del mes</h2><MoneyCards currency={currency} items={[{label:'Ingreso operacional',value:statements.income_statement.operating_revenue},{label:'Costos directos',value:statements.income_statement.direct_costs},{label:'Resultado operacional',value:statements.income_statement.operating_profit},{label:'Resultado neto',value:statements.income_statement.net_profit,tone:'primary'}]}/><NexusDataTable label="Resultado mensual por categoría" columns={[{label:'Categoría'},{label:'Movimiento neto',numeric:true}]} rows={Object.entries(statements.income_statement.buckets).map(([k,v])=>({id:k,search:bucketLabels[k]??k,cells:[bucketLabels[k]??k,fmt(v)]}))}/></section>
 <IndicatorPanel statement={statements}/>
 <section className="panel"><h2>Base prospectiva</h2><FinancialStatus status={statements.projection.ready?'approved':'pending'} label={statements.projection.ready?'Apertura de simulación validada':'Apertura bloqueada'}/>{statements.projection.blockers.map(b=><p role="alert" key={b}>{blockerLabels[b]??b}</p>)}<p>Los resultados acumulados se trasladan únicamente a la apertura simulada, sin asientos en el libro oficial.</p>{statements.projection.opening_balances&&<MoneyCards currency={currency} items={[{label:'Efectivo de apertura',value:statements.projection.opening_balances.cash},{label:'Resultados acumulados de apertura',value:statements.projection.opening_balances.retained_earnings}]}/>}<p><Link href={'/api/financial-intelligence/statements?'+new URLSearchParams({org,period:period.period_id,version:statements.classification.id})}>Consultar datos exactos de la versión (JSON)</Link></p>{statements.projection.ready&&<p><Link href={'/finance/intelligence/scenarios?'+new URLSearchParams({org,period:period.period_id,version:statements.classification.id})}>Crear escenario con esta base</Link></p>}</section></>}
 {historyFailed&&<section className="panel"><p role="alert">No se pudo verificar la serie histórica completa.</p></section>}
 {history&&<section className="panel"><h2>Histórico de doce meses</h2><p>{history.approved_months} de {history.month_count} meses con clasificación aprobada. Los meses faltantes se mantienen sin valores.</p>
 {history.period_income_totals&&history.currency_code&&<MoneyCards currency={history.currency_code} items={[{label:'Ingresos operacionales del período',value:history.period_income_totals.operating_revenue},{label:'Costos directos del período',value:history.period_income_totals.direct_costs},{label:'Resultado neto del período',value:history.period_income_totals.net_profit,tone:'primary'}]}/>}
 {!history.period_income_totals&&<p role="status">No se consolidan resultados del período completo: {history.comparability.blockers.map(b=>(historyBlockers[b]??b)).join(' · ')}.</p>}
 <NexusDataTable label="Histórico financiero mensual" scope="Saldos al cierre y resultados exclusivos de cada mes." columns={[{label:'Mes'},{label:'Fuente'},{label:'Moneda'},{label:'Ingresos',numeric:true},{label:'Resultado neto',numeric:true},{label:'Activos',numeric:true},{label:'Patrimonio',numeric:true},{label:'Efectivo',numeric:true},{label:'Capital de trabajo',numeric:true}]} rows={history.months.map(m=>{const money=(v:string|undefined)=>v===undefined||!m.currency_code?'—':formatFinancialAmount(v,m.currency_code);return {id:m.month_start,search:m.month_start+' '+m.status+' '+(m.currency_code??''),cells:[m.month_start.slice(0,7),m.status==='approved'&&m.period_id&&m.classification_version_id?<Link href={href(m.period_id,m.classification_version_id)}>Versión {m.revision}{(m.classification_changes??0)>0||(m.movement_discontinuities??0)>0||(m.cumulative_accounts_missing??0)>0?' · revisar comparabilidad':''}</Link>:m.status==='no_close_snapshot'?'Sin cierre':'Sin aprobación',m.currency_code??'—',money(m.metrics?.operating_revenue),money(m.metrics?.net_profit),money(m.metrics?.total_assets),money(m.metrics?.total_equity),money(m.metrics?.cash),money(m.metrics?.working_capital)]}})}/>
 <p><Link href={'/api/financial-intelligence/history?'+new URLSearchParams({org,end:period.month_start,months:'12',...(selected?.status==='approved'?{version:selected.id}:{})})}>Consultar serie histórica exacta (JSON)</Link></p></section>}
 {baseline&&<section className="panel"><h2>Preparar nueva clasificación</h2><p>Conciliación: {baseline.reconciliation.status==='unreconciled'?'Diferencias detectadas':'Totales del cierre coincidentes'} · {baseline.accounts.length} cuentas · {baseline.source_counts.journal_lines} movimientos.</p>{baseline.classification.conflicts.length>0&&<p role="alert">{baseline.classification.conflicts.length} cuentas tienen sugerencias contradictorias. Selecciona manualmente su categoría.</p>}<ClassificationForm key={period.period_id} org={org} period={period.period_id} accounts={baseline.accounts} suggestions={baseline.classification.mappings} currency={currency} disabled={baseline.reconciliation.status==='unreconciled'}/></section>}
 </>}
 </main></div>
}
