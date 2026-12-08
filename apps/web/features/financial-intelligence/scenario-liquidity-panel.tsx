import Link from 'next/link'
import {MoneyCards} from '../finance/nexus-finance'
import {formatFinancialAmount} from '../finance/financial-model.mjs'
import {NexusDataTable} from '../design/nexus-data-table'
import {analyzeProjectionLiquidity} from './liquidity-analysis.mjs'
import type {ProjectionResult} from './projection-ledger.mjs'

export function ScenarioLiquidityPanel({org,scenario,revision,result,reserve,cashMonth}:{org:string;scenario:string;revision:string;result:ProjectionResult;reserve?:string;cashMonth?:string}){
 const validReserve=reserve===undefined||(/^\d{1,22}(?:\.\d{1,2})?$/.test(reserve))
 if(!validReserve)return <section className="panel"><p role="alert">La reserva debe ser un importe no negativo, con hasta dos decimales.</p><Link href={'/finance/intelligence/scenarios?'+new URLSearchParams({org,scenario,revision})}>Restablecer reserva</Link></section>
 let analysis
 try{analysis=analyzeProjectionLiquidity(result,reserve??'0.00')}catch{return <section className="panel"><p role="alert">No se pudo conciliar la trayectoria diaria con los comprobantes prospectivos. No se muestran saldos estimados.</p></section>}
 const month=analysis.months.find(m=>m.month_start===cashMonth)??analysis.months[0],daily=analysis.days.filter(d=>d.month_start===month.month_start)
 const fmt=(v:unknown)=>formatFinancialAmount(v,result.currency_code)
 const s=analysis.summary
 return <section className="panel"><h2>Liquidez diaria y reserva de efectivo</h2><p>Trayectoria derivada de los movimientos prospectivos, en su secuencia diaria. No se supone financiación automática ni se asignan horarios a operaciones futuras.</p>
 <form method="get"><input type="hidden" name="org" value={org}/><input type="hidden" name="scenario" value={scenario}/><input type="hidden" name="revision" value={revision}/><div className="op-grid"><label>Reserva mínima de efectivo ({result.currency_code})<input name="reserve" inputMode="decimal" pattern="[0-9]{1,22}([.][0-9]{1,2})?" required maxLength={25} defaultValue={analysis.minimum_reserve}/></label><label>Mes del detalle<select name="cashMonth" defaultValue={month.month_start}>{analysis.months.map(m=><option key={m.month_start} value={m.month_start}>{m.month_start.slice(0,7)}</option>)}</select></label></div><button type="submit">Recalcular umbrales</button></form>
 <MoneyCards currency={result.currency_code} items={[{label:'Menor saldo observado',value:s.minimum_cash},{label:'Déficit máximo frente a cero',value:s.maximum_funding_gap,tone:'warning'},{label:'Brecha máxima frente a reserva',value:s.maximum_reserve_gap,tone:'warning'},{label:'Efectivo final',value:s.closing_cash,tone:'primary'}]}/>
 <p>Días con saldo negativo en algún momento: <strong>{s.negative_intraday.days}</strong> de {s.calendar_days}. Días que cierran negativos: <strong>{s.negative_close.days}</strong>. Días con cierre inferior a la reserva: <strong>{s.below_reserve_close.days}</strong>; mayor racha consecutiva: <strong>{s.below_reserve_close.longest_consecutive_days}</strong>.</p>
 <p>Primer día con déficit de efectivo: {s.negative_intraday.first_date??'No detectado'}. Saldo mínimo registrado el {s.minimum_date}{s.minimum_event_id?' después del movimiento '+s.minimum_event_id:''}.</p>
 <NexusDataTable label="Riesgo de liquidez por mes" columns={[{label:'Mes'},{label:'Saldo final',numeric:true},{label:'Déficit frente a cero',numeric:true},{label:'Brecha de reserva',numeric:true},{label:'Días con déficit',numeric:true},{label:'Días con cierre negativo',numeric:true},{label:'Días bajo reserva al cierre',numeric:true}]} rows={analysis.months.map(m=>({id:m.month_start,search:m.month_start,cells:[m.month_start.slice(0,7),fmt(m.closing_cash),fmt(m.funding_gap),fmt(m.reserve_gap),m.negative_intraday.days,m.negative_close.days,m.below_reserve_close.days]}))}/>
 <h3>Detalle calendario · {month.month_start.slice(0,7)}</h3>
 <NexusDataTable label="Trayectoria diaria de efectivo" scope="Los días sin movimientos mantienen el saldo precedente, no se imputan ingresos." columns={[{label:'Fecha'},{label:'Apertura',numeric:true},{label:'Entradas',numeric:true},{label:'Salidas',numeric:true},{label:'Mínimo',numeric:true},{label:'Cierre',numeric:true},{label:'Brecha de reserva',numeric:true},{label:'Control'}]} rows={daily.map(d=>({id:d.date,search:d.date,cells:[d.date,fmt(d.opening_cash),fmt(d.inflows),fmt(d.outflows),fmt(d.minimum_cash),fmt(d.closing_cash),fmt(d.reserve_gap),d.negative_close?'Cierre negativo':d.negative_intraday?'Déficit intradía':d.below_reserve_close?'Bajo reserva':d.below_reserve_intraday?'Brecha intradía':'Sin brecha']}))}/>
 </section>
}
