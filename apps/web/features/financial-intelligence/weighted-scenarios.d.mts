import type {RevisionRef} from './scenario-comparison.mjs'
import type {ScenarioReplay} from './scenario-replay.mjs'
import type {WeightedDistribution,ProbabilityBounds} from './weighted-grid.mjs'
export type WeightedScenarioInput={refs:RevisionRef[];weights:number[];rules:Record<string,string>}
export type WeightedScenarios={schema_version:1;source:'explicit_weighted_pinned_scenarios';organization_id:string;classification_version_id:string;currency_code:string;start_month:string;end_month_exclusive:string;reference_revision_id:string;rules:Record<string,string>;variants:{scenario_id:string;revision_id:string;revision:number;title:string;input_sha256:string;weight_bps:number;status:string;operational_issues:number;risk_status:'pass'|'breach'|'unknown';horizon:Record<string,string>}[];events:Record<string,ProbabilityBounds>;rule_events:Record<string,ProbabilityBounds>;distributions:Record<string,WeightedDistribution>;months:{month_start:string;risk_breach:ProbabilityBounds;rules:Record<string,ProbabilityBounds>;distributions:Record<string,WeightedDistribution>}[];policies:Record<string,string|number>}
export const weightedScenarioMetrics:Readonly<Record<string,string>>
export function validateScenarioWeights(input:unknown,count:number):number[]
export function parseWeightedScenarioParams(q:URLSearchParams):WeightedScenarioInput
export function analyzeWeightedScenarios(org:string,replays:ScenarioReplay[],input:Pick<WeightedScenarioInput,'weights'|'rules'>):WeightedScenarios
export function loadWeightedScenarios(client:unknown,org:string,input:WeightedScenarioInput):Promise<WeightedScenarios>
