import type {HistoryMonth} from './historical-series.mjs'
import type {ProjectionResult} from './projection-ledger.mjs'
import type {ApprovedStatements} from './historical-statements.mjs'
export type Indicator={value:string|null;unit:'money'|'multiple'|'percent'|'days';reason:string|null}
export type IndicatorPeriod={month_start:string;calendar_days:number;metrics:Record<string,Indicator>}
export type IndicatorAnalysis={schema_version:1;source:'approved_closed_ledger'|'prospective_simulation_only';organization_id:string;currency_code:string;classification_version_id:string;periods:IndicatorPeriod[]}
export const indicatorDefinitions:Readonly<Record<string,readonly [string,string]>>
export function analyzeHistoricalIndicators(statement:ApprovedStatements,previous?:ApprovedStatements|null):IndicatorAnalysis
export function analyzeProjectedIndicators(projection:ProjectionResult):IndicatorAnalysis
export function metricsWithOpening(statement:ApprovedStatements,prior:HistoryMonth):Record<string,Indicator>
