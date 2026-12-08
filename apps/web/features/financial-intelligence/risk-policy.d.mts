import type {ProjectionResult} from './projection-ledger.mjs'
export type RiskDefinition={label:string;unit:'money'|'multiple'|'percent'|'days';direction:'min'|'max';signed:boolean;source:'indicator'|'liquidity'}
export type RiskValue={status:'pass'|'breach'|'unknown';value:string|null;threshold:string;distance:string|null;reason:string|null}
export type RiskSummary={pass_months:number;breach_months:number;unknown_months:number;first_breach_month:string|null;last_breach_month:string|null;longest_breach_run:number;threshold:string;unit:RiskDefinition['unit'];direction:RiskDefinition['direction'];worst:{month_start:string;value:string;distance:string}|null;status:'pass'|'breach'|'unknown'}
export type RiskResult={schema_version:1;source:'explicit_monthly_financial_risk_policy';organization_id:string;scenario_id:string;classification_version_id:string;currency_code:string;start_month:string;end_month_exclusive:string;rules:Record<string,string>;summary:Record<string,RiskSummary>;coverage:{pass_months:number;breach_months:number;unknown_months:number;horizon_months:number;status:'pass'|'breach'|'unknown'};months:{month_start:string;status:'pass'|'breach'|'unknown';values:Record<string,RiskValue>}[];policies:Record<string,string|number>}
export const riskDefinitions:Readonly<Record<string,RiskDefinition>>
export function validateRiskRules(rules:unknown):Record<string,string>
export function parseRiskParams(q:URLSearchParams):Record<string,string>
export function evaluateRiskPolicy(projection:ProjectionResult,rules:Record<string,string>):RiskResult
export function loadRiskPolicy(client:unknown,org:string,scenario:string,revision:string,rules:Record<string,string>):Promise<(RiskResult&{revision_id:string;input_sha256:string})|null>
