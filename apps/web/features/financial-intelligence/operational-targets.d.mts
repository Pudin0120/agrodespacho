import type {BudgetOperationalContext,OperationalTarget,OperationalTargetMetric,OperationalTargetResult} from './budget-operational-context.mjs'
export function operationalDecimal(v:unknown):bigint|null
export function formatOperationalDecimal(v:bigint|null):string|null
export const operationalTargets:Readonly<Record<OperationalTargetMetric,{label:string;unit:'count'|'kg'|'money'|'percent';direction:'higher'|'neutral'}>>
export function evaluateOperationalTargets(context:BudgetOperationalContext,targets:OperationalTarget[]):OperationalTargetResult[]
