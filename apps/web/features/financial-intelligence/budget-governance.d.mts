import type {ScenarioReplay} from './scenario-replay.mjs'
import type {BudgetComparison} from './budget-comparison.mjs'
export type BudgetStatus='pending'|'approved'|'superseded'|'rejected'|'withdrawn'
export type BudgetRecord={id:string;organization_id:string;scenario_id:string;scenario_revision_id:string;scenario_revision:number;scenario_created_by:string;replaces_budget_id:string|null;replaced_by_budget_id:string|null;start_month:string;end_month_exclusive:string;currency_code:string;scenario_input_sha256:string;title:string;note:string;proposed_by:string;proposed_at:string;decision:'approved'|'rejected'|'withdrawn'|null;decided_by:string|null;decided_at:string|null;decision_note:string|null;status:BudgetStatus}
export type FormalBudgetComparison={schema_version:1;source:'formal_budget_vs_approved_closed_ledger';budget:BudgetRecord;comparison:BudgetComparison}
export const BUDGET_SELECT:'id,organization_id,scenario_id,scenario_revision_id,scenario_revision,scenario_created_by,replaces_budget_id,replaced_by_budget_id,start_month,end_month_exclusive,currency_code,scenario_input_sha256,title,note,proposed_by,proposed_at,decision,decided_by,decided_at,decision_note,status'
export function validateBudgetRecord(row:unknown,org:string,id:string):BudgetRecord
export function readBudget(client:unknown,org:string,id:string):Promise<BudgetRecord|null>
export function verifyBudgetReplay(budget:BudgetRecord,replay:ScenarioReplay|null):ScenarioReplay
export function loadFormalBudgetComparison(client:unknown,org:string,id:string,pins?:Record<string,string>):Promise<FormalBudgetComparison|null>
