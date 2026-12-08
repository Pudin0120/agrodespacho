import Link from 'next/link'
import {NexusDataTable} from '../design/nexus-data-table'
import {formatFinancialAmount} from '../finance/financial-model.mjs'
import {stressDefinitions,type StressInput} from './operating-sensitivity.mjs'
import {riskDefinitions} from './risk-policy.mjs'
import {encodeJointStressState,type JointStressResult} from './joint-stress.mjs'
import {JointStressEditor} from './joint-stress-editor'
import type {ScenarioReplay} from './scenario-replay.mjs'
import type {ProbabilityBounds,WeightedDistribution} from './weighted-grid.mjs'
const metrics:Record<string,string>={operating_profit:'Resultado operativo',net_profit:'Resultado neto',closing_cash:'Efectivo final',minimum_cash:'Efectivo mínimo',funding_gap:'Déficit máximo',working_capital:'Capital de trabajo'}
const events:Record<string,string>={net_loss:'Pérdida neta',cash_shortfall:'Déficit de efectivo',operational_review:'Revisión operativa',any_risk_breach:'Incumplimiento de algún límite'}
export function JointStressPanel({replay,result,failed,params}:{replay:ScenarioReplay;result:JointStressResult|null;failed:boolean;params:URLSearchParams}){
 const r=replay.revision,currency=replay.projection.currency_code,eligible=!!r.operating_source&&!!replay.operating_source&&replay.operating_source.manual_event_ids.length===0
 const keys=Object.keys(stressDefinitions) as (keyof StressInput)[]
 const q=new URLSearchParams({org:r.organization_id,scenario:r.scenario_id,revision:r.revision_id,...(result?.policy.rules??{})})
 if(result)for(const s of result.policy.states)q.append('state',encodeJointStressState(s))
 const formLabels=params.getAll('state_label')
 const initial=result?result.policy.states.map(s=>({label:s.label,weight:String(s.weight_bps),stress:Object.fromEntries(keys.map(k=>[k,String(s.stress[k])])) as Record<keyof StressInput,string>})):formLabels.slice(0,9).map((label,i)=>({label,weight:params.getAll('state_weight')[i]??'',stress:Object.fromEntries(keys.map(k=>[k,params.getAll('state_'+k)[i]??'0'])) as Record<keyof StressInput,string>}))
 const rules=result?.policy.rules??Object.fromEntries(Object.keys(riskDefinitions).map(k=>[k,params.get(k)??'']))
 const fmt=(v:string)=>formatFinancialAmount(v,currency),pct=(n:number)=>(n/100).toFixed(2)+' %'
 const interval=(v:ProbabilityBounds)=>v.exact_bps===null?pct(v.lower_bps)+' – '+pct(v.upper_bps):pct(v.exact_bps)
 const month=result?.months.find(m=>m.month_start===params.get('jointMonth'))??result?.months[0]
 const href=(date:string)=>{const p=new URLSearchParams(q);p.set('mode','joint-stress');p.set('jointMonth',date);return '/finance/intelligence/analysis?'+p}
 const table=(values:Record<string,WeightedDistribution>,label:string)=><NexusDataTable label={label} columns={[{label:'Indicador'},{label:'Esperanza',numeric:true},{label:'P05',numeric:true},{label:'Mediana',numeric:true},{label:'P95',numeric:true},{label:'Media cola inferior',numeric:true},{label:'Media cola superior',numeric:true}]} rows={Object.entries(values).map(([k,v])=>({id:k,search:metrics[k],cells:[metrics[k],fmt(v.expected),fmt(v.p05),fmt(v.p50),fmt(v.p95),fmt(v.lower_tail_mean_5_percent),fmt(v.upper_tail_mean_5_percent)]}))}/>
 return <section className="panel"><h2>Riesgo conjunto de seis variables operativas</h2><p>Define entre dos y nueve estados conjuntos de precio, cantidad, costo de venta, costo de compra, gastos y retraso de cobro. Se reconstruye la contabilidad de cada estado con su probabilidad explícita, sin asumir independencia. No se trata de una simulación Monte Carlo ni de probabilidades estimadas del mercado.</p>
 {eligible?<JointStressEditor key={r.revision_id+':'+(result?.assumption_sha256??params.toString())} org={r.organization_id} scenario={r.scenario_id} revision={r.revision_id} initial={initial} rules={rules} currency={currency} stressDefinitions={stressDefinitions} riskDefinitions={riskDefinitions}/>:<p>Se requiere una fuente operativa verificada sin movimientos manuales.</p>}
 {failed&&<p role="alert">Revisa los estados, las probabilidades, los límites y las hipótesis. Cada vector y nombre deben ser distintos.</p>}
 {result&&<><p role="status">Masa calculada {pct(result.coverage.calculated_bps)} · masa inválida {pct(result.coverage.invalid_bps)}. {result.status==='complete'?'Distribución completa bajo los supuestos aportados.':'Se conservan los pesos inválidos como incertidumbre; no se calculan expectativas ni cuantiles.'}</p>
 <NexusDataTable label="Estados conjuntos reconstruidos" columns={[{label:'Estado'},{label:'Probabilidad'},...keys.map(k=>({label:stressDefinitions[k]})),{label:'Resultado neto',numeric:true},{label:'Efectivo final',numeric:true},{label:'Déficit',numeric:true},{label:'Control'}]} rows={result.states.map(s=>({id:s.label,search:s.label,cells:[s.label,pct(s.weight_bps),...keys.map(k=>k==='collection_delay_days'?String(s.stress[k])+' días':pct(s.stress[k])),s.result?fmt(s.result.net_profit):'—',s.result?fmt(s.result.closing_cash):'—',s.result?fmt(s.result.funding_gap):'—',s.error??s.result?.risk_status??'—']}))}/>
 {result.distributions&&table(result.distributions,'Distribución multidimensional del horizonte')}
 <NexusDataTable label="Probabilidad de eventos conjuntos" columns={[{label:'Evento'},{label:'Probabilidad o intervalo'},{label:'Masa desconocida'}]} rows={[...Object.entries(result.events).map(([k,v])=>({id:k,search:events[k],cells:[events[k],interval(v),pct(v.unknown_bps)]})),...Object.entries(result.rule_events).map(([k,v])=>({id:'rule:'+k,search:riskDefinitions[k].label,cells:[riskDefinitions[k].label,interval(v),pct(v.unknown_bps)]}))]}/>
 <NexusDataTable label="Riesgo conjunto mensual" columns={[{label:'Mes'},{label:'Resultado neto esperado',numeric:true},{label:'Efectivo final esperado',numeric:true},{label:'Incumplimiento'},{label:'Detalle'}]} rows={result.months.map(m=>({id:m.month_start,search:m.month_start,cells:[m.month_start.slice(0,7),m.distributions?fmt(m.distributions.net_profit.expected):'—',m.distributions?fmt(m.distributions.closing_cash.expected):'—',interval(m.risk_breach),<Link key={m.month_start} href={href(m.month_start)}>Consultar</Link>]}))}/>
 {month&&<><h3>{month.month_start.slice(0,7)}</h3>{month.distributions&&table(month.distributions,'Distribución conjunta mensual')}<NexusDataTable label="Exposición mensual por límite" columns={[{label:'Indicador'},{label:'Intervalo'},{label:'Masa desconocida'}]} rows={Object.entries(month.rules).map(([k,v])=>({id:k,search:riskDefinitions[k].label,cells:[riskDefinitions[k].label,interval(v),pct(v.unknown_bps)]}))}/></>}
 <p>Huella SHA-256 de los supuestos fijados: <code>{result.assumption_sha256}</code>. Vinculada al digest de la revisión, no a una firma ni a un pronóstico validado.</p><Link href={'/api/financial-intelligence/joint-stress?'+q}>Consultar distribución exacta (JSON)</Link></>}
 </section>
}
