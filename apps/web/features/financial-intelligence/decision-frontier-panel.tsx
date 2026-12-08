import Link from 'next/link'
import {NexusDataTable} from '../design/nexus-data-table'
import {formatFinancialAmount} from '../finance/financial-model.mjs'
import {frontierMetrics,type FrontierResult} from './decision-frontier.mjs'
import type {ScenarioComparison} from './scenario-comparison.mjs'
const defaults=['net_profit','minimum_cash','total_liabilities']
export function DecisionFrontierPanel({comparison,result,error,params}:{comparison:ScenarioComparison|null;result:FrontierResult|null;error:string|null;params:URLSearchParams}){
 if(!comparison&&!result&&!error)return null
 const org=result?.organization_id??comparison?.organization_id
 const pins=result?.variants??comparison?.variants??[],currency=result?.currency_code??comparison?.currency_code??'COP'
 const refs=pins.map(p=>p.scenario_id+':'+p.revision_id)
 const selected=result?.selected_metrics??(params.getAll('metric').length?params.getAll('metric'):defaults)
 const fmt=(v:string)=>formatFinancialAmount(v,currency)
 const name=(id:string)=>{const p=pins.find(v=>v.revision_id===id);return p?p.title+' · v'+p.revision:id}
 const q=new URLSearchParams({org:org??''})
 for(const ref of refs)q.append('ref',ref)
 for(const k of selected)q.append('metric',k)
 return <section className="panel"><h2>Frontera de decisiones multicriterio</h2><p>Selecciona al menos dos criterios. Una revisión domina a otra si no es peor en ninguno y mejora al menos uno. Las alternativas con compromisos entre criterios permanecen sin dominancia. No se asignan ponderaciones ni se suman brechas monetarias de distinto significado.</p>
 {org&&refs.length>=2&&<form method="get"><input type="hidden" name="org" value={org}/><input type="hidden" name="mode" value="frontier"/>{refs.map(ref=><input key={ref} type="hidden" name="ref" value={ref}/>)}<fieldset><legend>Criterios de comparación</legend>{Object.entries(frontierMetrics).map(([k,d])=><label key={k}><input type="checkbox" name="metric" value={k} defaultChecked={selected.includes(k)}/>{d.label} · {d.direction==='max'?'Maximizar':'Minimizar'}</label>)}</fieldset><button type="submit">Calcular frontera</button></form>}
 {error&&<p role="alert">{error}</p>}
 {result&&<><p role="status">{result.frontier_revision_ids.length} de {result.variants.length} revisiones sin dominancia respecto a los criterios elegidos. Esto no implica viabilidad, aprobación, ausencia de alertas ni recomendación de inversión.</p>
 <NexusDataTable label="Alternativas y dominancia financiera" columns={[{label:'Revisión'},...result.selected_metrics.map(k=>({label:frontierMetrics[k].label,numeric:true})),{label:'Dominancia'},{label:'Dominada por'},{label:'Alertas de saldos'}]} rows={result.variants.map(v=>({id:v.revision_id,search:v.title,cells:[<Link key={v.revision_id} href={'/finance/intelligence/scenarios?'+new URLSearchParams({org:result.organization_id,scenario:v.scenario_id,revision:v.revision_id})}>{name(v.revision_id)}</Link>,...result.selected_metrics.map(k=>fmt(v.metrics[k].value)),v.status==='dominated'?'Dominada':'Sin dominancia',v.dominated_by.map(name).join(', ')||'—',v.operational_issues]}))}/>
 <NexusDataTable label="Intervalos observados por criterio" columns={[{label:'Criterio'},{label:'Mínimo',numeric:true},{label:'Máximo',numeric:true},{label:'Amplitud',numeric:true},{label:'Mejor valor',numeric:true},{label:'Revisiones con mejor valor'}]} rows={result.selected_metrics.map(k=>{const b=result.bounds[k];return {id:k,search:frontierMetrics[k].label,cells:[frontierMetrics[k].label,fmt(b.minimum),fmt(b.maximum),fmt(b.range),fmt(b.best),b.best_revision_ids.map(name).join(', ')]}})}/>
 <NexusDataTable label="Distancia individual al mejor valor observado" columns={[{label:'Revisión'},...result.selected_metrics.map(k=>({label:frontierMetrics[k].label,numeric:true}))]} rows={result.variants.map(v=>({id:v.revision_id,search:v.title,cells:[name(v.revision_id),...result.selected_metrics.map(k=>fmt(v.metrics[k].shortfall_from_best))]}))}/>
 <NexusDataTable label="Compromisos entre pares de alternativas" columns={[{label:'Izquierda'},{label:'Derecha'},{label:'Relación'},{label:'Mejor izquierda'},{label:'Mejor derecha'},{label:'Iguales'}]} rows={result.pairs.map(v=>({id:v.left_revision_id+':'+v.right_revision_id,search:name(v.left_revision_id)+' '+name(v.right_revision_id),cells:[name(v.left_revision_id),name(v.right_revision_id),v.relation==='tradeoff'?'Compromiso':v.relation==='equal'?'Iguales':v.relation==='left_dominates'?'Domina izquierda':'Domina derecha',v.left_better.map(k=>frontierMetrics[k].label).join(', ')||'—',v.right_better.map(k=>frontierMetrics[k].label).join(', ')||'—',v.equal.map(k=>frontierMetrics[k].label).join(', ')||'—']}))}/>
 <p>Los extremos corresponden exclusivamente a las revisiones seleccionadas. No son intervalos de confianza ni una frontera optimizada de todas las decisiones posibles.</p><Link href={'/api/financial-intelligence/frontier?'+q}>Consultar frontera exacta (JSON)</Link></>}
 </section>
}
