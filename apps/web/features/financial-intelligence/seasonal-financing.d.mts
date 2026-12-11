import type {LoanPolicy,LoanSchedule,LoanEffectiveCost} from './term-loan.mjs'
import type {ScenarioReplay} from './scenario-replay.mjs'
import type {ProjectionResult} from './projection-ledger.mjs'
import type {VerifiedOperatingSource} from './operating-source.mjs'
export type SeasonalAlternative={draw_month:string;loan:LoanPolicy}
export type SeasonalPolicy={reserve:string;minimum_coverage_bps:number|null;maximum_new_principal:string|null;maximum_tail_service:string|null;require_no_operational_issues:boolean;alternatives:SeasonalAlternative[]}
export type RecordedDebtMonth={month_start:string;opening_debt:string;closing_debt:string;draws:string;principal_paid:string;interest_paid:string;explicit_service:string;operating_interest_paid:string;other_debt_movement:string;operating_cash:string;operating_cash_before_explicit_interest:string;classification:'incomplete'|'explicit_events_only';uncertain:{id:string;date:string;reason:string}[];events:{id:string;date:string;kind:'draw'|'repayment'|'reclassification';principal:string;interest:string;cash_effect:string}[]}
export type RecordedDebt={months:RecordedDebtMonth[];summary:{opening_debt:string;closing_debt:string;draws:string;principal_paid:string;interest_paid:string;explicit_service:string;other_debt_movement:string;months_with_uncertain_classification:number}}
export type DebtCoverage={value:string|null;status:'unknown'|'not_applicable'|'observed'|'pass'|'breach';reason:string|null}
export type SeasonalMonth={month_start:string;baseline_closing_cash:string;baseline_minimum_cash:string;new_draw:string;new_fee:string;new_principal_paid:string;new_interest_paid:string;new_service:string;new_debt_closing:string;total_recorded_debt_closing:string;cash_closing:string;cash_minimum:string;reserve_gap:string;funding_gap:string;operating_cash_before_explicit_interest:string;recorded_service:string;total_explicit_service:string;coverage:DebtCoverage}
export type SeasonalCase={key:string;alternative:SeasonalAlternative|null;schedule:LoanSchedule|null;effective_cost:LoanEffectiveCost|null;summary:{new_principal:string;new_fee:string;new_interest_in_horizon:string;new_service_in_horizon:string;new_principal_remaining:string;new_service_after_horizon:string;total_new_financing_cost:string;minimum_cash:string;closing_cash:string;maximum_reserve_gap:string;maximum_funding_gap:string;total_explicit_service:string;operating_cash_before_explicit_interest:string;aggregate_coverage:DebtCoverage;coverage_breach_months:number;coverage_unknown_months:number;feasible:boolean;blockers:string[]};months:SeasonalMonth[];tail:LoanSchedule['months']}
export type SeasonalFinancing={schema_version:1;source:'pinned_seasonal_financing_comparison';organization_id:string;scenario_id:string;revision_id:string;input_sha256:string;currency_code:string;start_month:string;end_month_exclusive:string;policy:SeasonalPolicy;recorded:RecordedDebt;cases:SeasonalCase[];frontier:string[];policies:Record<string,string|number>;fingerprint:string}
export function validateSeasonalPolicy(input:unknown):SeasonalPolicy
export function parseSeasonalParams(q:URLSearchParams):SeasonalPolicy
export function encodeSeasonalParams(p:SeasonalPolicy):URLSearchParams
export function analyzeRecordedDebt(projection:ProjectionResult,verifiedOperatingSource?:VerifiedOperatingSource|null):RecordedDebt
export function evaluateSeasonalFinancing(replay:ScenarioReplay,input:SeasonalPolicy):SeasonalFinancing
export function loadSeasonalFinancing(client:unknown,org:string,scenario:string,revision:string,policy:SeasonalPolicy):Promise<SeasonalFinancing|null>

export type SeasonalGridPolicy={constraints:Omit<SeasonalPolicy,'alternatives'>;draw_months:string[];principals:string[];terms:Omit<LoanPolicy,'principal'>}
export type SeasonalGrid={schema_version:1;source:'bounded_seasonal_financing_grid';organization_id:string;scenario_id:string;revision_id:string;input_sha256:string;currency_code:string;start_month:string;end_month_exclusive:string;grid:SeasonalGridPolicy;reference:SeasonalCase['summary'];rows:{id:string;alternative:SeasonalAlternative;summary:SeasonalCase['summary']}[];feasible_count:number;status:'reference_feasible'|'grid_feasible'|'no_grid_feasible';smallest_tested_feasible_principal:string|null;leading_ids:string[];policies:Record<string,string|number>;fingerprint:string}
export function validateSeasonalGrid(input:unknown):SeasonalGridPolicy
export function parseSeasonalGridParams(q:URLSearchParams):SeasonalGridPolicy
export function encodeSeasonalGridParams(input:SeasonalGridPolicy):URLSearchParams
export function evaluateSeasonalGrid(replay:ScenarioReplay,input:SeasonalGridPolicy):SeasonalGrid
export function loadSeasonalGrid(client:unknown,org:string,scenario:string,revision:string,grid:SeasonalGridPolicy):Promise<SeasonalGrid|null>
