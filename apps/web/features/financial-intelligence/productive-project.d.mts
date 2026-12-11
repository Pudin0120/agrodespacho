export type ProjectYear={year:number;revenue:string;cash_eligible_operating_cost:string;cash_taxes:string;replacement_capex:string;closing_working_capital:string}
export type ProjectStress={revenue_bps:number;cost_bps:number;capex_bps:number;salvage_bps:number}
export type ProjectPolicy={title:string;currency_code:string;price_basis:'nominal'|'real';annual_discount_bps:number;initial_capex:string;initial_working_capital:string;terminal_salvage_net:string;working_capital_recovery_bps:number;years:ProjectYear[];stress:ProjectStress;rates_bps:number[]}
export type ProjectRecovery={first_period:number|null;sustained_period:number|null}
export type ProjectIRR={status:'undefined'|'outside_supported_range'|'exact'|'bracketed';lower_bps:number|null;upper_bps:number|null;reason:string|null}
export type ProjectPeriod={year:number;revenue:string;cost:string;taxes:string;capex:string;opening_working_capital:string;closing_working_capital:string;working_capital_change:string;working_capital_release:string;working_capital_unrecovered:string;terminal_salvage:string;cash_flow:string;discounted_cash_flow:string;cumulative_cash_flow:string;cumulative_discounted_cash_flow:string}
export type ProjectSign='negative'|'positive'|'zero'
export type ProjectValuation={summary:{net_present_value:string;npv_sign:ProjectSign;annual_equivalent_value:string;net_nominal_cash:string;maximum_cumulative_cash_deficit:string;total_capex:string;total_revenue:string;total_operating_cost:string;total_cash_taxes:string;unrecovered_working_capital:string;present_inflows:string;present_outflows:string;net_flow_value_ratio:string|null;annual_irr:ProjectIRR;nominal_recovery:ProjectRecovery;discounted_recovery:ProjectRecovery;maximum_value_neutral_initial_capex:string|null};periods:ProjectPeriod[]}
export type ProductiveProject={schema_version:1;source:'explicit_long_horizon_productive_project';policy:ProjectPolicy;base:ProjectValuation;stressed:ProjectValuation;stress_delta_npv:string;rate_sensitivity:{annual_discount_bps:number;base_npv:string;stressed_npv:string;delta:string;base_sign:ProjectSign;stressed_sign:ProjectSign}[];revenue_break_even:{status:'found'|'outside_tested_range';minimum_revenue_multiplier_bps:number|null;maximum_tested_multiplier_bps:number};policies:Record<string,string|number>}
export const projectFields:Readonly<Record<Exclude<keyof ProjectYear,'year'>,string>>
export const projectStressFields:Readonly<Record<keyof ProjectStress,string>>
export function defaultProjectPolicy(currency?:string):ProjectPolicy
export function validateProjectPolicy(input:unknown):ProjectPolicy
export function evaluateProductiveProject(input:ProjectPolicy):ProductiveProject

export type ProjectComparisonLimits={maximum_initial_funding:string|null;maximum_annual_deficit:string|null;require_stressed_nonnegative:boolean}
export type ProjectComparisonRow={id:string;title:string;base_npv:string;base_npv_sign:ProjectSign;stressed_npv:string;stressed_npv_sign:ProjectSign;base_initial_funding:string;stressed_initial_funding:string;base_annual_deficit:string;stressed_annual_deficit:string;maximum_initial_funding:string;maximum_annual_deficit:string;feasible:boolean;blockers:string[];base_rank:number;stressed_rank:number;dominated_by:string[]|null}
export type ProductiveProjectComparison={schema_version:1;source:'explicit_mutually_exclusive_productive_project_comparison';currency_code:string;price_basis:'nominal'|'real';annual_discount_bps:number;horizon_years:number;limits:ProjectComparisonLimits;projects:ProjectPolicy[];rows:ProjectComparisonRow[];best_base_ids:string[];best_stressed_ids:string[];efficient_ids:string[];policies:Record<string,string|number>}
export function compareProductiveProjects(inputs:ProjectPolicy[],limits:ProjectComparisonLimits):ProductiveProjectComparison
