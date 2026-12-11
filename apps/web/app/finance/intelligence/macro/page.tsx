import Link from 'next/link'
import {redirect} from 'next/navigation'
import {supabase} from '../../../../lib/supabase'
import {replayScenarioRevision,type ScenarioReplay} from '../../../../features/financial-intelligence/scenario-replay.mjs'
import {loadMacroScenario,defaultMacroPolicy,parseMacroParams,encodeMacroParams,macroFactors,macroDrivers,type MacroPolicy,type MacroResult,type MacroDriver,type MacroFactor} from '../../../../features/financial-intelligence/macro-transmission.mjs'
import {MacroPolicyForm} from '../../../../features/financial-intelligence/macro-policy-form'
import {ProjectionError} from '../../../../features/financial-intelligence/projection-ledger.mjs'
import {FinancialHero,MoneyCards} from '../../../../features/finance/nexus-finance'
import {formatFinancialAmount} from '../../../../features/finance/financial-model.mjs'
import {NexusDataTable} from '../../../../features/design/nexus-data-table'
import '../../../operations/operations.css'
export const dynamic='force-dynamic'
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const labels:Record<string,string>={combined:'Impacto combinado',...macroFactors,collection_delay:'Demora de recaudo'}
const metrics:Record<string,string>={operating_revenue:'Ingresos operacionales',operating_profit:'Resultado operativo',net_profit:'Resultado neto',closing_cash:'Efectivo final',minimum_cash:'Efectivo mínimo',funding_gap:'Déficit máximo',working_capital:'Capital de trabajo',closing_receivables:'Cartera al cierre',closing_inventory:'Inventario al cierre',collections_after_horizon:'Recaudos posteriores al horizonte',payments_after_horizon:'Pagos posteriores al horizonte'}
const errors:Record<string,string>={MACRO_OPERATING_SOURCE_REQUIRED:'Se requiere una revisión operativa en COP con fuente verificable.',MACRO_MANUAL_EVENTS_UNSUPPORTED:'Esta revisión contiene movimientos manuales y no se puede transformar automáticamente.',MACRO_HORIZON_MISMATCH:'Los tramos deben comenzar en el primer mes y permanecer dentro del horizonte.',MACRO_TRANSLATED_STRESS_OUT_OF_RANGE:'La exposición combinada o aislada supera los límites de los motores operativos.',MACRO_EXPOSURE_LIMIT:'La suma de exposiciones absolutas por fila supera el límite.'}
type Head={scenario_id:string;revision_id:string;revision:number;title:string;months:number}
const percent=(v:number)=>(v/100).toFixed(2)+' %'
function MacroResults({r}:{r:MacroResult}){
 const combined=r.variants[0],fmt=(v:string|null|undefined)=>v==null?'—':formatFinancialAmount(v,r.currency_code)
 const q=encodeMacroParams(r.policy);q.set('org',r.organization_id);q.set('scenario',r.scenario_id);q.set('revision',r.revision_id)
 const dkeys=Object.keys(macroDrivers) as MacroDriver[],fkeys=Object.keys(macroFactors) as MacroFactor[]
 return <>
 <section className="panel"><h2>Impacto sobre el resultado y la liquidez</h2>{combined.result?<><MoneyCards currency={r.currency_code} items={[{label:'Resultado neto simulado',value:combined.result.net_profit,tone:'primary'},{label:'Cambio en resultado neto',value:combined.delta?.net_profit??null},{label:'Efectivo al cierre',value:combined.result.closing_cash},{label:'Déficit máximo',value:combined.result.funding_gap}]}/><p>Estado operativo: {combined.result.status==='balanced'?'Conciliado':combined.result.status==='cash_shortfall'?'Déficit de efectivo':'Requiere revisión'} · {combined.result.operational_issues} observaciones operativas.</p></>:<p role="alert">El escenario combinado no pudo compilarse dentro de los límites del modelo. No se presenta una cifra estimada.</p>}
 <NexusDataTable label="Variación frente al plan original" columns={[{label:'Indicador'},{label:'Base',numeric:true},{label:'Simulado',numeric:true},{label:'Cambio',numeric:true}]} rows={Object.entries(metrics).map(([k,label])=>({id:k,search:label,cells:[label,fmt(r.baseline[k as keyof typeof r.baseline] as string),fmt(combined.result?.[k as keyof typeof r.baseline] as string|undefined),fmt(combined.delta?.[k])]}))}/>
 </section>
 <section className="panel"><h2>Trayectoria de transmisión</h2><p>Cambios efectivos que se aplican a cada fila del plan según el mes de su reconocimiento. No se revalúan automáticamente los saldos de apertura.</p><NexusDataTable label="Perturbaciones operativas por mes" columns={[{label:'Mes'},...dkeys.map(d=>({label:macroDrivers[d],numeric:true})),{label:'Recaudo adicional',numeric:true}]} rows={r.path.map(m=>({id:m.month_start,search:m.month_start,cells:[m.month_start.slice(0,7),...dkeys.map(d=>percent(m.stress[d])),m.stress.collection_delay_days+' días']}))}/>
 <details><summary>Descomposición exacta por factor</summary><NexusDataTable label="Contribuciones a cada perturbación" columns={[{label:'Mes'},{label:'Variable'},...fkeys.map(f=>({label:macroFactors[f]+' (pb)',numeric:true})),{label:'Total redondeado (pb)',numeric:true}]} rows={r.path.flatMap(m=>dkeys.map(d=>({id:m.month_start+':'+d,search:m.month_start+' '+macroDrivers[d],cells:[m.month_start.slice(0,7),macroDrivers[d],...fkeys.map(f=>(Number(m.decomposition[d].factor_numerators[f])/10000).toFixed(4)),m.decomposition[d].total_bps]})))}/></details></section>
 <section className="panel"><h2>Contribuciones aisladas e interacción</h2><p>Cada factor se simula de manera aislada contra la misma revisión. Las interacciones recogen la diferencia entre el cambio combinado y la suma de cambios aislados; no prueban causalidad económica.</p>
 <NexusDataTable label="Impacto de factores" columns={[{label:'Factor'},{label:'Resultado neto',numeric:true},{label:'Efectivo final',numeric:true},{label:'Déficit máximo',numeric:true},{label:'Estado'}]} rows={[...r.variants.map(v=>({id:v.key,search:labels[v.key],cells:[labels[v.key],fmt(v.delta?.net_profit),fmt(v.delta?.closing_cash),fmt(v.delta?.funding_gap),v.status==='calculated'?'Calculado':'Hipótesis no calculable']})),{id:'interaction',search:'Interacción',cells:['Interacción residual',fmt(r.interaction?.net_profit),fmt(r.interaction?.closing_cash),fmt(r.interaction?.funding_gap),r.interaction?'Conciliada':'No disponible']} ]}/>
 </section>
 {combined.result&&<section className="panel"><h2>Evolución mensual de la empresa</h2><NexusDataTable label="Base y escenario macroeconómico por mes" columns={[{label:'Mes'},{label:'Ingreso base',numeric:true},{label:'Ingreso simulado',numeric:true},{label:'Resultado base',numeric:true},{label:'Resultado simulado',numeric:true},{label:'Caja base',numeric:true},{label:'Caja simulada',numeric:true},{label:'Déficit simulado',numeric:true},{label:'Margen simulado',numeric:true}]} rows={combined.result.months.map((m,i)=>({id:m.month_start,search:m.month_start,cells:[m.month_start.slice(0,7),fmt(r.baseline.months[i].operating_revenue),fmt(m.operating_revenue),fmt(r.baseline.months[i].net_profit),fmt(m.net_profit),fmt(r.baseline.months[i].closing_cash),fmt(m.closing_cash),fmt(m.funding_gap),m.net_margin===null?'—':m.net_margin+' %']}))}/></section>}
 <section className="panel"><h2>Procedencia y reproducibilidad</h2><NexusDataTable label="Fuentes declaradas de hipótesis" columns={[{label:'Factor'},{label:'Origen'},{label:'Fecha'},{label:'Título y URL'}]} rows={fkeys.map(f=>({id:f,search:macroFactors[f],cells:[macroFactors[f],r.policy.sources[f].kind==='hypothesis'?'Hipótesis propia':'Referencia externa declarada',r.policy.sources[f].as_of||'—',r.policy.sources[f].kind==='external'?r.policy.sources[f].title+' · '+r.policy.sources[f].url:'—']}))}/><p>Revisión de entrada: <code>{r.input_sha256}</code></p><p>Huella de hipótesis: <code>{r.assumption_sha256}</code></p><Link href={'/api/financial-intelligence/macro?'+q}>Consultar cálculo y supuestos exactos (JSON)</Link></section>
 </>
}
export default async function MacroPage({searchParams}:{searchParams:Promise<Record<string,string|string[]|undefined>>}){
 const raw=await searchParams,q=new URLSearchParams()
 for(const [key,value] of Object.entries(raw)){if(Array.isArray(value))for(const item of value)q.append(key,item);else if(typeof value==='string')q.append(key,value)}
 const client=await supabase(),{data:{user},error}=await client.auth.getUser()
 if(error||!user)redirect('/')
 const members=await client.from('memberships').select('organization_id').eq('user_id',user.id).eq('active',true).in('role',['owner','admin','accountant'])
 if(members.error)return <main className="workspace"><p role="alert">No se pudieron verificar los permisos.</p></main>
 const requested=q.get('org'),member=requested?members.data?.find(m=>m.organization_id===requested):members.data?.length===1?members.data[0]:undefined
 if(!member||q.getAll('org').length>1)return <main className="workspace"><h1>Selecciona una empresa autorizada</h1><Link href="/">Mis empresas</Link></main>
 const org=member.organization_id,href=(extra:Record<string,string>={})=>'/finance/intelligence/macro?'+new URLSearchParams({org,...extra})
 const heads=await client.from('fi_scenario_heads').select('scenario_id,revision_id,revision,title,months',{count:'exact'}).eq('organization_id',org).order('created_at',{ascending:false}).order('scenario_id').limit(100)
 const options=(heads.data??[]) as Head[]
 let scenario=q.get('scenario'),revision=q.get('revision'),replay:ScenarioReplay|null=null,policy:MacroPolicy|null=null,result:MacroResult|null=null,message:string|null=null
 try{
  if(heads.error)throw Error('source unavailable')
  if(['scenario','revision','ref','evaluate'].some(k=>q.getAll(k).length>1))throw Error('ambiguous scope')
  const ref=q.get('ref')
  if(ref!==null){if(scenario!==null||revision!==null)throw Error('ambiguous revision');const parts=ref.split(':');if(parts.length!==2)throw Error('invalid revision');[scenario,revision]=parts}
  if(scenario||revision){if(!scenario||!revision||!uuid.test(scenario)||!uuid.test(revision))throw Error('invalid revision');replay=await replayScenarioRevision(client,org,scenario,revision);if(!replay)throw Error('missing revision')}
  if(replay){
   policy=defaultMacroPolicy(replay.projection.start_month)
   if(q.has('evaluate')){
    if(q.get('evaluate')!=='1'||!replay.revision.operating_source||!replay.operating_source||replay.operating_source.manual_event_ids.length||replay.projection.currency_code!=='COP')throw new ProjectionError('MACRO_OPERATING_SOURCE_REQUIRED')
    policy=parseMacroParams(q)
    result=await loadMacroScenario(client,org,replay.revision.scenario_id,replay.revision.revision_id,policy)
    if(!result)throw Error('missing revision')
   }
  }else if(q.has('evaluate'))throw Error('missing scope')
 }catch(e){message=e instanceof ProjectionError?errors[e.code]??'No se pudieron validar las hipótesis. Revisa los valores y las fuentes.':'No se pudo consultar la revisión o evaluar el escenario.'}
 const supported=!!replay?.revision.operating_source&&!!replay.operating_source&&!replay.operating_source.manual_event_ids.length&&replay.projection.currency_code==='COP'
 const selectedRef=replay?replay.revision.scenario_id+':'+replay.revision.revision_id:''
 const choices=replay&&!options.some(o=>o.revision_id===replay?.revision.revision_id)?[{scenario_id:replay.revision.scenario_id,revision_id:replay.revision.revision_id,revision:replay.revision.revision,title:replay.revision.title,months:replay.revision.months},...options]:options
 return <div className="shell"><aside><span className="brand">AGRODESPACHO</span><small>FINANCIAL INTELLIGENCE 360</small><nav><Link href={'/finance/intelligence?org='+org}>Estados históricos</Link><Link href={'/finance/intelligence/scenarios?org='+org}>Escenarios</Link><Link href={'/finance/intelligence/analysis?org='+org}>Análisis</Link><Link href={href()} aria-current="page" >Inteligencia macroeconómica</Link><Link href={'/finance/intelligence/macro/context?org='+org}>Contexto económico de Colombia</Link><Link href={'/finance/intelligence/forecast?org='+org}>Modelos predictivos</Link><Link href={'/?org='+org}>Centro de operaciones</Link></nav></aside><main className="workspace"><header><div><h1>Inteligencia macroeconómica</h1><p>Transmisión explícita de hipótesis económicas al plan agrícola y su liquidez.</p></div></header>
 <FinancialHero eyebrow="NEXUS / MACRO INTELLIGENCE" title="Del entorno económico a tu operación." description="Simula cambios de nivel de precios, insumos, tipo de cambio y demanda con exposiciones explícitas. No es una previsión automática ni modifica los libros." stats={[{label:'Horizonte',value:replay?.revision.months??null},{label:'Tramos',value:policy?.regimes.length??null},{label:'Revisión',value:replay?.revision.revision??null}]}/>
 <section className="panel"><h2>Revisión de referencia</h2>{choices.length?<form method="get"><input type="hidden" name="org" value={org}/><label>Escenario y revisión<select name="ref" defaultValue={selectedRef} required><option value="">Seleccionar</option>{choices.map(o=><option key={o.revision_id} value={o.scenario_id+':'+o.revision_id}>{o.title} · v{o.revision} · {o.months} meses</option>)}</select></label><button>Preparar hipótesis</button></form>:<p>No hay escenarios disponibles. <Link href={'/finance/intelligence/scenarios?org='+org}>Crear o consultar escenarios</Link>.</p>}{replay&&!supported&&<p role="alert">Solo se admiten planes operativos en COP con fuente verificable, sin movimientos manuales.</p>}{message&&<p role="alert">{message}</p>}</section>
 {supported&&replay&&policy&&<MacroPolicyForm key={replay.revision.revision_id+':'+(result?.assumption_sha256??'input')} org={org} scenario={replay.revision.scenario_id} revision={replay.revision.revision_id} policy={policy} months={replay.projection.months.map(m=>m.month_start)} factors={macroFactors} drivers={macroDrivers}/>}
 {result&&<MacroResults r={result}/>}
 </main></div>
}
