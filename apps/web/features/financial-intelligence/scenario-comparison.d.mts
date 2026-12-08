import type {Indicator} from './indicators.mjs'
export type RevisionRef={scenario_id:string;revision_id:string}
export type ComparisonValue={reference:string;alternative:string;delta:string}
export type ScenarioComparison={schema_version:1;source:'pinned_scenario_comparison';organization_id:string;classification_version_id:string;period_id:string;currency_code:string;start_month:string;end_month_exclusive:string;reference_revision_id:string;variants:{scenario_id:string;revision_id:string;revision:number;title:string;input_sha256:string;status:string;operational_issues:number;horizon:Record<string,ComparisonValue>;months:{month_start:string;metrics:Record<string,ComparisonValue>;indicators:Record<string,Indicator>}[];liquidity:{negative_intraday_days:number;negative_close_days:number;longest_negative_close_days:number;minimum_date:string}}[];policies:Record<string,string|number>}
export const comparisonMetrics:Readonly<Record<string,string>>
export function parseRevisionRefs(values:string[]):RevisionRef[]
export function compareScenarioRevisions(org:string,replays:unknown[]):ScenarioComparison
export function loadScenarioComparison(client:unknown,org:string,refs:RevisionRef[]):Promise<ScenarioComparison>
