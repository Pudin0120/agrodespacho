import type {ConcentrationComparison} from './concentration-comparison.mjs'
import {NexusDataTable} from '../design/nexus-data-table'
const labels:Record<string,string>={top_1_percent:'Grupo principal',top_3_percent:'Tres primeros grupos',top_5_percent:'Cinco primeros grupos',hhi:'Índice de concentración'}
const states:Record<string,string>={both:'Presente en ambos',not_present_reference:'Sin partidas en referencia',not_present_alternative:'Sin partidas en alternativa',reference_not_loaded:'Referencia no cargada',alternative_not_loaded:'Alternativa no cargada'}
export function ConcentrationComparisonPanel({r}:{r:ConcentrationComparison}){
 const fmt=(v:string|null,suffix='')=>v===null?'—':v+suffix
 const unit=r.metric==='items'?' partidas':r.metric==='shipped_kg'?' kg':' '+r.currency_code
 return <section className="panel"><h2>Variación de concentración</h2><p>Referencia: {r.reference_scope.from} a {r.reference_scope.to}. Alternativa: {r.alternative_scope.from} a {r.alternative_scope.to}. Los intervalos son disjuntos y de igual duración.</p>
 {!r.comparable&&<p role="status">Al menos un período tiene cobertura insuficiente. No se publican cambios de índices o participaciones globales.</p>}
 <NexusDataTable label="Índices comparados" columns={[{label:'Indicador'},{label:'Referencia',numeric:true},{label:'Alternativa',numeric:true},{label:'Cambio',numeric:true}]} rows={Object.entries(r.summary).map(([k,v])=>({id:k,search:labels[k],cells:[labels[k],fmt(v.reference,k==='hhi'?'':' %'),fmt(v.alternative,k==='hhi'?'':' %'),fmt(v.delta,k==='hhi'?' puntos':' pp')]}))}/>
 <NexusDataTable label="Movimientos por grupo" columns={[{label:'Grupo'},{label:'Estado'},{label:'Importe referencia',numeric:true},{label:'Importe alternativa',numeric:true},{label:'Cambio importe',numeric:true},{label:'Participación referencia',numeric:true},{label:'Participación alternativa',numeric:true},{label:'Cambio (pp)',numeric:true},{label:'Posición ref. / alt.'}]} rows={r.groups.map(g=>({id:g.key,search:(g.label??'')+' '+g.key,cells:[g.label??'Grupo sin etiqueta',states[g.status]??g.status,fmt(g.reference_amount,unit),fmt(g.alternative_amount,unit),fmt(g.amount_delta,unit),fmt(g.reference_share,' %'),fmt(g.alternative_share,' %'),fmt(g.share_delta_pp,' pp'),(g.reference_rank??'—')+' / '+(g.alternative_rank??'—')]}))}/>
 <p>Los cambios se calculan sobre índices y participaciones publicados. La ausencia de un grupo no se convierte en cero. No se infiere una causa contractual ni una evaluación crediticia.</p></section>
}
