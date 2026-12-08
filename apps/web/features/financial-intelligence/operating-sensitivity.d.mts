import type {OperatingPlan} from './operating-plan.mjs'
import type {ApprovedStatements} from './historical-statements.mjs'
import type {ScenarioReplay} from './scenario-replay.mjs'
export type StressInput={sales_price_bps:number;sales_quantity_bps:number;sales_unit_cost_bps:number;purchase_unit_cost_bps:number;expense_bps:number;collection_delay_days:number}
export type StressSummary={status:string;operational_issues:number;operating_revenue:string;operating_profit:string;net_profit:string;closing_cash:string;minimum_cash:string;funding_gap:string;working_capital:string;closing_receivables:string;collections_after_horizon:string;payments_after_horizon:string;negative_close_days:number;minimum_date:string;months:{month_start:string;revenue:string;net_profit:string;closing_cash:string;funding_gap:string;net_margin:string|null}[]}
export type SensitivityResult={schema_version:1;source:'deterministic_operating_sensitivity';organization_id:string;scenario_id:string;revision_id:string;classification_version_id:string;currency_code:string;base:StressSummary;variants:{key:string;input:StressInput;status:'calculated'|'invalid_assumption';result:StressSummary|null;delta:Record<string,string>|null;error:string|null}[];policies:Record<string,string|number>}
export const stressDefinitions:Readonly<Record<keyof StressInput,string>>
export const zeroStress:Readonly<StressInput>
export function validateStress(input:unknown):StressInput
export function applyOperatingStress(plan:OperatingPlan,input:StressInput):OperatingPlan
export function parseStressParams(params:URLSearchParams):StressInput
export function runOperatingSensitivity(statement:ApprovedStatements,replay:ScenarioReplay,input:StressInput):SensitivityResult
export function loadOperatingSensitivity(client:unknown,org:string,scenario:string,revision:string,input:StressInput):Promise<SensitivityResult|null>
export function isStressDomainError(error:unknown):error is import('./projection-ledger.mjs').ProjectionError
