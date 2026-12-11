import type {ExposureBucket,ExposureScope,PositionExposure} from './position-exposure.mjs'
export type CollectionStressAlternative={label:string;buckets:Record<ExposureBucket,{realization_bps:number;delay_days:number}>}
export type CollectionStressPolicy={opening_cash:string;reserve:string;alternatives:CollectionStressAlternative[]}
export type CollectionStressCase={key:string;label:string;received:string;paid:string;later_in:string;later_out:string;undated_in:string;undated_out:string;unrealized_receipts:string;closing_cash:string;minimum_cash:string;maximum_reserve_gap:string;first_reserve_breach:string|null;feasible:boolean;daily:{date:string;inflow:string;outflow:string;balance:string;reserve_gap:string}[];buckets:{aging_bucket:ExposureBucket;dated:string;within:string;later:string;withheld:string;undated:string}[]}
export type CollectionStressResult={schema_version:1;source:'current_position_collection_stress';organization_id:string;currency_code:string;as_of:string;scope:ExposureScope;policy:CollectionStressPolicy;blockers:string[];policies:Record<string,string|number>;status:'blocked'|'calculated';cases:CollectionStressCase[]}
export function validateCollectionStressPolicy(p:unknown):CollectionStressPolicy
export function analyzeCollectionStress(source:PositionExposure,p:CollectionStressPolicy):CollectionStressResult
