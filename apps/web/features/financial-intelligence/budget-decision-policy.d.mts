import type {BudgetDecisionContext,BudgetDecisionPolicy,BudgetPolicyResult} from './budget-decision-context.mjs'
export type {BudgetDecisionContext,BudgetDecisionPolicy,BudgetPolicyResult} from './budget-decision-context.mjs'
export function validateBudgetDecisionPolicy(input:unknown):BudgetDecisionPolicy
export function evaluateBudgetDecisionPolicy(context:BudgetDecisionContext,input:BudgetDecisionPolicy):BudgetPolicyResult
