export type CapacityState='normal'|'near'|'full'|'exceeded'
export function capacityView(weight:unknown,capacity:unknown):{kg:number;capacity:number;ratio:number;fill:number;remaining:number;excess:number;state:CapacityState}|null
export function tripStages(status:string):{key:string;label:string;state:'current'|'passed'|'pending'}[]
export function planningDays(day:string,today:string,last:string):string[]
export function weighingView(difference:unknown,tolerance:unknown):{difference:number;tolerance:number;marker:number;band:number}|null

export function quantityMilli(value:unknown,whole?:boolean):number|null
export function deliveryBalance(quantity:unknown,accepted:unknown,rejected:unknown,missing:unknown,unit:string):{expected:number;total:number;remaining:number;valid:boolean;hasDifference:boolean}|null
export function physicalDifference(reference:unknown,counted:unknown):number|null
