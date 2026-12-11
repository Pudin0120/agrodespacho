import type {Report} from './types'
export type ConcentrationDimension='customer'|'supplier'|'product'|'destination'|'vehicle'|'branch'
export type ConcentrationMetric='items'|'shipped_kg'|'direct_sales'|'commissions'|'third_party_sales'|'approved_logistics_cost'
export type ConcentrationScope={from:string;to:string;dimension:ConcentrationDimension;metric:ConcentrationMetric}
export type Concentration={schema_version:1;source:'operational_group_concentration';currency_code:string;as_of:string;scope:ConcentrationScope;coverage:{items:number;loaded_items:number;groups:number;loaded_groups:number;complete_groups:boolean;incomplete_items:number;unvalued_items:number;other_currency_items:number};total:string|null;loaded_amount:string|null;unloaded_amount:string|null;status:'calculated'|'limited';blockers:string[];summary:{top_1_percent:string|null;top_3_percent:string|null;top_5_percent:string|null;hhi:string|null;bounds:{hhi_lower:string;hhi_upper:string;omitted_groups:number}|null};groups:{key:string;label:string|null;items:number;incomplete_items:number;unvalued_items:number;amount:string|null;share_percent:string|null;cumulative_percent:string|null;rank:number|null}[];policies:Record<string,string|number>}
export type DependencyPolicy={maximum_top_1_bps:number;maximum_top_3_bps:number}
export type DependencyAssessment={status:'unrated'|'exceeded'|'within';observed:string|null;threshold_bps:number}
export const concentrationDimensions:Readonly<Record<ConcentrationDimension,string>>
export const concentrationMetrics:Readonly<Record<ConcentrationMetric,string>>
export function parseConcentrationScope(q:URLSearchParams,today:string):ConcentrationScope
export function analyzeConcentration(report:Report,scope:ConcentrationScope,currency:string,today:string):Concentration
export function evaluateDependencyPolicy(result:Concentration,policy:DependencyPolicy):{top_1:DependencyAssessment;top_3:DependencyAssessment}
