import type {ApprovedStatements} from './historical-statements.mjs'
import type {ScenarioReplay} from './scenario-replay.mjs'
import type {StressGrid,StressGridCell,StressGridInput} from './stress-grid.mjs'
export type WeightedGridInput={grid:StressGridInput;weights:number[]}
export type WeightedDistribution={expected:string;minimum:string;maximum:string;p05:string;p50:string;p95:string;lower_tail_mean_5_percent:string;upper_tail_mean_5_percent:string}
export type ProbabilityBounds={known_event_bps:number;unknown_bps:number;lower_bps:number;upper_bps:number;exact_bps:number|null}
export type WeightedGrid={schema_version:1;source:'explicit_joint_weighted_operating_grid';organization_id:string;scenario_id:string;revision_id:string;input_sha256:string;classification_version_id:string;currency_code:string;start_month:string;end_month_exclusive:string;policy:WeightedGridInput;status:'complete'|'incomplete_probability_mass';coverage:{calculated_bps:number;invalid_bps:number;positive_weight_calculated_cells:number};cells:(StressGridCell&{weight_bps:number})[];events:Record<string,ProbabilityBounds>;distributions:Record<string,WeightedDistribution>|null;policies:Record<string,string|number>}
export function validateJointWeights(input:unknown):number[]
export function parseWeightedGridParams(q:URLSearchParams):WeightedGridInput
export function summarizeWeightedGrid(grid:StressGrid,weights:number[]):WeightedGrid
export function evaluateWeightedGrid(statement:ApprovedStatements,replay:ScenarioReplay,input:WeightedGridInput):WeightedGrid
export function loadWeightedGrid(client:unknown,org:string,scenario:string,revision:string,input:WeightedGridInput):Promise<WeightedGrid|null>
