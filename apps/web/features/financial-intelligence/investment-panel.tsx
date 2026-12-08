import Link from 'next/link'
import {MoneyCards} from '../finance/nexus-finance'
import {NexusDataTable} from '../design/nexus-data-table'
import {formatFinancialAmount} from '../finance/financial-model.mjs'
import {evaluateScenarioInvestment,parseInvestmentParams,type ScenarioInvestment,type InvestmentOptions} from './investment-analysis.mjs'
import type {ScenarioComparison} from './scenario-comparison.mjs'
const defaults:InvestmentOptions={initial_outlay:'0.00',terminal_cash:'0.00',monthly_discount_bps:0}
const reasons:Record<string,string>={requires_initial_outlay_and_positive_receipts:'Se requieren salidas y cobros positivos posteriores.',nonconventional_cash_flows:'El flujo no tiene un único cambio de signo de negativo a positivo: no se estima una TIR convencional.',root_outside_monthly_rate_bounds:'La raíz queda fuera del intervalo de tasas mensual admitido.'}
export function InvestmentPanel({comparison,params}:{comparison:ScenarioComparison;params:URLSearchParams}){
 if(comparison.variants.length!==2)return <section className="panel"><h2>Evaluación incremental de inversión</h2><p>Selecciona exactamente una referencia y una alternativa para valorar el flujo diferencial.</p></section>
 const [reference,alternative]=comparison.variants,refs=[reference,alternative].map(v=>v.scenario_id+':'+v.revision_id)
 let policy=defaults,result:ScenarioInvestment|null=null,failed=false
 if(params.get('mode')==='investment')try{policy=parseInvestmentParams(params);result=evaluateScenarioInvestment(comparison,policy)}catch{failed=true}
 const q=new URLSearchParams({org:comparison.organization_id,...Object.fromEntries(Object.entries(policy).map(([k,v])=>[k,String(v)]))})
 for(const r of refs)q.append('ref',r)
 const fmt=(v:string)=>formatFinancialAmount(v,comparison.currency_code),recover=(v:number|null)=>v===null?'No recuperado':v===0?'Momento inicial':'Fin del mes '+v
 const s=result?.summary
 const percent=(bps:number)=> (bps/100).toFixed(2)+' %'
 return <section className="panel"><h2>Evaluación incremental de inversión</h2><p>Alternativa: <strong>{alternative.title}</strong>. Referencia: <strong>{reference.title}</strong>. Se valoran únicamente diferencias de flujos operativos y de inversión según su clasificación original; se excluyen los flujos de financiación. Si los intereses están clasificados como operativos, siguen incluidos: no es un flujo libre de financiación puro.</p>
 <form method="get"><input type="hidden" name="org" value={comparison.organization_id}/><input type="hidden" name="mode" value="investment"/>{refs.map(ref=><input key={ref} type="hidden" name="ref" value={ref}/>)}
 <div className="op-grid"><label>Desembolso adicional inicial ({comparison.currency_code})<input name="initial_outlay" inputMode="decimal" pattern="[0-9]{1,22}([.][0-9]{1,2})?" maxLength={25} required defaultValue={policy.initial_outlay}/></label><label>Flujo terminal adicional (positivo o negativo)<input name="terminal_cash" inputMode="decimal" pattern="[-]?[0-9]{1,22}([.][0-9]{1,2})?" maxLength={26} required defaultValue={policy.terminal_cash}/></label><label>Tasa efectiva mensual en puntos básicos (100 = 1%)<input name="monthly_discount_bps" type="number" min={0} max={20000} step={1} required defaultValue={policy.monthly_discount_bps}/></label></div><button type="submit">Evaluar inversión</button></form>
 <p>Incluye desembolsos y valor terminal adicionales solo si no están ya contemplados en las revisiones. No se añade automáticamente valor residual, capital de trabajo recuperado ni impuestos. Se descuenta al cierre de cada mes.</p>
 {failed&&<p role="alert">No se pudo validar el cálculo de inversión con las hipótesis ingresadas.</p>}
 {result&&s&&<><MoneyCards currency={comparison.currency_code} items={[{label:'Valor presente neto',value:s.net_present_value,tone:'primary'},{label:'Flujo nominal neto',value:s.net_nominal_cash},{label:'Valor presente de entradas netas',value:s.present_inflows},{label:'Valor presente de salidas netas',value:s.present_outflows}]}/>
 <p>Signo exacto del VPN: {s.npv_sign==='positive'?'positivo':s.npv_sign==='negative'?'negativo':'cero'}. Índice de valor presente de flujos netos positivos / negativos: {s.benefit_cost_ratio??'No definido'}. No representa un índice de beneficios y costos brutos.</p>
 <p>TIR mensual: {s.monthly_irr.status==='exact'&&s.monthly_irr.exact_bps!==null?percent(s.monthly_irr.exact_bps):s.monthly_irr.status==='bracketed'&&s.monthly_irr.lower_bps!==null&&s.monthly_irr.upper_bps!==null?percent(s.monthly_irr.lower_bps)+' a '+percent(s.monthly_irr.upper_bps):reasons[s.monthly_irr.reason??'']??'No definida'}.</p>
 <p>Recuperación nominal inicial: {recover(s.nominal_recovery.first_period)}; sostenida: {recover(s.nominal_recovery.sustained_period)}. Recuperación descontada inicial: {recover(s.discounted_recovery.first_period)}; sostenida: {recover(s.discounted_recovery.sustained_period)}.</p>
 <NexusDataTable label="Flujo incremental y valoración descontada" columns={[{label:'Período'},{label:'Operación',numeric:true},{label:'Inversión',numeric:true},{label:'Financiación excluida',numeric:true},{label:'Terminal adicional',numeric:true},{label:'Flujo neto',numeric:true},{label:'Valor presente',numeric:true},{label:'Acumulado nominal',numeric:true},{label:'Acumulado descontado',numeric:true}]} rows={result.periods.map(r=>({id:String(r.period),search:r.month_start??'Inicial',cells:[r.month_start??'Inicial',fmt(r.operating),fmt(r.investing),fmt(r.excluded_financing),fmt(r.terminal_cash),fmt(r.cash_flow),fmt(r.discounted_cash_flow),fmt(r.cumulative_cash_flow),fmt(r.cumulative_discounted_cash_flow)]}))}/>
 <Link href={'/api/financial-intelligence/investment?'+q}>Consultar valoración exacta (JSON)</Link></>}
 </section>
}
