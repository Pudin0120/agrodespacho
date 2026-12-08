import type {OperatingPlan} from './operating-plan.mjs'
export type DriverKind='sales'|'purchases'|'expenses'|'opening_settlements'
export type DriverField={key:string;label:string;type:'money'|'quantity'|'choice'|'percent';initial:string;choices:readonly string[]}
export type DriverDraft={kind:DriverKind;id:string;date:string;label:string;values:Record<string,string>;terms:{days:string;percent:string}[]}
export const driverCatalog:Readonly<Record<DriverKind,{label:string;terms:boolean;fields:readonly DriverField[]}>>
export function parsePercentBps(value:string):number
export function createDriverDraft(kind:DriverKind,id:string,date:string):DriverDraft
export function buildDraftPlan(org:string,version:string,id:string,months:number,drafts:DriverDraft[]):OperatingPlan
export function repeatMonthlyDates(date:string,endExclusive:string):string[]

export function draftsFromOperatingPlan(plan:OperatingPlan):DriverDraft[]
