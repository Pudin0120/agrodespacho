import Link from 'next/link'
import {NexusDataTable} from '../design/nexus-data-table'
import {formatFinancialAmount} from '../finance/financial-model.mjs'
import {riskDefinitions,evaluateRiskPolicy,parseRiskParams,type RiskResult,type RiskDefinition} from './risk-policy.mjs'
import type {ProjectionResult} from './projection-ledger.mjs'
const labels={pass:'Dentro del límite',breach:'Fuera del límite',unknown:'Sin dato suficiente'}
function fmt(value:string|null,d:RiskDefinition,currency:string){
 if(value===null)return '—'
 return d.unit==='money'?formatFinancialAmount(value,currency):value+(d.unit==='percent'?' %':d.unit==='multiple'?' ×':' días')
}
export function RiskPolicyPanel({org,scenario,revision,projection,params}:{org:string;scenario:string;revision:string;projection:ProjectionResult;params:URLSearchParams}){
 let result:RiskResult|null=null,failed=false
 if(params.get('mode')==='risk')try{result=evaluateRiskPolicy(projection,parseRiskParams(params))}catch{failed=true}
 const q=new URLSearchParams({org,scenario,revision,...(result?.rules??{})})
 const currency=projection.currency_code
 return <section className="panel"><h2>Política de riesgo financiero</h2><p>Define tus propios límites de control. Deja en blanco los que no deseas evaluar. No son umbrales regulatorios, comparaciones sectoriales ni condiciones bancarias certificadas.</p>
 <form method="get"><input type="hidden" name="org" value={org}/><input type="hidden" name="scenario" value={scenario}/><input type="hidden" name="revision" value={revision}/><input type="hidden" name="mode" value="risk"/>
 <div className="op-grid">{Object.entries(riskDefinitions).map(([k,d])=><label key={k}>{d.label} · {d.direction==='min'?'mínimo':'máximo'} ({d.unit==='money'?currency:d.unit==='percent'?'%':d.unit==='multiple'?'veces':'días'})<input name={k} inputMode="decimal" maxLength={d.unit==='money'?26:14} defaultValue={result?.rules[k]??params.get(k)??''} placeholder="Sin límite"/></label>)}</div><button type="submit">Evaluar límites</button></form>
 {failed&&<p role="alert">Selecciona al menos un límite válido. No se pudo evaluar la política.</p>}
 {result&&<><p role="status"><strong>{labels[result.coverage.status]}</strong> · {result.coverage.pass_months} meses dentro de todos los límites · {result.coverage.breach_months} con al menos una desviación · {result.coverage.unknown_months} sin datos suficientes y sin desviación detectada.</p>
 <NexusDataTable label="Exposición por límite financiero" columns={[{label:'Indicador'},{label:'Límite',numeric:true},{label:'Peor valor',numeric:true},{label:'Menor holgura',numeric:true},{label:'Meses fuera',numeric:true},{label:'Meses desconocidos',numeric:true},{label:'Primera desviación'},{label:'Racha máxima',numeric:true},{label:'Estado'}]} rows={Object.entries(result.summary).map(([k,v])=>{const d=riskDefinitions[k];return {id:k,search:d.label,cells:[d.label,fmt(v.threshold,d,currency),fmt(v.worst?.value??null,d,currency),fmt(v.worst?.distance??null,d,currency),v.breach_months,v.unknown_months,v.first_breach_month??'—',v.longest_breach_run,labels[v.status]]}})}/>
 <NexusDataTable label="Evaluación mensual de límites" columns={[{label:'Mes'},...Object.keys(result.rules).map(k=>({label:riskDefinitions[k].label})),{label:'Estado mensual'}]} rows={result.months.map(m=>({id:m.month_start,search:m.month_start,cells:[m.month_start,...Object.keys(result!.rules).map(k=>fmt(m.values[k].value,riskDefinitions[k],currency)+' · '+labels[m.values[k].status]),labels[m.status]]}))}/>
 <p>Holgura negativa indica incumplimiento; el límite exacto se considera cumplido. Las razones sin denominador positivo permanecen desconocidas. Se evalúan las razones con la precisión mostrada y no se infieren probabilidades.</p><Link href={'/api/financial-intelligence/risk?'+q}>Consultar evaluación exacta (JSON)</Link></>}
 </section>
}
