import type {ApprovedStatements} from './historical-statements.mjs'
import type {ScenarioReplay} from './scenario-replay.mjs'
import type {StressInput} from './operating-sensitivity.mjs'
import type {WeightedDistribution,ProbabilityBounds} from './weighted-grid.mjs'
export type JointStressState={label:string;weight_bps:number;stress:StressInput}
export type JointStressInput={states:JointStressState[];rules:Record<string,string>}
type RiskStatus='pass'|'breach'|'unknown'
type FinancialValues={operating_profit:string;net_profit:string;closing_cash:string;minimum_cash:string;funding_gap:string;working_capital:string;risk_status:RiskStatus;rule_status:Record<string,RiskStatus>}
export type JointStressSummary=FinancialValues&{status:string;operational_issues:number;negative_close_days:number;months:(FinancialValues&{month_start:string})[]}
export type JointStressResult={schema_version:1;source:'explicit_joint_multidriver_stress_distribution';organization_id:string;scenario_id:string;revision_id:string;input_sha256:string;assumption_sha256:string;classification_version_id:string;currency_code:string;start_month:string;end_month_exclusive:string;policy:JointStressInput;status:'complete'|'incomplete_probability_mass';baseline:JointStressSummary;states:(JointStressState&{status:'calculated'|'invalid_assumption';result:JointStressSummary|null;error:string|null})[];coverage:{calculated_bps:number;invalid_bps:number;calculated_states:number};events:Record<string,ProbabilityBounds>;rule_events:Record<string,ProbabilityBounds>;distributions:Record<string,WeightedDistribution>|null;months:{month_start:string;distributions:Record<string,WeightedDistribution>|null;risk_breach:ProbabilityBounds;rules:Record<string,ProbabilityBounds>}[];policies:Record<string,string|number>}
export function validateJointStress(input:unknown):JointStressInput
export function parseJointStressParams(q:URLSearchParams):JointStressInput
export function encodeJointStressState(state:JointStressState):string
export function evaluateJointStress(statement:ApprovedStatements,replay:ScenarioReplay,input:JointStressInput):JointStressResult
export function loadJointStress(client:unknown,org:string,scenario:string,revision:string,input:JointStressInput):Promise<JointStressResult|null>
export function summarizeJointProjection(compiled:ReturnType<typeof import('./operating-plan.mjs').compileOperatingPlan>,rules:Record<string,string>):JointStressSummary
