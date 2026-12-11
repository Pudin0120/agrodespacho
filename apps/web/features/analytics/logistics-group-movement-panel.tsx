import type {LogisticsEfficiencyComparison,LogisticsGroupMovement} from './logistics-efficiency-comparison.mjs'
import {LogisticsPagedTable} from './logistics-paged-table'
import {NexusDataTable} from '../design/nexus-data-table'
const kinds={continuing:'Presente en ambos',entered:'Solo en alternativa',exited:'Solo en referencia'}
export function LogisticsGroupMovementPanel({r,names}:{r:LogisticsEfficiencyComparison;names:Record<string,string>}){
 const movement=r.group_movement
 if(!movement)return null
 const money=(v:string)=>v+' '+r.currency_code,name=(k:string)=>k==='unassigned'?'Sin asignar':names[k]??k
 const components:[keyof Pick<LogisticsGroupMovement,'continuing_weight_effect'|'continuing_unit_cost_residual'|'entered_cost'|'exited_cost_effect'|'total_change'>,string][]=[['continuing_weight_effect','Efecto de peso de grupos presentes en ambos períodos'],['continuing_unit_cost_residual','Residual unitario de grupos presentes en ambos'],['entered_cost','Costo de grupos presentes solo en alternativa'],['exited_cost_effect','Efecto de grupos presentes solo en referencia'],['total_change','Variación total conciliada']]
 return <section className="panel"><h2>Puente de costos por permanencia de grupos</h2><p>Grupos presentes en ambos períodos: {movement.continuing_groups} · Solo en alternativa: {movement.entered_groups} · Solo en referencia: {movement.exited_groups}. La variación se descompone conservando la identidad de los grupos y sus costos revisados. La ausencia de actividad en el intervalo no significa alta o baja definitiva de una contraparte.</p>
 <NexusDataTable label="Composición del cambio total" columns={[{label:'Componente'},{label:'Efecto',numeric:true}]} rows={components.map(([k,label])=>({id:k,search:label,cells:[label,money(movement[k])]}))}/>
 <LogisticsPagedTable label="Variación conciliada por grupo" columns={[{label:'Grupo'},{label:'Presencia'},{label:'Efecto peso',numeric:true},{label:'Residual unitario',numeric:true},{label:'Solo alternativa',numeric:true},{label:'Solo referencia',numeric:true},{label:'Variación total',numeric:true}]} rows={movement.rows.map(g=>({id:g.key,search:name(g.key)+' '+kinds[g.kind],cells:[name(g.key),kinds[g.kind],money(g.weight_effect),money(g.unit_cost_residual),money(g.entered_cost),money(g.exited_cost_effect),money(g.total_change)]}))}/>
 <p>Esta descomposición alternativa solo se publica si el total de los grupos coincide con el total revisado de ambos períodos. No es una descomposición causal ni debe sumarse nuevamente al puente agregado anterior.</p></section>
}
