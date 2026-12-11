import type {OperatingPlan} from './operating-plan.mjs'
import type {ApprovedStatements} from './historical-statements.mjs'
import type {ScenarioReplay} from './scenario-replay.mjs'
import type {StressInput} from './operating-sensitivity.mjs'
export type MacroFactor='consumer_prices'|'agricultural_inputs'|'exchange_rate'|'real_demand'
export type MacroDriver=Exclude<keyof StressInput,'collection_delay_days'>
export type MacroSource={kind:'hypothesis'|'external';title:string;url:string;as_of:string}
export type MacroRegime={month_start:string;shocks:Record<MacroFactor,number>;collection_delay_days:number}
export type MacroPolicy={regimes:MacroRegime[];exposures:Record<MacroDriver,Record<MacroFactor,number>>;sources:Record<MacroFactor,MacroSource>}
export type MacroMonth={month_start:string;regime_start:string;shocks:Record<MacroFactor,number>;stress:StressInput;decomposition:Record<MacroDriver,{factor_numerators:Record<MacroFactor,string>;denominator:10000;total_bps:number}>}
export type MacroSummary={status:string;operational_issues:number;operating_revenue:string;operating_profit:string;net_profit:string;closing_cash:string;minimum_cash:string;funding_gap:string;working_capital:string;closing_receivables:string;closing_inventory:string;collections_after_horizon:string;payments_after_horizon:string;negative_close_days:number;minimum_date:string;months:{month_start:string;operating_revenue:string;operating_profit:string;net_profit:string;closing_cash:string;minimum_cash:string;funding_gap:string;working_capital:string;net_margin:string|null}[]}
export type MacroResult={schema_version:1;source:'explicit_monthly_macro_transmission';organization_id:string;scenario_id:string;revision_id:string;classification_version_id:string;currency_code:string;start_month:string;end_month_exclusive:string;input_sha256:string;assumption_sha256:string;policy:MacroPolicy;path:MacroMonth[];baseline:MacroSummary;variants:{key:'combined'|MacroFactor|'collection_delay';status:'calculated'|'invalid_assumption';result:MacroSummary|null;delta:Record<string,string>|null;error:string|null}[];interaction:Record<string,string>|null;status:'complete'|'incomplete';policies:Record<string,string|number>}
export const macroFactors:Readonly<Record<MacroFactor,string>>
export const macroDrivers:Readonly<Record<MacroDriver,string>>
export function validateMacroPolicy(input:unknown):MacroPolicy
export function defaultMacroPolicy(start:string):MacroPolicy
export function parseMacroParams(q:URLSearchParams):MacroPolicy
export function encodeMacroParams(input:MacroPolicy):URLSearchParams
export function expandMacroPath(input:MacroPolicy,start:string,end:string):MacroMonth[]
export function applyMacroPath(plan:OperatingPlan,path:MacroMonth[]):OperatingPlan
export function evaluateMacroScenario(statement:ApprovedStatements,replay:ScenarioReplay,input:MacroPolicy):MacroResult
export function loadMacroScenario(client:unknown,org:string,scenario:string,revision:string,input:MacroPolicy):Promise<MacroResult|null>
