import type {ApprovedStatements} from './historical-statements.mjs'
import type {Indicator} from './indicators.mjs'
export type HistoricalCapitalCycle={opening_version_id:string|null;opening_period_id:string|null;continuity:'verified'|'unavailable';calendar_days:number;closing:Record<string,string>;opening:Record<string,string>|null;delta:Record<string,string>|null;operating_capital_change:string|null;metrics:Record<string,Indicator>}
export type HistoryMetrics={operating_revenue:string;direct_costs:string;operating_profit:string;net_profit:string;total_assets:string;total_liabilities:string;total_equity:string;working_capital:string;cash:string}
export type HistoryMonth={month_start:string;status:'approved'|'no_close_snapshot'|'no_approved_classification';period_id:string|null;currency_code:string|null;classification_version_id:string|null;revision:number|null;metrics:HistoryMetrics|null;change_from_previous:HistoryMetrics|null;classification_changes?:number;cumulative_accounts_missing?:number;movement_discontinuities?:number;capital_cycle?:HistoricalCapitalCycle}
export type HistoricalSeries={schema_version:1;organization_id:string;start_month:string;end_month:string;month_count:number;approved_months:number;missing_months:number;currency_code:string|null;months:HistoryMonth[];comparability:{changes:unknown[];blockers:string[]};period_income_totals:Record<string,string>|null}
export function monthWindow(endMonth:string,count:number):string[]
export function loadHistoricalSeries(client:unknown,org:string,endMonth:string,count?:number,endVersion?:string|null,options?:{includeCapitalCycle?:boolean}):Promise<HistoricalSeries>
export function verifyCapitalContinuity(months:HistoryMonth[]):void
export function closingMetrics(statement:ApprovedStatements,history?:HistoricalSeries|null):Record<string,Indicator>
