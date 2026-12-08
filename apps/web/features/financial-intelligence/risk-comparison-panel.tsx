import Link from 'next/link'
import {NexusDataTable} from '../design/nexus-data-table'
import {formatFinancialAmount} from '../finance/financial-model.mjs'
import {riskDefinitions,type RiskDefinition} from './risk-policy.mjs'
import type {MultiRiskResult,RiskState} from './risk-comparison.mjs'
import type {ScenarioComparison} from './scenario-comparison.mjs'
const labels:Record<RiskState,string>={pass:'Dentro del límite',breach:'Fuera del límite',unknown:'Sin dato suficiente'}
const states:RiskState[]=['pass','breach','unknown']
function fmt(value:string|null,d:RiskDefinition,currency:string){
 if(value===null)return '—'
 return d.unit==='money'?formatFinancialAmount(value,currency):value+(d.unit==='percent'?' %':d.unit==='multiple'?' ×':' días')
}
export function RiskComparisonPanel({comparison,result,error,params}:{comparison:ScenarioComparison|null;result:MultiRiskResult|null;error:string|null;params:URLSearchParams}){
 if(!result&&!error&&!comparison)return null
 const org=result?.organization_id??comparison?.organization_id
 if(!org)return <section className="panel"><h2>Exposición comparada a límites de riesgo</h2><p role="alert">{error}</p></section>
 const pins=result?.variants??comparison?.variants??[],currency=result?.currency_code??comparison?.currency_code??'COP'
 const refs=pins.map(p=>p.scenario_id+':'+p.revision_id),q=new URLSearchParams({org,...(result?.rules??{})})
 for(const ref of refs)q.append('ref',ref)
 const link=(month:string)=>{const p=new URLSearchParams(q);p.set('mode','risk-comparison');p.set('riskComparisonMonth',month);return '/finance/intelligence/analysis?'+p}
 const month=result?.months.find(m=>m.month_start===params.get('riskComparisonMonth'))??result?.months[0]
 const name=(id:string)=>{const p=pins.find(v=>v.revision_id===id);return p?p.title+' · v'+p.revision:id}
 const c=result?.coverage
 return <section className="panel"><h2>Exposición comparada a límites de riesgo</h2><p>Aplica los mismos límites explícitos a todas las revisiones seleccionadas. Un incumplimiento prevalece sobre un dato desconocido, pero ningún dato desconocido se convierte en cumplimiento. Las frecuencias son conteos de casos evaluados, no probabilidades.</p>
 {refs.length>=2&&<form method="get"><input type="hidden" name="org" value={org}/><input type="hidden" name="mode" value="risk-comparison"/>{refs.map(ref=><input key={ref} type="hidden" name="ref" value={ref}/>)}<div className="op-grid">{Object.entries(riskDefinitions).map(([k,d])=><label key={k}>{d.label} · {d.direction==='min'?'mínimo':'máximo'} ({d.unit==='money'?currency:d.unit==='percent'?'%':d.unit==='multiple'?'veces':'días'})<input name={k} inputMode="decimal" maxLength={d.unit==='money'?26:14} defaultValue={result?.rules[k]??params.get(k)??''} placeholder="Sin límite"/></label>)}</div><button type="submit">Evaluar todos los escenarios</button></form>}
 {error&&<p role="alert">{error}</p>}
 {result&&c&&<><p role="status"><strong>{labels[c.calendar_months.status]}</strong> · {c.scenarios} revisiones × {c.months} meses. {c.all_scenarios_pass_months} meses en los que todas cumplen; {c.all_scenarios_breach_months} meses en los que todas presentan al menos un incumplimiento. Observaciones escenario-mes: {c.scenario_months.pass} dentro, {c.scenario_months.breach} fuera y {c.scenario_months.unknown} desconocidas sin incumplimiento detectado.</p>
 <NexusDataTable label="Exposición por escenario y transición desde referencia" columns={[{label:'Revisión'},{label:'Meses dentro',numeric:true},{label:'Meses fuera',numeric:true},{label:'Desconocidos',numeric:true},{label:'Fuera → dentro',numeric:true},{label:'Dentro → fuera',numeric:true},{label:'Fuera → desconocido',numeric:true},{label:'Estado'}]} rows={result.variants.map((v,i)=>({id:v.revision_id,search:v.title,cells:[<Link key={v.revision_id} href={'/finance/intelligence/scenarios?'+new URLSearchParams({org,scenario:v.scenario_id,revision:v.revision_id})}>{i===0?'Referencia · ':''}{name(v.revision_id)}</Link>,v.coverage.pass_months,v.coverage.breach_months,v.coverage.unknown_months,v.reference_transitions.breach_to_pass,v.reference_transitions.pass_to_breach,v.reference_transitions.breach_to_unknown,labels[v.coverage.status]]}))}/>
 <NexusDataTable label="Exposición conjunta por indicador" columns={[{label:'Indicador'},{label:'Límite'},{label:'Peor holgura'},{label:'Revisión y fecha'},{label:'Observaciones fuera',numeric:true},{label:'Observaciones desconocidas',numeric:true},{label:'Meses todas fuera',numeric:true},{label:'Meses algunas fuera',numeric:true}]} rows={Object.entries(result.summary).map(([k,s])=>{const d=riskDefinitions[k];return {id:k,search:d.label,cells:[d.label,fmt(s.threshold,d,currency),fmt(s.worst?.distance??null,d,currency),s.worst?name(s.worst.revision_id)+' · '+s.worst.month_start.slice(0,7):'—',s.observations.breach,s.observations.unknown,s.all_scenarios_breach_months,s.some_scenarios_breach_months]}})}/>
 <NexusDataTable label="Mapa mensual de exposición por revisión" columns={[{label:'Mes'},...result.variants.map(v=>({label:name(v.revision_id)})),{label:'Estado conjunto'},{label:'Detalle'}]} rows={result.months.map((m,i)=>({id:m.month_start,search:m.month_start,cells:[m.month_start.slice(0,7),...result.variants.map(v=>labels[v.months[i].status]),labels[m.status],<Link key={m.month_start} href={link(m.month_start)}>Consultar</Link>]}))}/>
 {month&&<><h3>Indicadores de {month.month_start.slice(0,7)}</h3><NexusDataTable label="Valores y límites por revisión" columns={[{label:'Indicador'},{label:'Límite'},...result.variants.map(v=>({label:name(v.revision_id)}))]} rows={Object.entries(month.rules).map(([k,s])=>{const d=riskDefinitions[k];return {id:k,search:d.label,cells:[d.label,fmt(result.rules[k],d,currency),...s.observations.map(v=>fmt(v.value,d,currency)+' · '+labels[v.status]+(v.distance!==null?' · Holgura '+fmt(v.distance,d,currency):''))]}})}/>
 <details><summary>Transiciones completas de estado por revisión</summary><NexusDataTable label="Transiciones de riesgo desde la referencia" columns={[{label:'Revisión'},{label:'Estado base'},...states.map(s=>({label:labels[s],numeric:true}))]} rows={result.variants.slice(1).flatMap(v=>states.map(a=>({id:v.revision_id+':'+a,search:v.title+' '+labels[a],cells:[name(v.revision_id),labels[a],...states.map(b=>v.reference_transitions[`${a}_to_${b}`])]})))}/></details></>}
 <Link href={'/api/financial-intelligence/risk-comparison?'+q}>Consultar exposición exacta (JSON)</Link></>}
 </section>
}
