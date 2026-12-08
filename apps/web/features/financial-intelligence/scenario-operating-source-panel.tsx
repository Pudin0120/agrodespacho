import {NexusDataTable} from '../design/nexus-data-table'
import {formatFinancialAmount} from '../finance/financial-model.mjs'
import {bucketLabels} from './labels'
import type {VerifiedOperatingSource,OperatingSource} from './operating-source.mjs'

export function ScenarioOperatingSourcePanel({source,verified,currency}:{source:OperatingSource;verified:VerifiedOperatingSource;currency:string}){
 const fmt=(value:string|null)=>value===null?'—':formatFinancialAmount(value,currency)
 const drivers=source.plan.sales.length+source.plan.purchases.length+source.plan.expenses.length+source.plan.opening_settlements.length
 return <section className="panel"><h2>Hipótesis operativas reproducibles</h2>
 <p>Compilador v{verified.compiler_version} · {drivers} hipótesis · {verified.generated_event_ids.length} movimientos verificados · {verified.manual_event_ids.length} ajustes independientes.</p>
 <p>Se reconstruyeron los movimientos generados con las cantidades, precios y vencimientos originales, y se comprobó que coinciden exactamente con la revisión. Los controles siguientes corresponden solo a la fuente operativa, no incluyen ajustes manuales.</p>
 <NexusDataTable label="Operaciones generadas desde hipótesis" columns={[{label:'Fecha'},{label:'Concepto'},{label:'Cuenta'},{label:'Neto',numeric:true},{label:'Impuesto',numeric:true},{label:'Total',numeric:true},{label:'Costo de venta',numeric:true}]} rows={verified.accruals.map(a=>({id:a.source_id,search:a.source_label+' '+a.date,cells:[a.date,a.source_label,bucketLabels[a.bucket]??a.bucket,fmt(a.net_amount),fmt(a.tax),fmt(a.gross_amount),fmt(a.cost_of_sale)]}))}/>
 <NexusDataTable label="Control de vencimientos de la fuente operativa" columns={[{label:'Cuenta'},{label:'Saldo inicial sin programar',numeric:true},{label:'Saldo final de la fuente',numeric:true},{label:'Vencimientos posteriores',numeric:true}]} rows={verified.maturity_control.map(m=>({id:m.bucket,search:bucketLabels[m.bucket]??m.bucket,cells:[bucketLabels[m.bucket]??m.bucket,fmt(m.opening_unscheduled),fmt(m.closing_balance),fmt(m.scheduled_after_horizon)]}))}/>
 {verified.scheduled_after_horizon.length>0&&<NexusDataTable label="Vencimientos conservados después del horizonte" columns={[{label:'Fecha'},{label:'Concepto'},{label:'Cuenta'},{label:'Importe',numeric:true}]} rows={verified.scheduled_after_horizon.map((m,i)=>({id:m.source_id+':'+i,search:m.source_label+' '+m.due_date,cells:[m.due_date,m.source_label,bucketLabels[m.bucket]??m.bucket,fmt(m.amount)]}))}/>}
 </section>
}
