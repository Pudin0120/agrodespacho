import type {Daily} from './types'
export type TrendMetric='known_contribution'|'direct_sales'|'commissions'
export type TrendRow={date:string;value:number|null}
export type SignedScale={negative:number;positive:number}
export function finiteNumber(value:unknown):number|null
export function trendRows(daily:Daily[],metric:TrendMetric,limit?:number):TrendRow[]
export function signedScale(rows:TrendRow[]):SignedScale
export function barGeometry(value:number|null,scale:SignedScale):{zero:number;start:number;width:number}
export function completionInfo(items:unknown,incomplete:unknown):{complete:number;total:number;percent:number}|null
