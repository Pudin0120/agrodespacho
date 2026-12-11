import type {HistoricalCapitalCycle,HistoryMonth} from './historical-series.mjs'
export type CapitalHistoryScope={org:string;end:string;version:string|null;count:3|6|12|24}
export type CapitalHistorySource=Pick<HistoryMonth,'month_start'|'status'|'period_id'|'classification_version_id'|'currency_code'>
export type CapitalHistoryRow=CapitalHistorySource&{revision:number|null;detail:HistoricalCapitalCycle|null;operating_revenue:string|null;direct_costs:string|null;previous_source:CapitalHistorySource}
export type CapitalHistory={schema_version:1;source:'approved_historical_working_capital_cycle';organization_id:string;start_month:string;end_month:string;month_count:number;currency_code:string|null;approved_months:number;verified_opening_months:number;calculated_cycle_months:number;opening_source:CapitalHistorySource;rows:CapitalHistoryRow[];bridge:{opening:string;closing:string;movement:string;components:Record<string,{opening:string;closing:string;movement:string;capital_effect:string}>}|null;policies:Record<string,string|number>;fingerprint:string}
export const capitalHistoryBuckets:Readonly<Record<string,string>>
export function parseCapitalHistoryScope(q:URLSearchParams):CapitalHistoryScope
export function buildCapitalHistory(series:import('./historical-series.mjs').HistoricalSeries,count:number):CapitalHistory
export function loadCapitalHistory(client:unknown,scope:CapitalHistoryScope):Promise<CapitalHistory>
