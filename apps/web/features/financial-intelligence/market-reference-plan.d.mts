import type {DriverDraft} from './operating-plan-editor.mjs'
export type MarketReference={organization_id:string;id:string;price_date:string;source_scope:'city'|'market';product_code:string;product_name:string;market_code:string;market_name:string;avg_cop_kg:string;currency_code:'COP';unit:'kg'}
export function normalizeMarketReference(row:unknown,org:string):MarketReference
export function deriveMarketPrice(reference:MarketReference,bps:number):string
export function marketReferenceDraft(reference:MarketReference,options:{kind:'sales'|'purchases';id:string;planned_date:string;opening_month:string;end_month_exclusive:string;adjustment_bps:number;currency_code:string}):DriverDraft
