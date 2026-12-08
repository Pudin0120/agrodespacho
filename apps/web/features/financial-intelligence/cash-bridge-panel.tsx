import Link from 'next/link'
import {NexusDataTable} from '../design/nexus-data-table'
import {MoneyCards} from '../finance/nexus-finance'
import {formatFinancialAmount} from '../finance/financial-model.mjs'
import {bucketLabels} from './labels'
import {analyzeCashBridge,cashBridgeLabels,type CashBridge} from './cash-bridge.mjs'
import type {ScenarioReplay} from './scenario-replay.mjs'
export function CashBridgePanel({replay,params}:{replay:ScenarioReplay;params:URLSearchParams}){
 const r=replay.revision,p=replay.projection,currency=p.currency_code
 const query=new URLSearchParams({org:r.organization_id,scenario:r.scenario_id,revision:r.revision_id})
 const href=(month?:string)=>{const q=new URLSearchParams(query);q.set('mode','cash-bridge');if(month)q.set('bridgeMonth',month);return '/finance/intelligence/analysis?'+q}
 let result:CashBridge|null=null,failed=false
 if(params.get('mode')==='cash-bridge')try{result=analyzeCashBridge(p)}catch{failed=true}
 const fmt=(v:string)=>formatFinancialAmount(v,currency),label=(k:string)=>bucketLabels[k]??k
 const month=result?.months.find(m=>m.month_start===params.get('bridgeMonth'))??result?.months[0]
 const summary=result?.summary
 return <section className="panel"><h2>Puente de resultado a efectivo</h2><p>Reconcilia el resultado neto con la variación total de efectivo mediante cambios de activos, pasivos y patrimonio. Las variaciones de balances no equivalen por sí mismas a entradas o salidas de caja. El flujo directo se presenta por separado, según los movimientos originales de la simulación.</p><Link href={href()}>Consultar puente conciliado</Link>
 {failed&&<p role="alert">No se pudo conciliar el resultado con los saldos y flujos proyectados.</p>}
 {result&&summary&&<><MoneyCards currency={currency} items={[{label:'Resultado neto',value:summary.effects.net_profit},{label:'Efecto capital de trabajo operativo',value:summary.effects.operating_working_capital},{label:'Variación total de efectivo',value:summary.cash_change},{label:'Efectivo final',value:summary.closing_cash}]}/>
 <NexusDataTable label="Conciliación acumulada de resultado a efectivo" columns={[{label:'Concepto'},{label:'Efecto conciliatorio',numeric:true}]} rows={[...Object.entries(cashBridgeLabels).map(([k,name])=>({id:k,search:name,cells:[name,fmt(summary.effects[k])]})),{id:'total',search:'Variación de efectivo',cells:['Variación total de efectivo',fmt(summary.cash_change)]}]}/>
 <p>Flujos originales: operación {fmt(summary.direct_cash_flow.operating)}, inversión {fmt(summary.direct_cash_flow.investing)}, financiación {fmt(summary.direct_cash_flow.financing)}. Los dos métodos concilian con el mismo cambio total. El puente no reclasifica el flujo operativo.</p>
 <NexusDataTable label="Conciliación mensual de capital de trabajo y efectivo" columns={[{label:'Mes'},{label:'Resultado',numeric:true},{label:'Capital operativo',numeric:true},{label:'Saldos tributarios',numeric:true},{label:'Activos no corrientes',numeric:true},{label:'Deuda financiera',numeric:true},{label:'Cambio de caja',numeric:true},{label:'Detalle'}]} rows={result.months.map(m=>({id:m.month_start,search:m.month_start,cells:[m.month_start.slice(0,7),fmt(m.effects.net_profit),fmt(m.effects.operating_working_capital),fmt(m.effects.tax_balances),fmt(m.effects.noncurrent_assets),fmt(m.effects.financial_debt),fmt(m.cash_change),<Link key={m.month_start} href={href(m.month_start)}>Abrir</Link>]}))}/>
 {month&&<><h3>Conciliación de {month.month_start.slice(0,7)}</h3><NexusDataTable label="Detalle del puente por cuenta" columns={[{label:'Cuenta'},{label:'Apertura',numeric:true},{label:'Cierre',numeric:true},{label:'Variación de saldo',numeric:true},{label:'Transferencia de resultado retirada',numeric:true},{label:'Efecto conciliatorio',numeric:true}]} rows={Object.entries(month.buckets).map(([k,v])=>({id:k,search:label(k),cells:[label(k),fmt(v.opening),fmt(v.closing),fmt(v.balance_change),fmt(v.profit_transfer_removed),fmt(v.bridge_effect)]}))}/>
 <p>Resultado del mes: {fmt(month.effects.net_profit)}. Efectivo inicial: {fmt(month.opening_cash)}. Efectivo final: {fmt(month.closing_cash)}. Variación total: {fmt(month.cash_change)}.</p></>}
 <Link href={'/api/financial-intelligence/cash-bridge?'+query}>Consultar conciliación exacta (JSON)</Link></>}
 </section>
}
