import type {ProjectionEvent} from './projection-ledger.mjs'
export type DirectCostInput={label:string;date:string;bucket:'direct_logistics_cost'|'other_direct_cost'|'inventory_loss_cost';counterpart:'cash'|'trade_payables'|'transport_payables'|'other_current_liabilities'|'inventory';net:string;tax:string}
export function buildDirectCostEvent(input:DirectCostInput,opening:string,end:string,existing:ProjectionEvent[],id:string):ProjectionEvent
