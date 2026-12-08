import {moneyToMinor} from './foundation.mjs'
import {discreteMoneyDistribution,probabilityBounds} from './discrete-distribution.mjs'
import {ProjectionError} from './projection-ledger.mjs'
import {loadStressGrid,evaluateStressGrid,validateStressGrid,parseStressGridParams} from './stress-grid.mjs'
const check=(ok,code,detail=null)=>{if(!ok)throw new ProjectionError(code,detail)}
const money=moneyToMinor
const metrics=['operating_profit','net_profit','closing_cash','minimum_cash','funding_gap']
export function validateJointWeights(input){
 check(Array.isArray(input)&&input.length===9&&input.every(v=>Number.isSafeInteger(v)&&v>=0&&v<=10000)&&input.reduce((a,b)=>a+b,0)===10000,'INVALID_JOINT_WEIGHTS')
 return [...input]
}
export function parseWeightedGridParams(q){
 const grid=parseStressGridParams(q),raw=q.getAll('weight')
 check(raw.length===9&&raw.every(v=>/^\d{1,5}$/.test(v)),'INVALID_JOINT_WEIGHTS')
 return {grid,weights:validateJointWeights(raw.map(Number))}
}
export function summarizeWeightedGrid(grid,input){
 const weights=validateJointWeights(input)
 check(grid?.source==='deterministic_price_quantity_stress_grid'&&grid.policies?.official_ledger_writes===0&&Array.isArray(grid.cells)&&grid.cells.length===9&&grid.prices_bps?.length===3&&grid.quantities_bps?.length===3,'INVALID_WEIGHTED_GRID')
 const policy=validateStressGrid(grid.policy)
 check(grid.prices_bps.join(',')===[policy.price_down_bps,0,policy.price_up_bps].join(',')&&grid.quantities_bps.join(',')===[policy.quantity_down_bps,0,policy.quantity_up_bps].join(','),'WEIGHTED_GRID_SCOPE_FAILED')
 const cells=grid.cells.map((c,i)=>{
  check(c.price_bps===grid.prices_bps[Math.floor(i/3)]&&c.quantity_bps===grid.quantities_bps[i%3]&&((c.status==='calculated'&&c.result!==null)||(c.status==='invalid_assumption'&&c.result===null)),'WEIGHTED_GRID_CELL_FAILED')
  if(c.result){for(const k of metrics)money(c.result[k]);check(money(c.result.funding_gap)>=0n&&Number.isSafeInteger(c.result.operational_issues)&&c.result.operational_issues>=0,'WEIGHTED_GRID_CELL_FAILED')}
  return {...c,weight_bps:weights[i]}
 })
 const invalidMass=cells.filter(c=>!c.result).reduce((n,c)=>n+c.weight_bps,0)
 const supported=cells.filter(c=>c.result&&c.weight_bps>0)
 const mass=supported.reduce((n,c)=>n+c.weight_bps,0)
 check(mass+invalidMass===10000,'WEIGHTED_GRID_MASS_FAILED')
 const event=(predicate)=>{
  const known=supported.filter(predicate).reduce((n,c)=>n+c.weight_bps,0)
  return probabilityBounds(known,invalidMass)
 }
 const events={operating_loss:event(c=>money(c.result.operating_profit)<0n),net_loss:event(c=>money(c.result.net_profit)<0n),cash_shortfall:event(c=>money(c.result.funding_gap)>0n),operational_review:event(c=>c.result.operational_issues>0)}
 return {schema_version:1,source:'explicit_joint_weighted_operating_grid',organization_id:grid.organization_id,scenario_id:grid.scenario_id,revision_id:grid.revision_id,input_sha256:grid.input_sha256,classification_version_id:grid.classification_version_id,currency_code:grid.currency_code,start_month:grid.start_month,end_month_exclusive:grid.end_month_exclusive,policy:{grid:policy,weights},status:invalidMass===0?'complete':'incomplete_probability_mass',coverage:{calculated_bps:mass,invalid_bps:invalidMass,positive_weight_calculated_cells:supported.length},cells,events,distributions:invalidMass===0?Object.fromEntries(metrics.map(k=>[k,discreteMoneyDistribution(supported.map(c=>({amount:c.result[k],weight_bps:c.weight_bps})))])):null,policies:{weights:'explicit_joint_probabilities_in_basis_points_sum_10000; no_independence_assumption',scope:'nine_discrete_hypotheses_only_not_calibrated_forecast',invalid:'retain_unknown_probability_mass; no_renormalization_or_imputed_outcome',events:'bounds_include_all_unknown_mass_as_possible_event',quantiles:'inverse_discrete_cdf',tails:'exact_5_percent_mass_fractional_boundary_atom',rounding:'exact_integer_weighted_amounts_half_away_from_zero_at_display',official_ledger_writes:0}}
}
export function evaluateWeightedGrid(statement,replay,input){
 const weights=validateJointWeights(input?.weights)
 return summarizeWeightedGrid(evaluateStressGrid(statement,replay,input.grid),weights)
}
export async function loadWeightedGrid(client,org,scenario,revision,input){
 const weights=validateJointWeights(input?.weights),grid=await loadStressGrid(client,org,scenario,revision,input.grid)
 return grid?summarizeWeightedGrid(grid,weights):null
}
