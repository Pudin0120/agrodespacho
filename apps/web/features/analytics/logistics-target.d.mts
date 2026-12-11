import type {LogisticsEfficiency,EfficiencyScope} from './logistics-efficiency.mjs'
export type LogisticsTargetRow={key:string;observed:string|null;status:'unrated'|'exceeded'|'within';reason:string|null}
export type LogisticsTargetResult={schema_version:1;source:'local_logistics_cost_target';organization_id:string;scope:EfficiencyScope;as_of:string;currency_code:string;maximum_cost_per_kg:string;summary:LogisticsTargetRow;groups:LogisticsTargetRow[];policy:string}
export function evaluateLogisticsTarget(result:LogisticsEfficiency,policy:{maximum_cost_per_kg:string}):LogisticsTargetResult
