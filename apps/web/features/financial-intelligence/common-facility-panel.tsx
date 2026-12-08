import Link from 'next/link'
import {MoneyCards} from '../finance/nexus-finance'
import {NexusDataTable} from '../design/nexus-data-table'
import {formatFinancialAmount} from '../finance/financial-model.mjs'
import type {FacilityPolicy} from './liquidity-facility.mjs'
import type {CommonFacility} from './common-facility.mjs'
import type {ScenarioComparison} from './scenario-comparison.mjs'
const defaults:FacilityPolicy={reserve:'0.00',credit_limit:'0.00',annual_rate_bps:0,repay_surplus:true}
export function CommonFacilityPanel({comparison,result,error}:{comparison:ScenarioComparison|null;result:CommonFacility|null;error:string|null}){
 if(!comparison&&!result&&!error)return null
 const org=result?.organization_id??comparison?.organization_id
 if(!org)return <section className="panel"><h2>Límite común de financiación</h2><p role="alert">{error}</p></section>
 const pins=result?.variants??comparison?.variants??[],policy=result?.policy??defaults,currency=result?.currency_code??comparison?.currency_code??'COP'
 const refs=pins.map(p=>p.scenario_id+':'+p.revision_id)
 const q=new URLSearchParams({org,...Object.fromEntries(Object.entries(policy).map(([k,v])=>[k,String(v)]))})
 for(const ref of refs)q.append('ref',ref)
 const fmt=(v:string|null)=>v===null?'—':formatFinancialAmount(v,currency)
 const name=(id:string)=>{const v=pins.find(p=>p.revision_id===id);return v?v.title+' · v'+v.revision:id}
 return <section className="panel"><h2>Límite común de financiación</h2><p>Dimensiona una línea revolvente que mantenga la misma reserva en cualquiera de las alternativas seleccionadas. Son escenarios mutuamente excluyentes de la misma empresa, no obligaciones simultáneas; no se suman sus deudas. Conserva financiación original, calcula interés nominal ACT/365 sobre el principal máximo diario y no incluye comisiones.</p>
 {refs.length>=2&&<form method="get"><input type="hidden" name="org" value={org}/><input type="hidden" name="mode" value="common-facility"/>{refs.map(ref=><input key={ref} type="hidden" name="ref" value={ref}/>)}<div className="op-grid"><label>Reserva común ({currency})<input name="reserve" inputMode="decimal" pattern="[0-9]{1,22}([.][0-9]{1,2})?" maxLength={25} required defaultValue={policy.reserve}/></label><label>Techo de crédito a evaluar<input name="credit_limit" inputMode="decimal" pattern="[0-9]{1,22}([.][0-9]{1,2})?" maxLength={25} required defaultValue={policy.credit_limit}/></label><label>Tasa nominal anual en puntos básicos<input name="annual_rate_bps" type="number" min={0} max={20000} step={1} required defaultValue={policy.annual_rate_bps}/></label><label>Amortización<select name="repay_surplus" defaultValue={String(policy.repay_surplus)}><option value="true">Amortizar excedentes diarios</option><option value="false">Mantener principal hasta horizonte</option></select></label></div><button type="submit">Dimensionar línea común</button></form>}
 {error&&<p role="alert">{error}</p>}
 {result&&<><MoneyCards currency={currency} items={[{label:'Límite común mínimo verificado',value:result.common_minimum_limit??'—'},{label:'Techo evaluado',value:policy.credit_limit},{label:'Mayor brecha residual con el techo',value:result.coverage.worst_ceiling_gap.amount}]}/>
 <p role="status">{result.status==='minimum_verified'?'Todos los escenarios mantienen la reserva con el límite común reproducido.':'El techo resulta insuficiente para al menos un escenario. No se declara un límite común mínimo.'} {result.coverage.feasible_scenarios} de {result.coverage.scenarios} escenarios cubiertos por el techo. {result.binding_revision_ids.length>0?'Revisiones que determinan el límite: '+result.binding_revision_ids.map(name).join(', ')+'.':''}</p>
 <NexusDataTable label="Cobertura crediticia por escenario" columns={[{label:'Revisión'},{label:'Límite individual',numeric:true},{label:'Brecha con techo',numeric:true},{label:'Intereses con límite común',numeric:true},{label:'Principal final con límite común',numeric:true},{label:'Efectivo final con límite común',numeric:true},{label:'Días con brecha',numeric:true},{label:'Estado'}]} rows={result.variants.map(v=>({id:v.revision_id,search:v.title,cells:[name(v.revision_id),fmt(v.minimum_limit),fmt(v.ceiling_summary.maximum_reserve_gap),fmt(v.common_limit_summary?.total_interest??null),fmt(v.common_limit_summary?.closing_principal??null),fmt(v.common_limit_summary?.closing_cash??null),v.ceiling_summary.breach_days,v.status==='minimum_verified'?'Cubierto':'Insuficiente']}))}/>
 {result.predecessor_witnesses.length>0&&<NexusDataTable label="Verificación del límite inferior por un centavo" columns={[{label:'Revisión determinante'},{label:'Límite reducido',numeric:true},{label:'Brecha residual',numeric:true},{label:'Primera fecha de incumplimiento'}]} rows={result.predecessor_witnesses.map(v=>({id:v.revision_id,search:name(v.revision_id),cells:[name(v.revision_id),fmt(v.credit_limit),fmt(v.maximum_reserve_gap),v.first_breach_date??'—']}))}/>}
 <p>El resultado solo aplica a las revisiones y condiciones elegidas; no constituye una aprobación bancaria, una previsión de probabilidad ni una cobertura de escenarios no evaluados.</p><Link href={'/api/financial-intelligence/common-facility?'+q}>Consultar dimensionamiento exacto (JSON)</Link></>}
 </section>
}
