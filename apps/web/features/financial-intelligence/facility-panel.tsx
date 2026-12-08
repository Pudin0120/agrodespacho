import Link from 'next/link'
import {MoneyCards} from '../finance/nexus-finance'
import {NexusDataTable} from '../design/nexus-data-table'
import {formatFinancialAmount} from '../finance/financial-model.mjs'
import {simulateLiquidityFacility,parseFacilityParams,type FacilityPolicy,type FacilityResult} from './liquidity-facility.mjs'
import type {ProjectionResult} from './projection-ledger.mjs'
const defaults:FacilityPolicy={reserve:'0.00',credit_limit:'0.00',annual_rate_bps:0,repay_surplus:true}
export function FacilityPanel({org,scenario,revision,projection,params}:{org:string;scenario:string;revision:string;projection:ProjectionResult;params:URLSearchParams}){
 let policy=defaults,result:FacilityResult|null=null,failed=false
 if(params.get('mode')==='facility')try{policy=parseFacilityParams(params);result=simulateLiquidityFacility(projection,policy)}catch{failed=true}
 const p=new URLSearchParams({org,scenario,revision,...Object.fromEntries(Object.entries(policy).map(([k,v])=>[k,String(v)]))})
 const fmt=(v:string)=>formatFinancialAmount(v,projection.currency_code),s=result?.summary
 const selected=result?.months.find(m=>m.month_start===params.get('facilityMonth'))??result?.months[0]
 const detail=(month:string)=>{const q=new URLSearchParams(p);q.set('mode','facility');q.set('facilityMonth',month);return '/finance/intelligence/analysis?'+q}
 return <section className="panel"><h2>Simulación de financiación de liquidez</h2><p>Evalúa una línea de crédito incremental con límite explícito, reserva mínima y tasa nominal anual. No solicita crédito ni modifica el escenario, el resultado contable o los saldos oficiales. Los préstamos originales permanecen en la base.</p>
 <form method="get"><input type="hidden" name="org" value={org}/><input type="hidden" name="scenario" value={scenario}/><input type="hidden" name="revision" value={revision}/><input type="hidden" name="mode" value="facility"/>
 <div className="op-grid"><label>Reserva mínima ({projection.currency_code})<input name="reserve" inputMode="decimal" pattern="[0-9]{1,22}([.][0-9]{1,2})?" maxLength={25} defaultValue={policy.reserve} required/></label><label>Límite adicional de crédito<input name="credit_limit" inputMode="decimal" pattern="[0-9]{1,22}([.][0-9]{1,2})?" maxLength={25} defaultValue={policy.credit_limit} required/></label><label>Tasa nominal anual en puntos básicos (100 = 1%)<input type="number" name="annual_rate_bps" min={0} max={20000} step={1} defaultValue={policy.annual_rate_bps} required/></label><label>Amortización de excedentes<select name="repay_surplus" defaultValue={String(policy.repay_surplus)}><option value="true">Pagar principal con excedentes diarios</option><option value="false">Mantener principal hasta el horizonte</option></select></label></div><button type="submit">Simular cobertura de liquidez</button></form>
 <p>Interés nominal ACT/365 sobre el principal máximo diario, liquidado al cierre mensual. No incluye comisiones, garantías, impuestos ni condiciones bancarias reales.</p>
 {failed&&<p role="alert">No se pudo verificar la política o conciliar la simulación. Revisa los importes y la tasa.</p>}
 {result&&s&&<><p role="status">{s.status==='reserve_maintained'?'Reserva mantenida dentro del límite simulado.':s.status==='uncovered_reserve_gap'?'El límite no cubre toda la reserva.':'Persisten déficits de efectivo aun con la línea simulada.'}</p>
 <MoneyCards currency={projection.currency_code} items={[{label:'Principal máximo utilizado',value:s.peak_principal},{label:'Intereses simulados',value:s.total_interest},{label:'Brecha residual máxima',value:s.maximum_reserve_gap,tone:'warning'},{label:'Principal pendiente al horizonte',value:s.closing_principal}]}/>
 <NexusDataTable label="Trayectoria mensual de financiación" columns={[{label:'Mes'},{label:'Desembolsos',numeric:true},{label:'Amortizaciones',numeric:true},{label:'Intereses',numeric:true},{label:'Efectivo final',numeric:true},{label:'Deuda incremental final',numeric:true},{label:'Brecha residual',numeric:true},{label:'Detalle'}]} rows={result.months.map(m=>({id:m.month_start,search:m.month_start,cells:[m.month_start,fmt(m.draws),fmt(m.repayments),fmt(m.interest_paid),fmt(m.closing_cash),fmt(m.closing_principal),fmt(m.reserve_gap),<Link key={m.month_start} href={detail(m.month_start)}>Consultar</Link>]}))}/>
 <p>Brecha original: {fmt(result.baseline.maximum_reserve_gap)}. Brecha residual: {fmt(s.maximum_reserve_gap)}. Días con brecha residual: {s.breach_days}; días con efectivo negativo: {s.negative_days}. Primer día no cubierto: {s.first_breach_date??'No detectado'}.</p>
 {selected&&<NexusDataTable label={'Detalle de financiación '+selected.month_start.slice(0,7)} columns={[{label:'Fecha'},{label:'Cierre original',numeric:true},{label:'Desembolso',numeric:true},{label:'Amortización',numeric:true},{label:'Interés',numeric:true},{label:'Cierre simulado',numeric:true},{label:'Principal',numeric:true},{label:'Brecha residual',numeric:true}]} rows={result.days.filter(d=>d.month_start===selected.month_start).map(d=>({id:d.date,search:d.date,cells:[d.date,fmt(d.baseline_closing_cash),fmt(d.draws),fmt(d.repayments),fmt(d.interest_paid),fmt(d.closing_cash),fmt(d.closing_principal),fmt(d.reserve_gap)]}))}/>}
 <Link href={'/api/financial-intelligence/facility?'+p}>Consultar simulación exacta (JSON)</Link></>}
 </section>
}
