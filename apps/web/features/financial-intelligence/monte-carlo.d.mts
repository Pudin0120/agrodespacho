import type {ApprovedStatements} from './historical-statements.mjs'
import type {ScenarioReplay} from './scenario-replay.mjs'
import type {StressInput} from './operating-sensitivity.mjs'
import type {JointStressSummary} from './joint-stress.mjs'
import type {SamplingDiagnostics} from './sampling-diagnostics.mjs'
import type {WeightedDistribution} from './weighted-grid.mjs'
export type MonteCarloPolicy={seed:number;samples:number;dependence:'independent'|'common_factor';ranges:Record<keyof StressInput,[number,number]>;rules:Record<string,string>}
export type EmpiricalDistribution=WeightedDistribution&{observations:number}
export type SampleExposure={known_event_count:number;unknown_count:number;samples:number;lower_count:number;upper_count:number;exact_count:number|null}
export type MonteCarloResult={schema_version:1;source:'seeded_operating_monte_carlo';organization_id:string;scenario_id:string;revision_id:string;input_sha256:string;sample_sha256:string;classification_version_id:string;currency_code:string;start_month:string;end_month_exclusive:string;policy:MonteCarloPolicy;status:'complete'|'incomplete_samples';baseline:JointStressSummary;coverage:{samples:number;calculated_samples:number;invalid_samples:number;unique_vectors:number;work_units:number};outcomes:{stress:StressInput;count:number;status:'calculated'|'invalid_assumption';error:string|null;result:(Pick<JointStressSummary,'operating_profit'|'net_profit'|'closing_cash'|'minimum_cash'|'funding_gap'|'working_capital'|'risk_status'|'operational_issues'>)|null}[];events:Record<string,SampleExposure>;rule_events:Record<string,SampleExposure>;distributions:Record<string,EmpiricalDistribution>|null;months:{month_start:string;distributions:Record<string,EmpiricalDistribution>|null;risk_breach:SampleExposure;rules:Record<string,SampleExposure>}[];sampling_diagnostics:SamplingDiagnostics;policies:Record<string,string|number>}
export const monteCarloMetrics:Readonly<Record<string,string>>
export function validateMonteCarlo(input:unknown):MonteCarloPolicy
export function parseMonteCarloParams(q:URLSearchParams):MonteCarloPolicy
export function generateMonteCarloVectors(input:MonteCarloPolicy):StressInput[]
export function empiricalMoneyDistribution(rows:{amount:string;count:number}[]):EmpiricalDistribution
export function evaluateMonteCarlo(statement:ApprovedStatements,replay:ScenarioReplay,input:MonteCarloPolicy):MonteCarloResult
export function loadMonteCarlo(client:unknown,org:string,scenario:string,revision:string,input:MonteCarloPolicy):Promise<MonteCarloResult|null>

export type MonteCarloPaths={policy:MonteCarloPolicy;original:ReturnType<typeof import('./operating-plan.mjs').compileOperatingPlan>;paths:(predicate?:(row:{stress:StressInput;count:number})=>boolean)=>Generator<{stress:StressInput;count:number;status:'calculated'|'invalid_assumption';compiled:ReturnType<typeof import('./operating-plan.mjs').compileOperatingPlan>|null;error:string|null}>;unique_vectors:number;work_units:number;sample_sha256:string}
export function prepareMonteCarloPaths(statement:ApprovedStatements,replay:ScenarioReplay,input:MonteCarloPolicy,workMultiplier?:1|4|6):MonteCarloPaths
