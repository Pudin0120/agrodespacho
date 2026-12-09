import type {ApprovedStatements} from './historical-statements.mjs'
import type {ScenarioReplay} from './scenario-replay.mjs'
import type {MonteCarloPolicy,EmpiricalDistribution} from './monte-carlo.mjs'
import type {FacilityPolicy,FacilitySizing,FacilityResult,FacilityMonth} from './liquidity-facility.mjs'
import type {StressInput} from './operating-sensitivity.mjs'
export type MonteCarloFacilityInput={simulation:MonteCarloPolicy;facility:FacilityPolicy;target_coverage_bps:number}
export type CreditSampleStatus='minimum_verified'|'ceiling_insufficient'|'invalid_assumption'
export type CreditSample={count:number;status:CreditSampleStatus;minimum_limit:string|null}
type Counts={verified_covered:number;verified_uncovered:number;unknown:number;lower_count:number;upper_count:number}
export type CreditSampleSelection={status:'target_verified'|'target_unknown'|'ceiling_insufficient';target_coverage_bps:number;required_samples:number;samples:number;ceiling:string;minimum_limit:string|null;at_ceiling:Counts;at_minimum:Counts|null;predecessor:{credit_limit:string;verified_covered:number;upper_count:number;required_samples:number}|null}
export type CreditBandPoint={credit_limit:string;verified_covered:number;unknown_count:number;empirical_lower_bps:number;empirical_upper_bps:number;conditional_lower_bps:number;conditional_upper_bps:number}
export type CreditCoverageBand={schema_version:1;source:'conditional_uniform_credit_coverage_band';confidence_bps:9500;target_coverage_bps:number;samples:number;margin_bps:number;status:'conditional_target_met'|'conditional_ceiling_below_target'|'conditional_target_not_demonstrated';minimum_limit:string|null;at_minimum:CreditBandPoint|null;predecessor:CreditBandPoint|null;at_ceiling:CreditBandPoint;curve:CreditBandPoint[];policies:Record<string,string|number>}
export function analyzeCreditCoverageBand(rows:CreditSample[],samples:number,ceiling:string,target:number):CreditCoverageBand
export type CreditMonthExposure=Counts&{negative_cash_samples:number;distributions:Record<string,EmpiricalDistribution>|null}
export type MonteCarloFacilityResult={schema_version:1;source:'sample_coverage_revolving_credit_sizing';organization_id:string;scenario_id:string;revision_id:string;input_sha256:string;sample_sha256:string;analysis_sha256:string;classification_version_id:string;currency_code:string;start_month:string;end_month_exclusive:string;policy:MonteCarloFacilityInput;selection:CreditSampleSelection;coverage_band:CreditCoverageBand;coverage:{unique_vectors:number;work_units:number;facility_evaluations:number;selected_limit_replays:number;reused_verified_paths:number};outcomes:(CreditSample&{stress:StressInput;error:string|null;ceiling_summary:FacilityResult['summary']|null;minimum_summary:FacilityResult['summary']|null;selected_summary:FacilityResult['summary']|null;ceiling_months:FacilityMonth[]|null;selected_months:FacilityMonth[]|null;predecessor:FacilitySizing['predecessor']})[];months:{month_start:string;ceiling:CreditMonthExposure;selected:CreditMonthExposure|null}[];ceiling_distributions:Record<string,EmpiricalDistribution>|null;selected_limit_distributions:Record<string,EmpiricalDistribution>|null;selected_minus_ceiling_distributions:Record<string,EmpiricalDistribution>|null;minimum_limit_distribution:EmpiricalDistribution|null;policies:Record<string,string|number>}
export function validateSampleCoverageTarget(value:unknown):number
export function parseMonteCarloFacilityParams(q:URLSearchParams):MonteCarloFacilityInput
export function selectSampleCreditLimit(rows:CreditSample[],samples:number,ceiling:string,target:number):CreditSampleSelection
export function evaluateMonteCarloFacility(statement:ApprovedStatements,replay:ScenarioReplay,input:MonteCarloFacilityInput):MonteCarloFacilityResult
export function loadMonteCarloFacility(client:unknown,org:string,scenario:string,revision:string,input:MonteCarloFacilityInput):Promise<MonteCarloFacilityResult|null>
