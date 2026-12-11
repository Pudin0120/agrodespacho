import type {FormalBudgetComparison} from './budget-governance.mjs'
import type {BudgetMonth,Variance} from './budget-comparison.mjs'
export type OutlookPolicy={through_month:string|null;revenue_bps:number;direct_cost_bps:number;cash_eligible_opex_bps:number}
export type OutlookSummaryRow={original_budget:string;actual_to_cutoff:string|null;remaining_hypothesis:string|null;outlook:string;variance:Variance}
export type BudgetOutlook={schema_version:1;source:'approved_budget_rolling_income_outlook';organization_id:string;budget_id:string;budget_title:string;budget_status:string;scenario_revision_id:string;scenario_input_sha256:string;currency_code:string;start_month:string;end_month_exclusive:string;policy:OutlookPolicy;source_months:(Pick<BudgetMonth,'month_start'|'status'|'continuity'|'period_id'|'classification_version_id'>&{required_actual:boolean})[];blockers:{month_start:string;code:string}[];actual_months:number;planned_months:number;status:'blocked'|'calculated';months:{month_start:string;source:'approved_actual'|'adjusted_budget_hypothesis';classification_version_id:string|null;metrics:Record<string,Variance>;income_buckets:Record<string,{original_budget:string;outlook:string}>}[]|null;summary:Record<string,OutlookSummaryRow>|null;fingerprint:string|null;policies:Record<string,string|number>}
export function validateOutlookPolicy(p:unknown):OutlookPolicy
export function parseOutlookParams(q:URLSearchParams):OutlookPolicy
export function encodeOutlookParams(p:OutlookPolicy):URLSearchParams
export function buildBudgetOutlook(formal:FormalBudgetComparison,p:OutlookPolicy):BudgetOutlook
export function loadBudgetOutlook(client:unknown,org:string,budget:string,p:OutlookPolicy,pins?:Record<string,string>):Promise<BudgetOutlook|null>
