import type {ScenarioReplay} from './scenario-replay.mjs'
import type {RevisionRef,ComparisonValue} from './scenario-comparison.mjs'
import type {VariancePin} from './operating-variance.mjs'
export type ExposureTransition='both'|'reference_only'|'alternative_only'|'neither'
export type ExposureKey='reserve_intraday_transition'|'reserve_close_transition'|'negative_intraday_transition'|'negative_close_transition'
export type ExposureCounts=Record<ExposureTransition,number>
export type CashVarianceBridge={opening_cash:ComparisonValue;closing_cash:ComparisonValue;net_movement:ComparisonValue;effects:Record<string,ComparisonValue>;direct_cash_flow:Record<string,ComparisonValue>}
export type CashVariancePeriod=CashVarianceBridge&{minimum_cash:ComparisonValue;maximum_funding_gap:ComparisonValue;maximum_reserve_gap:ComparisonValue;exposure:Record<ExposureKey,ExposureCounts>;relative_closing_extremes:{lowest_relative_close:ComparisonValue&{date:string};highest_relative_close:ComparisonValue&{date:string}}}
export type CashVarianceDay={date:string;month_start:string;opening_cash:ComparisonValue;closing_cash:ComparisonValue;net_movement:ComparisonValue;direct_cash_flow:Record<string,ComparisonValue>;minimum_cash:ComparisonValue;reserve_gap:ComparisonValue;funding_gap:ComparisonValue}&Record<ExposureKey,ExposureTransition>
export type CashVariance={schema_version:1;source:'pinned_cash_variance_and_risk_transitions';organization_id:string;classification_version_id:string;currency_code:string;start_month:string;end_month_exclusive:string;reference:VariancePin;alternative:VariancePin;reserve:string;summary:CashVariancePeriod&{calendar_days:number};months:(CashVariancePeriod&{month_start:string})[];days:CashVarianceDay[];policies:Record<string,string|number>}
export function parseCashVarianceReserve(value:unknown):string
export function analyzeCashVariance(org:string,replays:ScenarioReplay[],reserve?:string):CashVariance
export function loadCashVariance(client:unknown,org:string,refs:RevisionRef[],reserve:string):Promise<CashVariance>
