import type {ScenarioReplay} from './scenario-replay.mjs'
import type {RevisionRef} from './scenario-comparison.mjs'
import type {SalesEconomicsRow} from './source-economics.mjs'
export type VarianceStatus='matched'|'added'|'removed'|'structural'|'unattributed'
export type VariancePeriod={reference_operating_profit:string;alternative_operating_profit:string;reference_net_profit:string;alternative_net_profit:string;direct_contribution_delta:string;operating_profit_delta:string;net_profit_delta:string;effects:Record<string,string>;reconciled:true}
export type VariancePin={scenario_id:string;revision_id:string;revision:number;title:string;input_sha256:string}
export type OperatingVariance={schema_version:1;source:'reconciled_operating_variance_attribution';organization_id:string;classification_version_id:string;currency_code:string;start_month:string;end_month_exclusive:string;reference:VariancePin;alternative:VariancePin;coverage:Record<VarianceStatus,number>;summary:VariancePeriod;months:(VariancePeriod&{month_start:string})[];rows:{source_id:string;status:VarianceStatus;reason:string|null;reference:SalesEconomicsRow|null;alternative:SalesEconomicsRow|null;effects:Record<string,string>;direct_contribution_delta:string;sales_delta:string;direct_cost_delta:string;tax_delta:string;collections_in_horizon_delta:string;collections_after_horizon_delta:string}[];collection_delta:Record<string,string>;policies:Record<string,string|number>}
export const varianceLabels:Readonly<Record<string,string>>
export function analyzeOperatingVariance(org:string,replays:ScenarioReplay[]):OperatingVariance
export function loadOperatingVariance(client:unknown,org:string,refs:RevisionRef[]):Promise<OperatingVariance>
