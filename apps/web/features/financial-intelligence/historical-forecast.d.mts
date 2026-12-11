import type {HistoricalSeries} from './historical-series.mjs'
export type ForecastTarget='operating_revenue'|'direct_costs'|'operating_profit'|'net_profit'
export type ForecastModel='naive'|'mean3'|'mean6'|'median6'|'seasonal12'|'drift'|'linear'
export type ForecastOptions={target:ForecastTarget;history_months:18|24|30|36;horizon:1|3|6|12}
export type ForecastScore={observations:number;absolute_error_sum:string;mean_absolute_error:string;mean_signed_error:string;maximum_absolute_error:string;weighted_absolute_percentage_error:string|null}
export type ForecastErrorRow={lead:number;month_start:string;actual:string;forecast:string;signed_error:string}
export type ForecastAnalysis={input_sha256:string;selected_model:ForecastModel;candidates:{rank:number;model:ForecastModel;score:ForecastScore;by_lead:(ForecastScore&{lead:number})[];origins:{trained_through:string;rows:ForecastErrorRow[]}[]}[];holdout:{rows:(ForecastErrorRow&{naive:string})[];selected_score:ForecastScore;naive_score:ForecastScore;comparison:'lower_absolute_error'|'higher_absolute_error'|'equal_absolute_error'};forecast:{month_start:string;lead:number;forecast:string;naive:string;delta_naive:string;candidate_min:string;candidate_max:string;candidate_spread:string;validated_lead:boolean}[];forecast_total:string;naive_total:string;candidate_forecasts:{model:ForecastModel;values:string[];total:string}[]}
export type HistoricalForecast={schema_version:1;source:'closed_ledger_temporal_forecast';organization_id:string;currency_code:string|null;options:ForecastOptions;start_month:string;end_month:string;source_months:{month_start:string;status:HistoricalSeries['months'][number]['status'];period_id:string|null;classification_version_id:string|null;revision:number|null;currency_code:string|null;value:string|null}[];blockers:string[];design:{minimum_training_months:number;validation_leads:number;development_origins:number;holdout_months:number;development_end_month:string;holdout_start_month:string};policies:Record<string,string|number>;status:'blocked'|'calculated';analysis:ForecastAnalysis|null}
export const forecastTargets:Readonly<Record<ForecastTarget,string>>
export const forecastModels:Readonly<Record<ForecastModel,string>>
export function validateForecastOptions(input:unknown):ForecastOptions
export function parseForecastOptions(q:URLSearchParams):ForecastOptions
export function buildHistoricalForecast(series:HistoricalSeries,options:ForecastOptions):HistoricalForecast
export function loadHistoricalForecast(client:unknown,org:string,end:string,options:ForecastOptions,version?:string|null):Promise<HistoricalForecast>
