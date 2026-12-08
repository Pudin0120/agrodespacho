import Link from 'next/link'
import {NexusDataTable} from '../design/nexus-data-table'
import {formatFinancialAmount} from '../finance/financial-model.mjs'
import {riskDefinitions} from './risk-policy.mjs'
import {weightedScenarioMetrics,type WeightedScenarios} from './weighted-scenarios.mjs'
import type {ProbabilityBounds,WeightedDistribution} from './weighted-grid.mjs'
import type {ScenarioComparison} from './scenario-comparison.mjs'
const events:Record<string,string>={net_loss:'Pérdida neta',cash_shortfall:'Déficit de efectivo',operational_review:'Revisión operativa',any_risk_breach:'Algún incumplimiento de límites'}
const states={pass:'Cumple',breach:'Incumple',unknown:'Desconocido'}
export function WeightedScenariosPanel({comparison,result,error,params}:{comparison:ScenarioComparison|null;result:WeightedScenarios|null;error:string|null;params:URLSearchParams}){
 if(!comparison&&!result&&!error)return null
 const org=result?.organization_id??comparison?.organization_id,pins=result?.variants??comparison?.variants??[],currency=result?.currency_code??comparison?.currency_code??'COP'
 const refs=pins.map(v=>v.scenario_id+':'+v.revision_id)
 const q=new URLSearchParams({org:org??'',...(result?.rules??{})})
 for(const ref of refs)q.append('ref',ref)
 if(result)for(const v of result.variants)q.append('weight',String(v.weight_bps))
 const fmt=(v:string)=>formatFinancialAmount(v,currency),pct=(n:number)=>(n/100).toFixed(2)+' %'
 const interval=(v:ProbabilityBounds)=>v.exact_bps===null?pct(v.lower_bps)+' – '+pct(v.upper_bps):pct(v.exact_bps)
 const month=result?.months.find(m=>m.month_start===params.get('weightedMonth'))??result?.months[0]
 const monthHref=(date:string)=>{const x=new URLSearchParams(q);x.set('mode','weighted-scenarios');x.set('weightedMonth',date);return '/finance/intelligence/analysis?'+x}
 const table=(values:Record<string,WeightedDistribution>,label:string)=><NexusDataTable label={label} columns={[{label:'Indicador'},{label:'Esperanza',numeric:true},{label:'P05',numeric:true},{label:'Mediana',numeric:true},{label:'P95',numeric:true},{label:'Media cola inferior 5%',numeric:true},{label:'Media cola superior 5%',numeric:true}]} rows={Object.entries(values).map(([k,v])=>({id:k,search:weightedScenarioMetrics[k],cells:[weightedScenarioMetrics[k],fmt(v.expected),fmt(v.p05),fmt(v.p50),fmt(v.p95),fmt(v.lower_tail_mean_5_percent),fmt(v.upper_tail_mean_5_percent)]}))}/>
 return <section className="panel"><h2>Distribución de escenarios con probabilidades explícitas</h2><p>Utiliza esta herramienta únicamente si las revisiones representan estados futuros mutuamente excluyentes del mismo negocio, no decisiones distintas que se ejecutarían simultáneamente. Los pesos son probabilidades ingresadas por ti; no se estiman a partir del mercado. Deben sumar 10.000 puntos básicos (100%).</p>
 {org&&refs.length>=2&&<form method="get"><input type="hidden" name="org" value={org}/><input type="hidden" name="mode" value="weighted-scenarios"/>{refs.map(ref=><input key={ref} type="hidden" name="ref" value={ref}/>)}<fieldset><legend>Probabilidad de cada revisión exacta</legend><div className="op-grid">{pins.map((v,i)=><label key={v.revision_id}>{v.title} · v{v.revision} (puntos básicos)<input name="weight" type="number" min={0} max={10000} step={1} required defaultValue={result?.variants[i]?.weight_bps??params.getAll('weight')[i]??''}/></label>)}</div></fieldset><fieldset><legend>Al menos un límite financiero común</legend><div className="op-grid">{Object.entries(riskDefinitions).map(([k,d])=><label key={k}>{d.label} · {d.direction==='min'?'mínimo':'máximo'} ({d.unit==='money'?currency:d.unit==='percent'?'%':d.unit==='multiple'?'veces':'días'})<input name={k} inputMode="decimal" maxLength={d.unit==='money'?26:14} defaultValue={result?.rules[k]??params.get(k)??''} placeholder="Sin límite"/></label>)}</div></fieldset><button type="submit">Calcular distribución ponderada</button></form>}
 {error&&<p role="alert">{error}</p>}
 {result&&<><NexusDataTable label="Estados futuros y probabilidades aportadas" columns={[{label:'Revisión'},{label:'Peso'},{label:'Resultado neto',numeric:true},{label:'Efectivo final',numeric:true},{label:'Déficit máximo',numeric:true},{label:'Límites'}]} rows={result.variants.map(v=>({id:v.revision_id,search:v.title,cells:[<Link key={v.revision_id} href={'/finance/intelligence/scenarios?'+new URLSearchParams({org:result.organization_id,scenario:v.scenario_id,revision:v.revision_id})}>{v.title} · v{v.revision}</Link>,pct(v.weight_bps),fmt(v.horizon.net_profit),fmt(v.horizon.closing_cash),fmt(v.horizon.funding_gap),states[v.risk_status]]}))}/>
 {table(result.distributions,'Distribución financiera del horizonte')}
 <NexusDataTable label="Probabilidades de eventos durante el horizonte" columns={[{label:'Evento'},{label:'Probabilidad o intervalo'},{label:'Masa desconocida'}]} rows={[...Object.entries(result.events).map(([k,v])=>({id:k,search:events[k],cells:[events[k],interval(v),pct(v.unknown_bps)]})),...Object.entries(result.rule_events).map(([k,v])=>({id:'rule:'+k,search:riskDefinitions[k].label,cells:[riskDefinitions[k].label,interval(v),pct(v.unknown_bps)]}))]}/>
 <p>La probabilidad de incumplir alguna vez se calcula por trayectoria completa y no se suma entre meses. La información desconocida mantiene un intervalo de probabilidad; no se imputa cumplimiento.</p>
 <NexusDataTable label="Exposición mensual ponderada" columns={[{label:'Mes'},{label:'Resultado neto esperado',numeric:true},{label:'Efectivo final esperado',numeric:true},{label:'Incumplimiento'},{label:'Detalle'}]} rows={result.months.map(m=>({id:m.month_start,search:m.month_start,cells:[m.month_start.slice(0,7),fmt(m.distributions.net_profit.expected),fmt(m.distributions.closing_cash.expected),interval(m.risk_breach),<Link key={m.month_start} href={monthHref(m.month_start)}>Consultar</Link>]}))}/>
 {month&&<><h3>Distribución de {month.month_start.slice(0,7)}</h3>{table(month.distributions,'Distribución mensual de resultados y liquidez')}<NexusDataTable label="Probabilidad mensual por límite" columns={[{label:'Indicador'},{label:'Intervalo'},{label:'Masa desconocida'}]} rows={Object.entries(month.rules).map(([k,v])=>({id:k,search:riskDefinitions[k].label,cells:[riskDefinitions[k].label,interval(v),pct(v.unknown_bps)]}))}/></>}
 <p>Los valores esperados y cuantiles son condicionales a los pesos introducidos. No constituyen garantías ni pronósticos estadísticamente validados.</p><Link href={'/api/financial-intelligence/weighted-scenarios?'+q}>Consultar distribución exacta (JSON)</Link></>}
 </section>
}
