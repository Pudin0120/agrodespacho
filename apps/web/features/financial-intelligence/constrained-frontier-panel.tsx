import Link from 'next/link'
import {NexusDataTable} from '../design/nexus-data-table'
import {formatFinancialAmount} from '../finance/financial-model.mjs'
import {frontierMetrics} from './decision-frontier.mjs'
import {riskDefinitions} from './risk-policy.mjs'
import type {ConstrainedFrontier} from './constrained-frontier.mjs'
import type {ScenarioComparison} from './scenario-comparison.mjs'
const defaults=['net_profit','minimum_cash','total_liabilities']
const reasons:Record<string,string>={risk_limit_breach:'Incumplimiento de límite',risk_data_unknown:'Datos insuficientes',operational_review_required:'Revisión operativa requerida',cash_shortfall:'Déficit de efectivo'}
export function ConstrainedFrontierPanel({comparison,result,error,params}:{comparison:ScenarioComparison|null;result:ConstrainedFrontier|null;error:string|null;params:URLSearchParams}){
 if(!comparison&&!result&&!error)return null
 const org=result?.organization_id??comparison?.organization_id,pins=result?.variants??comparison?.variants??[],currency=result?.currency_code??comparison?.currency_code??'COP'
 const refs=pins.map(p=>p.scenario_id+':'+p.revision_id)
 const selected=result?.selected_metrics??(params.getAll('metric').length?params.getAll('metric'):defaults)
 const fmt=(v:string)=>formatFinancialAmount(v,currency),name=(id:string)=>{const p=pins.find(v=>v.revision_id===id);return p?p.title+' · v'+p.revision:id}
 const q=new URLSearchParams({org:org??'',...(result?.rules??{})})
 for(const ref of refs)q.append('ref',ref)
 for(const k of selected)q.append('metric',k)
 return <section className="panel"><h2>Frontera con restricciones financieras</h2><p>Primero se excluyen las revisiones que incumplen algún límite, presentan datos insuficientes, requieren revisión operativa o tienen déficit de efectivo. Luego se calcula la dominancia únicamente entre las revisiones restantes. La admisibilidad es un control de esta simulación, no una aprobación contable ni una garantía de viabilidad.</p>
 {org&&refs.length>=2&&<form method="get"><input type="hidden" name="org" value={org}/><input type="hidden" name="mode" value="constrained-frontier"/>{refs.map(ref=><input key={ref} type="hidden" name="ref" value={ref}/>)}<fieldset><legend>Selecciona al menos dos criterios</legend>{Object.entries(frontierMetrics).map(([k,d])=><label key={k}><input type="checkbox" name="metric" value={k} defaultChecked={selected.includes(k)}/>{d.label} · {d.direction==='max'?'Maximizar':'Minimizar'}</label>)}</fieldset><fieldset><legend>Define al menos un límite financiero</legend><div className="op-grid">{Object.entries(riskDefinitions).map(([k,d])=><label key={k}>{d.label} · {d.direction==='min'?'mínimo':'máximo'} ({d.unit==='money'?currency:d.unit==='percent'?'%':d.unit==='multiple'?'veces':'días'})<input name={k} inputMode="decimal" maxLength={d.unit==='money'?26:14} defaultValue={result?.rules[k]??params.get(k)??''} placeholder="Sin límite"/></label>)}</div></fieldset><button type="submit">Evaluar admisibilidad y dominancia</button></form>}
 {error&&<p role="alert">{error}</p>}
 {result&&<><p role="status">{result.coverage.admissible} de {result.coverage.selected} revisiones pasan los controles. {result.coverage.non_dominated} sin dominancia entre las admisibles. {result.coverage.admissible===0?'No hay alternativas admisibles con estas condiciones. No se selecciona automáticamente una alternativa.':''}</p>
 <NexusDataTable label="Admisibilidad y frontera restringida" columns={[{label:'Revisión'},{label:'Estado original'},{label:'Estado restringido'},{label:'Motivos de exclusión'},{label:'Límites incumplidos'},{label:'Límites desconocidos'},{label:'Dominada por admisibles'}]} rows={result.variants.map(v=>({id:v.revision_id,search:v.title,cells:[name(v.revision_id),v.status==='dominated'?'Dominada':'Sin dominancia',v.constrained_status==='excluded'?'Excluida':v.constrained_status==='dominated'?'Dominada':'Sin dominancia',v.exclusion_reasons.map(k=>reasons[k]??k).join(', ')||'—',v.breached_rules.map(k=>riskDefinitions[k].label).join(', ')||'—',v.unknown_rules.map(k=>riskDefinitions[k].label).join(', ')||'—',v.eligible_dominated_by.map(name).join(', ')||'—']}))}/>
 <NexusDataTable label="Valores de las alternativas admisibles" columns={[{label:'Revisión'},...result.selected_metrics.map(k=>({label:frontierMetrics[k].label,numeric:true}))]} rows={result.variants.filter(v=>v.admissible).map(v=>({id:v.revision_id,search:v.title,cells:[name(v.revision_id),...result.selected_metrics.map(k=>fmt(v.metrics[k].value))]}))}/>
 <NexusDataTable label="Intervalos observados entre admisibles" columns={[{label:'Criterio'},{label:'Mínimo',numeric:true},{label:'Máximo',numeric:true}]} rows={result.selected_metrics.map(k=>({id:k,search:frontierMetrics[k].label,cells:[frontierMetrics[k].label,result.eligible_bounds[k]?fmt(result.eligible_bounds[k]!.minimum):'—',result.eligible_bounds[k]?fmt(result.eligible_bounds[k]!.maximum):'—']}))}/>
 <Link href={'/api/financial-intelligence/constrained-frontier?'+q}>Consultar frontera restringida exacta (JSON)</Link></>}
 </section>
}
