import Link from 'next/link'
import {MoneyCards} from '../finance/nexus-finance'
import {NexusDataTable} from '../design/nexus-data-table'
import {formatFinancialAmount} from '../finance/financial-model.mjs'
import {analyzeBreakEven,type BreakEvenResult} from './break-even.mjs'
import type {PriceThreshold} from './price-threshold.mjs'
import type {ScenarioReplay} from './scenario-replay.mjs'
const reasons:Record<string,string>={negative_input_not_cost_volume_model:'Hay entradas netas negativas; el modelo no aplica.',no_positive_sales_mix:'Sin mezcla positiva de ventas.',nonpositive_contribution_margin:'Margen de contribución no positivo.'}
export function BreakEvenPanel({replay,params,price,priceError}:{replay:ScenarioReplay;params:URLSearchParams;price:PriceThreshold|null;priceError:boolean}){
 const {revision:r,projection:p}=replay,currency=p.currency_code
 const org=r.organization_id,scenario=r.scenario_id,revision=r.revision_id
 let result:BreakEvenResult|null=null,failed=false
 if(params.get('mode')==='break-even')try{const values=params.getAll('monthly_target');if(values.length!==1)throw Error('invalid target');result=analyzeBreakEven(p,values[0])}catch{failed=true}
 const fmt=(v:string|null)=>v===null?'—':formatFinancialAmount(v,currency)
 const target=result?.monthly_target??'0.00',s=result?.summary
 const sourceEligible=!!r.operating_source&&!!replay.operating_source&&replay.operating_source.manual_event_ids.length===0
 const q=new URLSearchParams({org,scenario,revision,monthly_target:target})
 const priceQuery=new URLSearchParams({org,scenario,revision,target_profit:price?.target_profit??'0.00'})
 const bps=(n:number)=> (n>0?'+':'')+(n/100).toFixed(2)+' %'
 return <>
 <section className="panel"><h2>Punto de equilibrio y meta operativa</h2><p>Modelo condicional: supone que todos los costos directos varían proporcionalmente con los ingresos y los gastos operativos permanecen fijos. No se estima esa clasificación de costos a partir de datos históricos. La mezcla de ventas se conserva dentro de cada período; no representa una proyección de cobros ni un equilibrio financiero después de impuestos.</p>
 <form method="get"><input type="hidden" name="org" value={org}/><input type="hidden" name="scenario" value={scenario}/><input type="hidden" name="revision" value={revision}/><input type="hidden" name="mode" value="break-even"/><label>Resultado operativo objetivo por mes ({currency})<input name="monthly_target" inputMode="decimal" pattern="[0-9]{1,22}([.][0-9]{1,2})?" maxLength={25} defaultValue={target} required/></label><button type="submit">Calcular punto de equilibrio</button></form>
 {failed&&<p role="alert">No se pudo conciliar el cálculo o validar la meta ingresada.</p>}
 {result&&s&&<><MoneyCards currency={currency} items={[{label:'Resultado operativo proyectado',value:s.operating_profit},{label:'Ingresos de equilibrio del horizonte',value:s.break_even_revenue??'—'},{label:'Ingresos para alcanzar la meta',value:s.target_revenue??'—'},{label:'Margen de seguridad monetario',value:s.safety_margin??'—'}]}/>
 <p>{s.reason?reasons[s.reason]:s.status==='target_met'?'La contribución proyectada cubre la meta.':'La contribución proyectada no cubre la meta.'} Meta acumulada: {fmt(s.target_operating_profit)}. La mezcla acumulada puede diferir de los meses individuales.</p>
 <NexusDataTable label="Punto de equilibrio mensual" columns={[{label:'Mes'},{label:'Ingresos',numeric:true},{label:'Costos directos',numeric:true},{label:'Gastos',numeric:true},{label:'Margen contribución',numeric:true},{label:'Equilibrio',numeric:true},{label:'Ingresos meta',numeric:true},{label:'Holgura',numeric:true},{label:'Estado'}]} rows={result.months.map(m=>({id:m.month_start,search:m.month_start,cells:[m.month_start,fmt(m.operating_revenue),fmt(m.direct_costs),fmt(m.operating_expenses),m.contribution_margin_percent===null?'—':m.contribution_margin_percent+' %',fmt(m.break_even_revenue),fmt(m.target_revenue),fmt(m.safety_margin),m.reason?reasons[m.reason]:m.status==='target_met'?'Meta cubierta':'Meta no cubierta']}))}/>
 <Link href={'/api/financial-intelligence/break-even?'+q}>Consultar cálculo exacto (JSON)</Link></>}
 </section>
 <section className="panel"><h2>Umbral inverso de precio de venta</h2><p>Calcula el menor cambio porcentual uniforme de precios que alcanza una meta de resultado operativo en todo el horizonte, conservando cantidades, costos unitarios, gastos y plazos originales. Solo se examina el intervalo de −90% a +200%, sujeto a los límites monetarios y de redondeo de cada fila.</p>
 {!sourceEligible?<p role="status">Se requiere una revisión con hipótesis operativas verificadas y sin movimientos manuales.</p>:<form method="get"><input type="hidden" name="org" value={org}/><input type="hidden" name="scenario" value={scenario}/><input type="hidden" name="revision" value={revision}/><input type="hidden" name="mode" value="price-threshold"/><label>Resultado operativo objetivo de todo el horizonte ({currency})<input name="target_profit" inputMode="decimal" pattern="[0-9]{1,22}([.][0-9]{1,2})?" maxLength={25} required defaultValue={price?.target_profit??'0.00'}/></label><button type="submit">Encontrar umbral de precio</button></form>}
 {priceError&&<p role="alert">No se pudo verificar el umbral con la revisión fijada y la meta ingresada.</p>}
 {price&&<><p role="status">{price.status==='no_sales'?'La fuente no contiene ventas.':price.status==='target_unreachable'?'La meta no se alcanza dentro de los límites admitidos.':price.status==='accounting_threshold_not_replayable'?'Se encontró un límite contable, pero no fue posible reconstruirlo como escenario válido.':price.status==='target_met_at_lower_bound'?'La meta se cumple incluso en el menor precio evaluable.':'Umbral verificado mediante reconstrucción del escenario.'} {price.threshold_bps!==null?'Cambio uniforme: '+bps(price.threshold_bps)+'.':''}</p>
 <p>Ingresos necesarios a cantidades y costos constantes: {fmt(price.required_revenue)}. Resultado base: {fmt(price.baseline.operating_profit)}. {price.domain?'Dominio válido de precios: '+bps(price.domain.minimum_bps)+' a '+bps(price.domain.maximum_bps)+'.':''}</p>
 {price.predecessor&&<p>Un punto básico menos ({bps(price.predecessor.bps)}) deja una brecha frente a la meta de {fmt(price.predecessor.target_shortfall)}.</p>}
 {price.candidate&&<NexusDataTable label="Umbral de precio y efecto de liquidez" columns={[{label:'Indicador'},{label:'Base',numeric:true},{label:'Umbral',numeric:true}]} rows={([['operating_revenue','Ingresos operativos'],['operating_profit','Resultado operativo'],['net_profit','Resultado neto'],['closing_cash','Efectivo final'],['minimum_cash','Efectivo mínimo'],['funding_gap','Déficit máximo'],['closing_receivables','Cartera al cierre']] as const).map(([k,label])=>({id:k,search:label,cells:[label,fmt(price.baseline[k]),fmt(price.candidate![k])]}))}/>}
 <p>Alcanzar la meta de utilidad no garantiza liquidez ni elimina alertas de inventario. No se estima elasticidad de demanda ni probabilidad de ventas.</p><Link href={'/api/financial-intelligence/price-threshold?'+priceQuery}>Consultar umbral exacto (JSON)</Link></>}
 </section></>
}
