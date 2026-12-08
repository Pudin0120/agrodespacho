import type {ApprovedStatements} from './historical-statements.mjs'
import type {OperatingPlan,CompiledOperatingPlan} from './operating-plan.mjs'
import type {ProjectionEvent} from './projection-ledger.mjs'
export const OPERATING_COMPILER_VERSION:1
export type OperatingSource={compiler_version:1;plan:OperatingPlan}
export type VerifiedOperatingSource={compiler_version:1;generated_event_ids:string[];manual_event_ids:string[];accruals:CompiledOperatingPlan['accruals'];trace:CompiledOperatingPlan['trace'];scheduled_after_horizon:CompiledOperatingPlan['scheduled_after_horizon'];maturity_control:CompiledOperatingPlan['maturity_control'];scope:'generated_events_only'}
export function verifyOperatingPlanLink(statement:ApprovedStatements,source:unknown,months:number,events:ProjectionEvent[]):VerifiedOperatingSource
