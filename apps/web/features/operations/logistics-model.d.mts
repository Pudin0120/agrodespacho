export type CapacityState='normal'|'near'|'full'|'exceeded'
export function capacityView(weight:unknown,capacity:unknown):{kg:number;capacity:number;ratio:number;fill:number;remaining:number;excess:number;state:CapacityState}|null
export function tripStages(status:string):{key:string;label:string;state:'current'|'passed'|'pending'}[]
export function planningDays(day:string,today:string,last:string):string[]
export function weighingView(difference:unknown,tolerance:unknown):{difference:number;tolerance:number;marker:number;band:number}|null

export function quantityMilli(value:unknown,whole?:boolean):number|null
export function deliveryBalance(quantity:unknown,accepted:unknown,rejected:unknown,missing:unknown,unit:string):{expected:number;total:number;remaining:number;valid:boolean;hasDifference:boolean}|null
export function physicalDifference(reference:unknown,counted:unknown):number|null

export function freeBalance(onHand:unknown,reserved:unknown):number|null
export type AllocationRow={stop?:string;lot:string;sale:string;qty:unknown;kg:unknown;unit:string;customer:string;requiresSale:boolean}
export function allocationReview(rows:readonly AllocationRow[],lots:readonly {id:string;product_id:string;presentation_id:string;on_hand_qty:unknown;reserved_qty:unknown;on_hand_kg:unknown;reserved_kg:unknown}[],sales:readonly {id:string;customer_id:string;product_id:string;presentation_id:string;unit?:string;pending_qty:unknown}[]):{issues:string[];weight:number;validRows:number;lotBalances:{id:string;usedQty:number;usedKg:number;remainingQty:number|null;remainingKg:number|null}[];saleBalances:{id:string;used:number;remaining:number|null}[]}

export function countQuantityValid(quantity:unknown,weight:unknown,unit:string):boolean
export function countSnapshotState(snapshot:{movement_count:unknown;branch_id:string;expected_qty:unknown;expected_kg:unknown}|null,current:{branch_id:string;on_hand_qty:unknown;on_hand_kg:unknown}|null,movementCount:unknown):'unknown'|'current'|'changed'

export function transformationTotals(rows:readonly {quantity:unknown;weight_kg:unknown}[],unit:string):{quantity:number;weight:number;withinLimit:boolean}|null
export function splitPreview(sourceQty:unknown,sourceKg:unknown,qty:unknown,kg:unknown,unit:string):{quantity:number;weight:number;remainingQty:number;remainingKg:number}|null
