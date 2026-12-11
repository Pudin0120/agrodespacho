import Link from 'next/link'
import {redirect} from 'next/navigation'
import {supabase} from '../../../../../lib/supabase'
import {SeasonalOfferForm} from '../../../../../features/financial-intelligence/seasonal-offer-form'
import {parseRevisionRefs} from '../../../../../features/financial-intelligence/scenario-comparison.mjs'
import {parseSeasonalParams,encodeSeasonalParams,type SeasonalPolicy,type DebtCoverage} from '../../../../../features/financial-intelligence/seasonal-financing.mjs'
import {loadRobustSeasonalFinancing,type RobustFinancing} from '../../../../../features/financial-intelligence/robust-seasonal-financing.mjs'
import {FinancialHero,MoneyCards} from '../../../../../features/finance/nexus-finance'
import {formatFinancialAmount} from '../../../../../features/finance/financial-model.mjs'
import {NexusDataTable} from '../../../../../features/design/nexus-data-table'
import '../../../../operations/operations.css'
export const dynamic='force-dynamic'
const defaults:SeasonalPolicy={reserve:'0.00',minimum_coverage_bps:null,maximum_new_principal:null,maximum_tail_service:null,require_no_operational_issues:true,alternatives:[]}
const blockers:Record<string,string>={reserve_gap:'Reserva incumplida',principal_limit:'Principal superior al límite',tail_service_limit:'Servicio posterior superior al límite',operational_issues:'Observaciones operativas',coverage_breach:'Cobertura insuficiente',coverage_unknown:'Cobertura no verificable'}
const coverage=(v:DebtCoverage)=>v.value===null?v.status==='unknown'?'Indeterminada':'Sin servicio explícito':v.value+' ×'+(v.status==='breach'?' · Incumple':v.status==='pass'?' · Cumple':'')
const name=(key:string)=>key==='reference'?'Sin crédito adicional':'Oferta '+key.split('_').at(-1)
function Results({r}:{r:RobustFinancing}){
 const fmt=(v:string)=>formatFinancialAmount(v,r.currency_code)
 const title=(id:string)=>{const s=r.scenarios.find(v=>v.revision_id===id);return s?s.title+' · v'+s.revision:id}
 const refs=r.scenarios.map(s=>s.scenario_id+':'+s.revision_id)
 const q=encodeSeasonalParams(r.policy);q.set('org',r.organization_id);for(const ref of refs)q.append('ref',ref)
 const detail=(s:RobustFinancing['scenarios'][number],c:RobustFinancing['cases'][number])=>{
  const p=encodeSeasonalParams({...r.policy,alternatives:c.alternative?[c.alternative]:[]});p.set('org',r.organization_id);p.set('scenario',s.scenario_id);p.set('revision',s.revision_id);p.set('evaluate','1')
  return '/finance/intelligence/seasonal-financing?'+p
 }
 return <>
 <section className="panel"><h2>Escenarios de origen</h2><p>Todos comparten el mismo horizonte, moneda, apertura contable y clasificación aprobada. Cada oferta conserva idéntico desembolso, tasa, comisión y cronograma en todas las revisiones.</p><NexusDataTable label="Revisiones comparables" columns={[{label:'Escenario'},{label:'Revisión'},{label:'Observaciones operativas'},{label:'Huella de entrada'}]} rows={r.scenarios.map(s=>({id:s.revision_id,search:s.title,cells:[<Link href={'/finance/intelligence/scenarios?'+new URLSearchParams({org:r.organization_id,scenario:s.scenario_id,revision:s.revision_id})}>{s.title}</Link>,s.revision,s.operational_issues,s.input_sha256]}))}/></section>
 <section className="panel"><h2>Viabilidad conjunta</h2><MoneyCards currency={r.currency_code} items={[{label:'Peor caja mínima sin nuevo crédito',value:r.cases[0].worst_minimum_cash},{label:'Mayor brecha sin nuevo crédito',value:r.cases[0].maximum_reserve_gap},{label:'Reserva declarada',value:r.policy.reserve}]}/>
 <p>{r.status==='robust_feasible'?'Hay alternativas que cumplen en todos los escenarios seleccionados.':'Ninguna alternativa cumple todos los controles en todas las revisiones.'} {r.frontier.length?'Frontera factible no dominada: '+r.frontier.map(name).join(' / ')+'.':''}</p>
 <NexusDataTable label="Créditos comunes y peor resultado" columns={[{label:'Alternativa'},{label:'Principal',numeric:true},{label:'Costo total',numeric:true},{label:'Servicio posterior',numeric:true},{label:'Peor caja mínima',numeric:true},{label:'Mayor brecha de reserva',numeric:true},{label:'Escenarios vinculantes'},{label:'Factibles'},{label:'Estado conjunto'}]} rows={r.cases.map(c=>({id:c.key,search:name(c.key),cells:[name(c.key),fmt(c.new_principal),fmt(c.total_new_financing_cost),fmt(c.new_service_after_horizon),fmt(c.worst_minimum_cash),fmt(c.maximum_reserve_gap),c.binding_revision_ids.map(title).join(' / '),c.feasible_count+' / '+r.scenarios.length,c.feasible_all?r.frontier.includes(c.key)?'Factible · no dominada':'Factible':'No cumple en todos']}))}/>
 <p>Los escenarios vinculantes son los que presentan el menor efectivo observado. La frontera minimiza principal, costo total y servicio posterior, y maximiza la peor caja mínima. No se asignan probabilidades ni se promedian incumplimientos.</p></section>
 {r.cases.map(c=><section className="panel" key={c.key}><h2>{name(c.key)}</h2><NexusDataTable label={'Restricciones por escenario · '+name(c.key)} columns={[{label:'Escenario'},{label:'Caja mínima',numeric:true},{label:'Caja final',numeric:true},{label:'Brecha reserva',numeric:true},{label:'Cobertura agregada'},{label:'Meses incumplidos'},{label:'Meses indeterminados'},{label:'Restricciones'},{label:'Detalle'}]} rows={c.rows.map(row=>({id:row.revision_id,search:row.title,cells:[title(row.revision_id),fmt(row.minimum_cash),fmt(row.closing_cash),fmt(row.maximum_reserve_gap),coverage(row.aggregate_coverage),row.coverage_breach_months,row.coverage_unknown_months,row.feasible?'Cumple':row.blockers.map(b=>blockers[b]??b).join(' · '),<Link href={detail(r.scenarios.find(s=>s.revision_id===row.revision_id)!,c)}>Ver trayectoria completa</Link>]}))}/>
 <details><summary>Trayectoria mensual de caja mínima</summary><NexusDataTable label="Caja mínima por revisión" columns={[{label:'Mes'},...c.rows.map(row=>({label:title(row.revision_id),numeric:true}))]} rows={c.rows[0].months.map((m,i)=>({id:m.month_start,search:m.month_start,cells:[m.month_start.slice(0,7),...c.rows.map(row=>fmt(row.months[i].cash_minimum))]}))}/></details>
 <details><summary>Cobertura explícita por mes</summary><NexusDataTable label="Cobertura por revisión y mes" columns={[{label:'Mes'},...c.rows.map(row=>({label:title(row.revision_id)}))]} rows={c.rows[0].months.map((m,i)=>({id:m.month_start,search:m.month_start,cells:[m.month_start.slice(0,7),...c.rows.map(row=>coverage(row.months[i].coverage))]}))}/></details></section>)}
 <section className="panel"><h2>Alcance del análisis</h2><p>La cobertura es una aproximación del flujo operativo antes de intereses explícitos frente al servicio explícito de deuda. No es un DSCR contractual. Una alternativa factible en las revisiones elegidas no garantiza la viabilidad en condiciones no modeladas. No se crean préstamos ni asientos.</p><p>Huella: <code>{r.fingerprint}</code></p><Link href={'/api/financial-intelligence/seasonal-financing/robust?'+q}>Consultar resultados exactos (JSON)</Link></section>
 </>
}
export default async function RobustFinancingPage({searchParams}:{searchParams:Promise<Record<string,string|string[]|undefined>>}){
 const raw=await searchParams,q=new URLSearchParams()
 for(const [k,v] of Object.entries(raw)){if(Array.isArray(v))for(const item of v)q.append(k,item);else if(typeof v==='string')q.append(k,v)}
 const client=await supabase(),{data:{user},error}=await client.auth.getUser()
 if(error||!user)redirect('/')
 const members=await client.from('memberships').select('organization_id').eq('user_id',user.id).eq('active',true).in('role',['owner','admin','accountant'])
 if(members.error)return <main className="workspace"><p role="alert">No se pudieron verificar los permisos.</p></main>
 const requested=q.get('org'),member=requested?members.data?.find(m=>m.organization_id===requested):members.data?.length===1?members.data[0]:undefined
 if(!member||q.getAll('org').length>1)return <main className="workspace"><h1>Selecciona una empresa autorizada</h1><Link href="/">Mis empresas</Link></main>
 const org=member.organization_id,back=new URLSearchParams({org,mode:'compare'}),refs=q.getAll('ref')
 let result:RobustFinancing|null=null,policy=defaults,failed=false
 try{
  if(q.getAll('evaluate').length>1)throw Error('scope')
  if(refs.length){
   const parsed=parseRevisionRefs(refs);for(const ref of refs)back.append('ref',ref)
   if(q.has('evaluate')){if(q.get('evaluate')!=='1')throw Error('scope');policy=parseSeasonalParams(q)}
   result=await loadRobustSeasonalFinancing(client,org,parsed,policy)
  }
 }catch{failed=true}
 const months=result?.cases[0].rows[0].months.map(m=>m.month_start)??[]
 return <div className="shell"><aside><span className="brand">AGRODESPACHO</span><small>FINANCIAL INTELLIGENCE 360</small><nav><Link href={'/finance/intelligence?org='+org}>Estados históricos</Link><Link href={'/finance/intelligence/analysis?'+back}>Análisis de decisiones</Link><Link href={'/finance/intelligence/seasonal-financing?org='+org}>Financiación estacional</Link><Link aria-current="page" href={'/finance/intelligence/seasonal-financing/robust?org='+org}>Financiación robusta</Link><Link href={'/?org='+org}>Centro de operaciones</Link></nav></aside><main className="workspace"><header><div><h1>Financiación robusta entre escenarios</h1><p>Evalúa condiciones de crédito comunes frente a distintas hipótesis agrícolas.</p></div></header>
 <FinancialHero eyebrow="NEXUS / ROBUST CREDIT" title="Una política de financiación, múltiples condiciones." description="Compara un mismo contrato de crédito en diferentes revisiones prospectivas compatibles, sin asumir probabilidades o mejorar la caja mediante financiación automática." stats={[{label:'Escenarios',value:result?.scenarios.length??null},{label:'Casos factibles en todos',value:result?result.cases.filter(c=>c.feasible_all).length:null},{label:'Horizonte',value:months.length||null}]}/>
 <section className="panel"><h2>Selección de revisiones</h2><p>Selecciona entre dos y cinco revisiones compatibles en el análisis de decisiones. Las revisiones quedan fijadas al abrir este espacio.</p><Link href={'/finance/intelligence/analysis?'+back}>Seleccionar o modificar escenarios →</Link>{failed&&<p role="alert">No se pudo calcular la comparación conjunta. Comprueba que las revisiones sean compatibles y que los importes, plazos y restricciones sean válidos.</p>}</section>
 {result&&<><SeasonalOfferForm key={result.fingerprint} org={org} scenario={result.scenarios[0].scenario_id} revision={result.scenarios[0].revision_id} refs={refs} months={months} currency={result.currency_code} policy={policy}/><Results r={result}/></>}
 </main></div>
}
