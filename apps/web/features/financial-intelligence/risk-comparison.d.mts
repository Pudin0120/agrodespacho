import type {RevisionRef} from './scenario-comparison.mjs'
import type {ScenarioReplay} from './scenario-replay.mjs'
import type {RiskValue,RiskResult,RiskSummary} from './risk-policy.mjs'
export type RiskState='pass'|'breach'|'unknown'
export type RiskCounts=Record<RiskState,number>
export type RiskCoverage=RiskCounts&{status:RiskState}
export type RiskObservation=RiskValue&{revision_id:string;month_start:string}
export type RiskTransitions=Record<`${RiskState}_to_${RiskState}`,number>
export type MultiRiskResult={schema_version:1;source:'pinned_multi_scenario_risk_exposure';organization_id:string;classification_version_id:string;currency_code:string;start_month:string;end_month_exclusive:string;reference_revision_id:string;rules:Record<string,string>;variants:{scenario_id:string;revision_id:string;revision:number;title:string;input_sha256:string;coverage:RiskResult['coverage'];summary:Record<string,RiskSummary>;months:RiskResult['months'];reference_transitions:RiskTransitions;rule_transitions:Record<string,RiskTransitions>}[];months:{month_start:string;status:RiskState;coverage:RiskCoverage;rules:Record<string,RiskCoverage&{worst:RiskObservation|null;observations:RiskObservation[]}>}[];summary:Record<string,{threshold:string;observations:RiskCounts;status:RiskState;month_coverage:RiskCoverage;all_scenarios_breach_months:number;some_scenarios_breach_months:number;first_breach_month:string|null;worst:RiskObservation|null}>;coverage:{scenario_months:RiskCoverage;calendar_months:RiskCoverage;scenarios:number;months:number;all_scenarios_pass_months:number;all_scenarios_breach_months:number};policies:Record<string,string|number>}
export function compareRiskPolicies(org:string,replays:ScenarioReplay[],rules:Record<string,string>):MultiRiskResult
export function loadRiskComparison(client:unknown,org:string,refs:RevisionRef[],rules:Record<string,string>):Promise<MultiRiskResult>
