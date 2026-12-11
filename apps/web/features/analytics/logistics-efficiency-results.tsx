'use client'
import {CommercialStressWorkspace} from './commercial-stress-workspace'
import {LogisticsTariffWorkspace} from './logistics-tariff-workspace'
import {LogisticsGroupMovementPanel} from './logistics-group-movement-panel'
import {LogisticsMonthlyPanel} from './logistics-monthly-panel'
import {LogisticsPagedTable} from './logistics-paged-table'
import {LogisticsTargetPanel} from './logistics-target-panel'
import {NexusDataTable} from '../design/nexus-data-table'
import type {LogisticsEfficiency} from './logistics-efficiency.mjs'
import type {LogisticsEfficiencyComparison,LogisticsBridge} from './logistics-efficiency-comparison.mjs'
const units:Record<string,string>={bag:'Bulto',kg:'Kilogramo',tonne:'Tonelada',crate:'Canastilla',unit:'Unidad'}
export function LogisticsEfficiencyResults({r,comparison,names,presentationNames}:{r:LogisticsEfficiency;comparison:LogisticsEfficiencyComparison|null;names:Record<string,string>;presentationNames:Record<string,string>}){
 const fmt=(v:string|null|undefined,suffix='')=>v==null?'—':v+suffix
 const money=(v:string|null|undefined)=>fmt(v,' '+r.currency_code)
 const rate=(v:string|null|undefined)=>fmt(v,' '+r.currency_code+'/kg')
 const name=(key:string)=>key==='unassigned'?'Sin asignar':names[key]??key
 const save=()=>{
  const url=URL.createObjectURL(new Blob([JSON.stringify({result:r,comparison,names,presentationNames},null,2)],{type:'application/json'})),a=document.createElement('a')
  a.href=url;a.download='agrodespacho-eficiencia-'+r.scope.to+'.json';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000)
 }
 const s=r.summary,b=comparison?.summary
 return <>
 <section className="panel"><h2>Cobertura del período</h2><p>Lectura de datos operativos revisables, no una instantánea transaccional congelada. Partidas consultadas: {r.coverage.loaded_rows} / {r.coverage.total_rows}. {r.coverage.other_currency_rows!==null?'Otras monedas excluidas: '+r.coverage.other_currency_rows+'.':''}</p>
 {r.status==='window_too_large'&&<p role="alert">La consulta supera el máximo de 12.000 partidas por intervalo. Reduce el intervalo. No se publican agregados del período a partir de un subconjunto.</p>}
 {s&&<><div className="bi-kpis">{[['Peso conocido',fmt(s.known_weight_kg,' kg')],['Costo logístico conocido',money(s.known_cost)],['Costo/kg con datos coincidentes',rate(s.cost_per_kg)],['Costo/kg con insumos revisados',rate(s.reviewed_cost_per_kg)],['Contribución conocida/kg',rate(s.contribution_per_kg)]].map(([label,value])=><div className="bi-kpi" key={label}><small>{label}</small><strong>{value}</strong></div>)}</div>
 <dl className="nx-eco-facts"><div><dt>Partidas con peso positivo</dt><dd>{s.weight_items} / {s.items}</dd></div><div><dt>Partidas con costo registrado</dt><dd>{s.cost_items} / {s.items}</dd></div><div><dt>Partidas con peso y costo coincidentes</dt><dd>{s.paired_items} / {s.items}</dd></div><div><dt>Coincidentes con insumos revisados</dt><dd>{s.reviewed_paired_items} / {s.items}</dd></div><div><dt>Base de peso del costo unitario</dt><dd>{fmt(s.paired_weight_kg,' kg')}</dd></div><div><dt>Base de peso de contribución</dt><dd>{fmt(s.contribution_weight_kg,' kg')}</dd></div></dl>
 <p>Los costos unitarios usan sumas de costos y pesos de las mismas partidas, no promedios simples de ratios. La contribución se calcula sobre su propia cobertura. El peso es despachado, no necesariamente entregado; los insumos revisados no constituyen una certificación contable.</p></>}
 </section>
 {s&&<><section className="panel"><h2>Eficiencia por agrupación</h2><LogisticsPagedTable label="Costo unitario y contribución por grupo" columns={[{label:'Grupo'},{label:'Partidas'},{label:'Peso conocido',numeric:true},{label:'Costo conocido',numeric:true},{label:'Peso y costo coincidentes'},{label:'Costo/kg',numeric:true},{label:'Costo/kg revisado',numeric:true},{label:'Contribución/kg',numeric:true}]} rows={r.groups.map(g=>({id:g.key,search:name(g.key)+' '+g.key,cells:[name(g.key),g.items,fmt(g.known_weight_kg,' kg'),money(g.known_cost),g.paired_items+' / '+g.items,rate(g.cost_per_kg),rate(g.reviewed_cost_per_kg),rate(g.contribution_per_kg)]}))}/><p>Los grupos con cobertura distinta no se clasifican como más eficientes automáticamente.</p></section>
 <section className="panel"><h2>Entrega y costo por presentación</h2><LogisticsPagedTable label="Unidades comerciales homogéneas" columns={[{label:'Presentación'},{label:'Unidad'},{label:'Cantidad despachada conocida',numeric:true},{label:'Cantidad aceptada conocida',numeric:true},{label:'Base de aceptación',numeric:true},{label:'Aceptación',numeric:true},{label:'Cobertura aceptación'},{label:'Costo/unidad',numeric:true},{label:'Cobertura costo'}]} rows={r.units.map(u=>({id:u.key,search:(presentationNames[u.presentation_id]??u.presentation_id)+' '+u.unit,cells:[presentationNames[u.presentation_id]??u.presentation_id,units[u.unit]??u.unit,fmt(u.shipped_quantity),fmt(u.accepted_quantity),fmt(u.accepted_basis_quantity),fmt(u.acceptance_percent,' %'),u.accepted_items+' / '+u.items,money(u.cost_per_unit),u.quantity_cost_items+' / '+u.items]}))}/><p>Se conserva cada presentación por separado: dos tipos de bulto pueden tener diferentes pesos y no se agregan como unidades equivalentes.</p></section></>}
 {comparison&&<section className="panel"><h2>Variación del costo logístico</h2><p>Referencia {comparison.reference_scope.from} a {comparison.reference_scope.to} · alternativa {comparison.alternative_scope.from} a {comparison.alternative_scope.to}. La comparación exige igual duración, ausencia de superposición y revisión completa del peso y costo en ambos períodos.</p>
 {b?<NexusDataTable label="Puente del costo logístico total" columns={[{label:'Componente'},{label:'Importe',numeric:true}]} rows={[['reference_cost','Costo de referencia'],['alternative_cost','Costo de alternativa'],['total_change','Variación total'],['weight_effect','Efecto de peso al costo unitario base'],['unit_cost_residual','Residual por costo unitario y composición']].map(([key,label])=>({id:key,search:label,cells:[label,money(b[key as keyof LogisticsBridge])]}))}/>:<p role="status">No hay un puente total comparable. Se requieren todas las partidas de ambos períodos con peso positivo, costo conocido, insumos revisados y sin exclusión de moneda.</p>}
 <LogisticsPagedTable label="Variaciones de costo por grupo" columns={[{label:'Grupo'},{label:'Costo/kg ref.',numeric:true},{label:'Costo/kg alt.',numeric:true},{label:'Variación costo',numeric:true},{label:'Efecto peso',numeric:true},{label:'Residual',numeric:true},{label:'Estado'}]} rows={comparison.groups.map(g=>({id:g.key,search:name(g.key),cells:[name(g.key),rate(g.reference?.reviewed_cost_per_kg),rate(g.alternative?.reviewed_cost_per_kg),money(g.bridge?.total_change),money(g.bridge?.weight_effect),money(g.bridge?.unit_cost_residual),g.bridge?'Comparable':'No comparable']}))}/><p>El efecto del peso más el residual coincide con la variación total. El residual puede incorporar distancia, rutas, composición de productos, tarifas y otros factores; no identifica causalidad.</p></section>}
 {comparison&&<LogisticsGroupMovementPanel r={comparison} names={names}/>}
 {s&&<LogisticsMonthlyPanel r={r} names={names}/>}
 {s&&<LogisticsTargetPanel key={r.scope.from+':'+r.scope.to+':'+r.scope.dimension} r={r} names={names}/>}
 {s&&<LogisticsTariffWorkspace key={JSON.stringify([r.organization_id,r.scope,r.as_of,s])} r={r} names={names}/>}
 {s&&<CommercialStressWorkspace key={JSON.stringify([r.organization_id,r.scope,r.as_of,s.commercial])} r={r} names={names}/>}
 <section className="panel"><button type="button" onClick={save}>Exportar datos y cálculos visibles JSON</button><p>La exportación no modifica despachos, liquidaciones ni asientos contables.</p></section>
 </>
}
