import {NexusDataTable} from '../design/nexus-data-table'
import {formatFinancialAmount} from '../finance/financial-model.mjs'
import {analyzeHistoricalIndicators,analyzeProjectedIndicators,indicatorDefinitions,type IndicatorAnalysis,type Indicator} from './indicators.mjs'
import type {ProjectionResult} from './projection-ledger.mjs'
import type {ApprovedStatements} from './historical-statements.mjs'
const reasons:Record<string,string>={zero_denominator:'Denominador cero',negative_denominator:'Denominador negativo',negative_numerator:'Numerador negativo',nonpositive_equity:'Patrimonio no positivo',opening_balance_unavailable:'Sin apertura comparable',actual_cash_flow_unavailable:'Sin estado de flujo real',component_unavailable:'Componente no disponible'}
export function displayIndicator(m:Indicator,currency:string){
 if(m.value===null)return '— ('+(reasons[m.reason??'']??'No disponible')+')'
 return m.unit==='money'?formatFinancialAmount(m.value,currency):m.value+(m.unit==='percent'?' %':m.unit==='multiple'?' ×':' días')
}
export function IndicatorPanel({statement,projection}:{statement?:ApprovedStatements;projection?:ProjectionResult}){
 let data:IndicatorAnalysis
 try{if(projection)data=analyzeProjectedIndicators(projection);else if(statement)data=analyzeHistoricalIndicators(statement);else return null}catch{return <section className="panel"><p role="alert">No se pudieron conciliar los indicadores con los estados financieros.</p></section>}
 return <section className="panel"><h2>Indicadores financieros y capital de trabajo</h2><p>{projection?'Indicadores simulados de cada mes, con saldos promedio de apertura y cierre.':'Indicadores históricos aprobados. Sin apertura comparable y estado de flujo real no se estiman rotaciones, retornos ni conversiones de efectivo.'} Los retornos corresponden al período, no están anualizados. No se infiere salud financiera por un umbral universal.</p>
 <NexusDataTable label="Indicadores por período" columns={[{label:'Indicador'},...data.periods.map(p=>({label:p.month_start.slice(0,7),numeric:true}))]} rows={Object.entries(indicatorDefinitions).map(([k,[label,definition]])=>({id:k,search:label+' '+definition,cells:[<span key={k}>{label}<small style={{display:'block'}}>{definition}</small></span>,...data.periods.map(p=>displayIndicator(p.metrics[k],data.currency_code))]}))}/>
 </section>
}
