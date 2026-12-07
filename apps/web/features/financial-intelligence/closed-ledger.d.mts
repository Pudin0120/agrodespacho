import type {AccountClass} from './foundation.mjs'
export class FinancialReadError extends Error{readonly code:string;constructor(code:string)}
export type ClosedAccount={organization_id:string;period_id:string;currency_code:string;account_id:string;account_class:AccountClass;normal_side:'debit'|'credit';code:string;account_name:string;cumulative_debit:string;cumulative_credit:string;month_debit:string;month_credit:string}
export type MappingProposal={organization_id:string;account_id:string;bucket:string;evidence:string[];review_status:'proposed'}
export type ClosedBaseline={reconciliation:{organization_id:string;period_id:string;month_start:string;currency_code:string;status:'reconciled'|'unreconciled'|'mapping_incomplete';account_count:number;unmapped_accounts:string[];differences:Record<string,string>;balances:Record<string,string>;clearing:{purchase:string;consignment:string}};accounts:ClosedAccount[];classification:{status:'provisional';projection_ready:false;mappings:MappingProposal[];conflicts:{account_id:string;candidates:string[];evidence:string[]}[]};source_counts:{journal_lines:number;ledger_rules:number;cash_maps:number}}
export function nextMonth(month:string):string
export function loadClosedBaseline(client:unknown,org:string,period:string):Promise<ClosedBaseline|null>
