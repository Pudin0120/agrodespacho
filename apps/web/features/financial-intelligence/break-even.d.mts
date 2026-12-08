import type {ProjectionResult} from './projection-ledger.mjs'
export type BreakEvenRow={operating_revenue:string;direct_costs:string;direct_contribution:string;operating_expenses:string;operating_profit:string;target_operating_profit:string;contribution_margin_percent:string|null;break_even_revenue:string|null;target_revenue:string|null;safety_margin:string|null;safety_margin_percent:string|null;profit_gap:string;status:'unavailable'|'target_met'|'below_target';reason:string|null}
export type BreakEvenResult={schema_version:1;source:'conditional_cost_volume_profit_analysis';organization_id:string;scenario_id:string;classification_version_id:string;currency_code:string;start_month:string;end_month_exclusive:string;monthly_target:string;summary:BreakEvenRow;months:(BreakEvenRow&{month_start:string})[];policies:Record<string,string|number>}
export function parseBreakEvenTarget(value:unknown):string
export function analyzeBreakEven(projection:ProjectionResult,monthlyTarget?:string):BreakEvenResult
export function loadBreakEven(client:unknown,org:string,scenario:string,revision:string,target:string):Promise<(BreakEvenResult&{revision_id:string;input_sha256:string})|null>
