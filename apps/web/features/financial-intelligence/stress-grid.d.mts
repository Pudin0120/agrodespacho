import type {ApprovedStatements} from './historical-statements.mjs'
import type {ScenarioReplay} from './scenario-replay.mjs'
export type StressGridInput={price_down_bps:number;price_up_bps:number;quantity_down_bps:number;quantity_up_bps:number}
export type StressGridMetrics={operating_revenue:string;operating_profit:string;net_profit:string;closing_cash:string;minimum_cash:string;funding_gap:string;closing_inventory:string;closing_receivables:string;negative_close_days:number;operational_issues:number;status:string}
export type StressGridCell={price_bps:number;quantity_bps:number;status:'calculated'|'invalid_assumption';result:StressGridMetrics|null;delta:Record<string,string>|null;error:string|null}
export type StressGridExtremum={price_bps:number;quantity_bps:number;value:string}
export type StressGrid={schema_version:1;source:'deterministic_price_quantity_stress_grid';organization_id:string;scenario_id:string;revision_id:string;input_sha256:string;classification_version_id:string;currency_code:string;start_month:string;end_month_exclusive:string;policy:StressGridInput;prices_bps:number[];quantities_bps:number[];baseline:StressGridMetrics;cells:StressGridCell[];summary:{calculated_cells:number;invalid_cells:number;negative_operating_profit_cells:number;cash_shortfall_cells:number;operational_issue_cells:number;worst_operating_profit:StressGridExtremum;worst_minimum_cash:StressGridExtremum;largest_funding_gap:StressGridExtremum};policies:Record<string,string|number>}
export function validateStressGrid(input:unknown):StressGridInput
export function parseStressGridParams(q:URLSearchParams):StressGridInput
export function evaluateStressGrid(statement:ApprovedStatements,replay:ScenarioReplay,input:StressGridInput):StressGrid
export function loadStressGrid(client:unknown,org:string,scenario:string,revision:string,input:StressGridInput):Promise<StressGrid|null>
