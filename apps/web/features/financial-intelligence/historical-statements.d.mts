export type Amounts=Record<string,string>
export type ApprovedStatements={
 schema_version:1;source:'approved_closed_ledger';organization_id:string;period_id:string;month_start:string;currency_code:string;
 classification:{id:string;organization_id:string;period_id:string;revision:number;status:'approved';created_by:string;reviewed_by:string;reviewed_at:string};
 balance_sheet:{current_assets:string;noncurrent_assets:string;total_assets:string;current_liabilities:string;noncurrent_liabilities:string;total_liabilities:string;book_equity:string;cumulative_result:string;total_equity:string;working_capital:string;equation_difference:string;buckets:Amounts};
 income_statement:{operating_revenue:string;direct_costs:string;direct_contribution:string;operating_expenses:string;operating_profit:string;operating_profit_before_depreciation_amortization:string;finance_net:string;other_income:string;profit_before_income_tax:string;income_tax:string;net_profit:string;total_income:string;total_costs:string;total_expenses:string;buckets:Amounts};
 control:{reconciliation:'reconciled';voucher_count:string;account_count:number;clearing:{purchase:string;consignment:string};warnings:{code:string;bucket:string;amount:string}[]};
 projection:{ready:boolean;blockers:string[];opening_month:string;classification_version_id:string;opening_balances:Amounts|null;retained_earnings_bridge:Amounts}
}
export function buildApprovedStatements(envelope:unknown,org:string,period:string,version?:string|null):ApprovedStatements
export function loadApprovedStatements(client:unknown,org:string,period:string,version?:string|null):Promise<ApprovedStatements|null>
