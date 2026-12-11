import type {LogisticsEfficiency,EfficiencyScope} from './logistics-efficiency.mjs'
export type CommercialStressField='volume_bps'|'sales_price_bps'|'commission_bps'|'goods_cost_bps'|'loss_cost_bps'|'variable_logistics_bps'|'fixed_logistics_bps'
export type CommercialStressAlternative={label:string}&Record<CommercialStressField,number>
export type CommercialStressPolicy={fixed_logistics_share_bps:number;minimum_contribution:string;maximum_logistics_cost:string|null;alternatives:CommercialStressAlternative[]}
export type CommercialStressTotals={weight_kg:string;direct_sales:string;commissions:string;goods_cost:string;loss_cost:string;logistics_cost:string;contribution:string;contribution_per_kg:string|null;logistics_per_kg:string|null;contribution_margin_percent:string|null}
export type CommercialStressBridge=Record<'volume_effect'|'sales_price_effect'|'commission_effect'|'goods_cost_effect'|'loss_cost_effect'|'variable_logistics_effect'|'fixed_logistics_effect',string>
export type CommercialStressCase={key:string;label:string;assumptions:CommercialStressAlternative;totals:CommercialStressTotals;fixed_logistics_cost:string;variable_logistics_cost:string;contribution_change:string;bridge:CommercialStressBridge;feasible:boolean;blockers:string[];groups:{key:string;baseline:CommercialStressTotals;alternative:CommercialStressTotals;contribution_change:string;bridge:CommercialStressBridge}[]}
export type CommercialStressResult={schema_version:1;source:'historical_commercial_volume_price_stress';organization_id:string;currency_code:string;as_of:string;scope:EfficiencyScope;coverage:LogisticsEfficiency['coverage'];policy:CommercialStressPolicy;blockers:string[];policies:Record<string,string|number>;status:'blocked'|'calculated';baseline:CommercialStressTotals|null;cases:CommercialStressCase[];frontier:string[]}
export const commercialStressFields:Readonly<Record<CommercialStressField,string>>
export function validateCommercialStress(input:unknown):CommercialStressPolicy
export function analyzeCommercialStress(source:LogisticsEfficiency,input:CommercialStressPolicy):CommercialStressResult
