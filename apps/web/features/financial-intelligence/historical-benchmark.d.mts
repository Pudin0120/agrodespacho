import type {HistoricalSeries} from './historical-series.mjs'
export type BenchmarkComparison='previous'|'prior_year'
export type BenchmarkMonths=1|3|6|12
export type BenchmarkMetricDefinition={label:string;unit:'money'|'percent';aggregation:'flow'|'stock'|'ratio'}
export type BenchmarkMetric=BenchmarkMetricDefinition&{key:string;reference:string|null;actual:string|null;delta:string|null;relative_change_percent:string|null;reason:string|null}
export type BenchmarkPeriod={start_month:string;end_month:string;expected_months:number;approved_months:number;months:{month_start:string;status:HistoricalSeries['months'][number]['status'];period_id:string|null;classification_version_id:string|null;currency_code:string|null;revision:number|null}[]}
export type BenchmarkBridge={reference_net_profit:string;actual_net_profit:string;net_change:string;rows:{key:string;label:string;amount:string;before:string;after:string}[];reconciled:true;policy:'arithmetic_bridge_not_causal_attribution'}
export type HistoricalBenchmark={schema_version:1;source:'internal_approved_history_benchmark';organization_id:string;currency_code:string|null;comparison:BenchmarkComparison;months:BenchmarkMonths;reference:BenchmarkPeriod;current:BenchmarkPeriod;continuity:{start_month:string;end_month:string;expected_months:number;approved_months:number};status:'blocked'|'comparable';blockers:string[];metrics:BenchmarkMetric[]|null;profit_bridge?:BenchmarkBridge|null;policies:Record<string,string|number>}
export const benchmarkMetrics:Readonly<Record<string,BenchmarkMetricDefinition>>
export function validateBenchmarkWindow(end:string,months:BenchmarkMonths,comparison:BenchmarkComparison):string[]
export function buildHistoricalBenchmark(series:HistoricalSeries,months:BenchmarkMonths,comparison:BenchmarkComparison):HistoricalBenchmark
export function loadHistoricalBenchmark(client:unknown,org:string,end:string,months:BenchmarkMonths,comparison:BenchmarkComparison,version?:string|null):Promise<HistoricalBenchmark>

export function buildBenchmarkBridge(result:HistoricalBenchmark):BenchmarkBridge|null
