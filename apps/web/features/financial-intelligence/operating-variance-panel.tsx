import Link from 'next/link'
import {NexusDataTable} from '../design/nexus-data-table'
import {MoneyCards} from '../finance/nexus-finance'
import {formatFinancialAmount} from '../finance/financial-model.mjs'
import {varianceLabels,type OperatingVariance,type VarianceStatus} from './operating-variance.mjs'
import type {ScenarioComparison} from './scenario-comparison.mjs'
const statusLabels:Record<VarianceStatus,string>={matched:'Misma hipótesis',added:'Nueva',removed:'Retirada',structural:'Cambio estructural',unattributed:'Sin atribución individual'}
export function OperatingVariancePanel({comparison,result,error,params}:{comparison:ScenarioComparison|null;result:OperatingVariance|null;error:string|null;params:URLSearchParams}){
 if(!result&&!error&&(!comparison||comparison.variants.length!==2))return null
 const org=result?.organization_id??comparison?.organization_id
 if(!org)return error?<section className="panel"><p role="alert">{error}</p></section>:null
 const pins=result?[result.reference,result.alternative]:comparison?.variants??[]
 const q=new URLSearchParams({org})
 for(const p of pins)q.append('ref',p.scenario_id+':'+p.revision_id)
 const href=(month?:string)=>{const v=new URLSearchParams(q);v.set('mode','variance');if(month)v.set('varianceMonth',month);return '/finance/intelligence/analysis?'+v}
 const currency=result?.currency_code??comparison?.currency_code??'COP',fmt=(v:string|null)=>v===null?'—':formatFinancialAmount(v,currency)
 const month=result?.months.find(m=>m.month_start===params.get('varianceMonth'))?.month_start??result?.months[0]?.month_start
 const detail=result?.rows.filter(r=>r.reference?.date.slice(0,7)===month?.slice(0,7)||r.alternative?.date.slice(0,7)===month?.slice(0,7))??[]
 const s=result?.summary
 return <section className="panel"><h2>Descomposición de desviaciones operativas</h2><p>Explica las diferencias de utilidad entre dos revisiones con fuentes operativas verificadas. Solo se asocian filas por identificador exacto, misma fecha y categoría. Los efectos se calculan en orden cantidad → precio → costo unitario; las interacciones se asignan según ese orden, no constituyen una estimación causal.</p>
 {!result&&pins.length===2&&<Link href={href()}>Descomponer la variación de resultados</Link>}
 {error&&<p role="alert">{error}</p>}
 {result&&s&&<><p>Referencia: <Link href={'/finance/intelligence/scenarios?'+new URLSearchParams({org,scenario:result.reference.scenario_id,revision:result.reference.revision_id})}>{result.reference.title} · v{result.reference.revision}</Link>. Alternativa: <Link href={'/finance/intelligence/scenarios?'+new URLSearchParams({org,scenario:result.alternative.scenario_id,revision:result.alternative.revision_id})}>{result.alternative.title} · v{result.alternative.revision}</Link>.</p>
 <MoneyCards currency={currency} items={[{label:'Resultado operativo de referencia',value:s.reference_operating_profit},{label:'Resultado operativo alternativo',value:s.alternative_operating_profit},{label:'Variación de resultado operativo',value:s.operating_profit_delta},{label:'Variación de resultado neto',value:s.net_profit_delta}]}/>
 <p>{Object.entries(result.coverage).map(([k,v])=>statusLabels[k as VarianceStatus]+': '+v).join(' · ')}. Las hipótesis nuevas, retiradas, reclasificadas o reprogramadas se muestran aparte; no se comparan cantidades entre unidades distintas.</p>
 <NexusDataTable label="Puente de desviaciones de resultado" columns={[{label:'Efecto'},{label:'Variación monetaria',numeric:true}]} rows={Object.entries(varianceLabels).map(([k,label])=>({id:k,search:label,cells:[label,fmt(s.effects[k])]}))}/>
 <NexusDataTable label="Desviaciones mensuales" columns={[{label:'Mes'},{label:'Cantidad',numeric:true},{label:'Precio',numeric:true},{label:'Costo unitario',numeric:true},{label:'Resultado operativo',numeric:true},{label:'Resultado neto',numeric:true},{label:'Detalle'}]} rows={result.months.map(m=>({id:m.month_start,search:m.month_start,cells:[m.month_start.slice(0,7),fmt(m.effects.quantity),fmt(m.effects.price),fmt(m.effects.unit_cost),fmt(m.operating_profit_delta),fmt(m.net_profit_delta),<Link key={m.month_start} href={href(m.month_start)}>Consultar</Link>]}))}/>
 {month&&<><h3>Hipótesis asociadas a {month.slice(0,7)}</h3><p>Las filas reprogramadas pueden aparecer en dos meses; la tabla muestra su diferencia total, mientras que el puente mensual retira el importe original y añade el nuevo en sus fechas respectivas.</p><NexusDataTable label="Desviación por hipótesis de venta" columns={[{label:'Hipótesis'},{label:'Control'},{label:'Fecha base'},{label:'Fecha alternativa'},{label:'Contribución base',numeric:true},{label:'Contribución alternativa',numeric:true},{label:'Cantidad',numeric:true},{label:'Precio',numeric:true},{label:'Costo',numeric:true},{label:'Variación total',numeric:true}]} rows={detail.map(r=>({id:r.source_id,search:(r.reference?.label??'')+' '+(r.alternative?.label??''),cells:[r.alternative?.label??r.reference?.label??r.source_id,statusLabels[r.status],r.reference?.date??'—',r.alternative?.date??'—',fmt(r.reference?.direct_contribution??null),fmt(r.alternative?.direct_contribution??null),fmt(r.effects.quantity),fmt(r.effects.price),fmt(r.effects.unit_cost),fmt(r.direct_contribution_delta)]}))}/></>}
 <p>Variación de ventas netas: {fmt(result.collection_delta.net_sales)}; impuesto de salida: {fmt(result.collection_delta.output_tax)}; cobros brutos dentro del horizonte: {fmt(result.collection_delta.collections_in_horizon)}; cobros posteriores: {fmt(result.collection_delta.collections_after_horizon)}. Las variaciones de cobro se concilian separadamente de la utilidad.</p>
 <Link href={'/api/financial-intelligence/operating-variance?'+q}>Consultar descomposición exacta (JSON)</Link></>}
 </section>
}
