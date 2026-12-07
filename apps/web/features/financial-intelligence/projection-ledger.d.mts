export class ProjectionError extends Error{readonly code:string;readonly detail:unknown;constructor(code:string,detail?:unknown)}
export type ProjectionEvent={id:string;business_date:string;sequence:number;kind:string;description:string;payload:Record<string,unknown>}
export type ProjectionScenario={id:string;organization_id:string;classification_version_id:string;months:number;events:ProjectionEvent[]}
export function compileProjectedEvent(event:unknown):unknown
export function runProjectionLedger(statement:unknown,scenario:unknown):unknown
