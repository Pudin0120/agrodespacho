import type {ProjectionEvent} from './projection-ledger.mjs'
export type EventField={key:string;label:string;type:'money'|'select';choices:readonly string[];initial:string}
export const eventCatalog:Readonly<Record<string,{label:string;fields:readonly EventField[]}>>
export const allBuckets:readonly string[]
export function defaultEventPayload(kind:string):Record<string,unknown>
export function allowedChoices(kind:string,field:EventField,payload:Record<string,unknown>):readonly string[]
export function horizonEnd(startMonth:string,months:number):string
export function validateEditorEvents(events:ProjectionEvent[],startMonth:string,months:number):{id:string|null;code:string}[]

export function mergeGeneratedEvents(existing:ProjectionEvent[],generatedIds:Set<string>,generated:ProjectionEvent[],opening:string,months:number):ProjectionEvent[]
