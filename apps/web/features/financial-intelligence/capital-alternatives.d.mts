import type {ScenarioComparison,RevisionRef} from './scenario-comparison.mjs'
import type {ScenarioInvestment} from './investment-analysis.mjs'
export type CapitalPolicy={monthly_discount_bps:number;rates_bps:number[];maximum_extra_outlay:string|null;maximum_funding_gap:string|null;require_no_operational_issues:boolean;alternatives:{revision_id:string;initial_outlay:string;terminal_cash:string}[]}
export type CapitalLiquidity={opening_cash_after_outlay:string;minimum_cash:string;closing_cash:string;maximum_funding_gap:string;months:{month_start:string;baseline_opening_cash:string;baseline_closing_cash:string;baseline_minimum_cash:string;adjusted_opening_cash:string;adjusted_closing_cash:string;adjusted_minimum_cash:string;funding_gap:string;additional_terminal_cash:string}[]}
export type CapitalSign='positive'|'zero'|'negative'
export type CapitalRanking={monthly_discount_bps:number;best_feasible_revision_ids:string[];rows:{revision_id:string;rank:number;net_present_value:string;npv_sign:CapitalSign;feasible:boolean;delta_to_best_feasible:string|null}[]}
export type CapitalAlternative={revision_id:string;scenario_id:string;title:string;input_sha256:string;is_reference:boolean;initial_outlay:string;terminal_cash:string;operational_issues:number;valuation:ScenarioInvestment|null;liquidity:CapitalLiquidity;feasible:boolean;blockers:string[];maximum_value_neutral_extra_outlay:string|null;net_present_value:string;npv_sign:CapitalSign}
export type CapitalResult={schema_version:1;source:'mutually_exclusive_agricultural_capital_alternatives';organization_id:string;classification_version_id:string;currency_code:string;start_month:string;end_month_exclusive:string;reference_revision_id:string;assumption_sha256:string;policy:CapitalPolicy;status:'feasible_alternatives'|'no_feasible_alternative';selected:CapitalRanking;grid:CapitalRanking[];switches:{lower_tested_bps:number;upper_tested_bps:number;lower_leaders:string[];upper_leaders:string[]}[];alternatives:CapitalAlternative[];policies:Record<string,string|number>}
export function validateCapitalPolicy(input:unknown):CapitalPolicy
export function parseCapitalParams(q:URLSearchParams):CapitalPolicy
export function encodeCapitalParams(input:CapitalPolicy):URLSearchParams
export function evaluateCapitalAlternatives(comparison:ScenarioComparison,input:CapitalPolicy):CapitalResult
export function loadCapitalAlternatives(client:unknown,org:string,refs:RevisionRef[],input:CapitalPolicy):Promise<CapitalResult>
