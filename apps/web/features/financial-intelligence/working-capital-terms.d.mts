import type {ApprovedStatements} from './historical-statements.mjs'
import type {ScenarioReplay} from './scenario-replay.mjs'
import type {PaymentTerm,MaturityControl} from './operating-plan.mjs'
export type TermsAlternative={collection_shift_days:number;purchase_shift_days:number;expense_shift_days:number}
export type TermsPolicy={alternatives:TermsAlternative[];minimum_reserve:string;maximum_tail_payments:string|null;require_no_operational_issues:boolean}
export type TermsChange={source_id:string;kind:'collection'|'purchase'|'expense';before:PaymentTerm[];after:PaymentTerm[];requested_shift_days:number;floor_share_bps:number;ceiling_share_bps:number}
export type TermsSummary={status:string;operational_issues:number;net_profit:string;closing_cash:string;minimum_cash:string;minimum_date:string;maximum_funding_gap:string;maximum_reserve_gap:string;negative_close_days:number;below_reserve_close_days:number;operating_working_capital:string;tail_collections:string;tail_payments:string;tail_net:string;terms:{kind:'collection'|'purchase'|'expense';gross_accrual:string;original_weighted_days:string|null;adjusted_weighted_days:string|null;floor_rows:number;ceiling_rows:number}[];blockers:string[];feasible:boolean;months:{month_start:string;closing_cash:string;minimum_cash:string;reserve_gap:string;operating_working_capital:string;receivable_days_proxy:string|null;inventory_days_proxy:string|null;payable_days_proxy:string|null;cash_conversion_cycle_proxy:string|null}[];maturity_control:MaturityControl[]}
export type TermsResult={schema_version:1;source:'pinned_operating_terms_negotiation';organization_id:string;scenario_id:string;revision_id:string;input_sha256:string;currency_code:string;start_month:string;end_month_exclusive:string;policy:TermsPolicy;cases:{key:string;alternative:TermsAlternative;status:'calculated'|'invalid_assumption';result:TermsSummary|null;delta:Record<string,string>|null;changes:TermsChange[];error:string|null}[];frontier:string[];status:'partial'|'calculated';policies:Record<string,string|number>;fingerprint:string}
export function validateTermsPolicy(p:unknown):TermsPolicy
export function parseTermsParams(q:URLSearchParams):TermsPolicy
export function encodeTermsParams(p:TermsPolicy):URLSearchParams
export function evaluateWorkingCapitalTerms(statement:ApprovedStatements,replay:ScenarioReplay,p:TermsPolicy):TermsResult
export function loadWorkingCapitalTerms(client:unknown,org:string,scenario:string,revision:string,p:TermsPolicy):Promise<TermsResult|null>
