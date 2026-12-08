import type {ApprovedStatements} from './historical-statements.mjs'
import type {ProjectionScenario,ProjectionResult} from './projection-ledger.mjs'
export type PaymentTerm={lag_days:number;share_bps:number}
export type PlanRow={id:string;label:string;date:string}
export type SaleDriver=PlanRow&{quantity:string;unit_price:string;unit_cost:string;revenue_bucket:string;output_tax_bps:number;collection_terms:PaymentTerm[]}
export type PurchaseDriver=PlanRow&{quantity:string;unit_cost:string;recoverable_tax_bps:number;payable_bucket:string;payment_terms:PaymentTerm[]}
export type ExpenseDriver=PlanRow&{amount:string;expense_bucket:string;payable_bucket:string;recoverable_tax_bps:number;payment_terms:PaymentTerm[]}
export type OpeningSettlement=PlanRow&{bucket:string;amount:string}
export type OperatingPlan={id:string;organization_id:string;classification_version_id:string;months:number;sales:SaleDriver[];purchases:PurchaseDriver[];expenses:ExpenseDriver[];opening_settlements:OpeningSettlement[]}
export type PlanMaturity={source_id:string;source_label:string;due_date:string;stage:string;bucket:string;amount:string}
export type MaturityControl={bucket:string;opening_balance:string;opening_scheduled:string;opening_unscheduled:string;new_accruals:string;sales_tax_accrual:string;settled_in_horizon:string;closing_balance:string;scheduled_after_horizon:string;reconciled:true}
export type CompiledOperatingPlan={schema_version:1;source:'explicit_operating_assumptions';plan_id:string;scenario:ProjectionScenario;projection:ProjectionResult;trace:{event_id:string;source_id:string;stage:string;bucket:string|null;amount:string|null}[];accruals:{source_id:string;source_label:string;date:string;bucket:string;net_amount:string;tax:string;gross_amount:string;cost_of_sale:string|null}[];scheduled_after_horizon:PlanMaturity[];maturity_control:MaturityControl[];policies:Record<string,string|number>}
export function allocatePaymentTerms(amount:string,terms:PaymentTerm[]):(PaymentTerm&{amount:string})[]
export function compileOperatingPlan(statement:ApprovedStatements,plan:OperatingPlan):CompiledOperatingPlan
