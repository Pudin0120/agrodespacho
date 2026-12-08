import type {RevisionRef} from './scenario-comparison.mjs'
import type {ScenarioReplay} from './scenario-replay.mjs'
import type {FrontierResult} from './decision-frontier.mjs'
import type {RiskResult} from './risk-policy.mjs'
export type ConstrainedVariant=FrontierResult['variants'][number]&{risk_coverage:RiskResult['coverage'];risk_summary:RiskResult['summary'];breached_rules:string[];unknown_rules:string[];exclusion_reasons:string[];admissible:boolean;eligible_dominated_by:string[];constrained_status:'excluded'|'dominated'|'non_dominated'}
export type ConstrainedFrontier={schema_version:1;source:'risk_constrained_selected_metric_frontier';organization_id:string;classification_version_id:string;currency_code:string;start_month:string;end_month_exclusive:string;reference_revision_id:string;selected_metrics:string[];rules:Record<string,string>;variants:ConstrainedVariant[];unconstrained_frontier_revision_ids:string[];frontier_revision_ids:string[];eligible_pairs:FrontierResult['pairs'];eligible_bounds:Record<string,{minimum:string;maximum:string}|null>;coverage:{selected:number;admissible:number;excluded:number;non_dominated:number};policies:Record<string,string|number>}
export function analyzeConstrainedFrontier(org:string,replays:ScenarioReplay[],metrics:string[],rules:Record<string,string>):ConstrainedFrontier
export function loadConstrainedFrontier(client:unknown,org:string,refs:RevisionRef[],metrics:string[],rules:Record<string,string>):Promise<ConstrainedFrontier>
