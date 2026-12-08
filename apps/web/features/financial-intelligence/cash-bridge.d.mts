import type {ProjectionResult} from './projection-ledger.mjs'
export type CashBridgeRow={opening_cash:string;closing_cash:string;cash_change:string;effects:Record<string,string>;buckets:Record<string,{opening:string;closing:string;balance_change:string;profit_transfer_removed:string;bridge_effect:string}>;direct_cash_flow:Record<'operating'|'investing'|'financing',string>;reconciled:true}
export type CashBridge={schema_version:1;source:'reconciled_profit_to_total_cash_bridge';organization_id:string;scenario_id:string;classification_version_id:string;currency_code:string;start_month:string;end_month_exclusive:string;summary:CashBridgeRow;months:(CashBridgeRow&{month_start:string})[];policies:Record<string,string|number>}
export const cashBridgeLabels:Readonly<Record<string,string>>
export function analyzeCashBridge(projection:ProjectionResult):CashBridge
export function loadCashBridge(client:unknown,org:string,scenario:string,revision:string):Promise<(CashBridge&{revision_id:string;input_sha256:string})|null>
