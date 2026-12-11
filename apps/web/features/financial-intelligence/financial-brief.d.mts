import type {ApprovedStatements} from './historical-statements.mjs'
import type {ScenarioReplay} from './scenario-replay.mjs'
import type {FormalBudgetComparison} from './budget-governance.mjs'
import type {BudgetComparison} from './budget-comparison.mjs'
export type BriefScope={org:string;period:string;version:string|null;scenario:string|null;revision:string|null;budget:string|null;reserve:string}
export type BriefFact={label:string;value:string|null;unit:'money'|'count'|'date'|'text'}
export type BriefFinding={key:string;scope:'actual'|'scenario'|'budget';status:'attention'|'unavailable'|'observed';title:string;detail:string;action:'treasury'|'liquidity'|'statements'|'scenarios'|'scenario_liquidity'|'budgets';facts:BriefFact[]}
export type FinancialBrief={schema_version:1;source:'deterministic_financial_decision_brief';organization_id:string;currency_code:string;actual:{period_id:string;month_start:string;classification_version_id:string;classification_revision:number;currency_code:string};projected:{scenario_id:string;revision_id:string;revision:number;title:string;input_sha256:string;start_month:string;end_month_exclusive:string;status:string;reserve:string;minimum_cash:string;maximum_funding_gap:string;closing_cash:string;total_net_profit:string;months:{month_start:string;closing_cash:string;minimum_cash:string;funding_gap:string;reserve_gap:string}[]}|null;budgeted:{id:string;title:string;status:string;scenario_id:string;scenario_revision_id:string;input_sha256:string;start_month:string;end_month_exclusive:string;coverage:BudgetComparison['coverage'];actual_sources:Pick<BudgetComparison['months'][number],'month_start'|'period_id'|'classification_version_id'|'status'>[]}|null;findings:BriefFinding[];counts:{attention:number;unavailable:number;observed:number};fingerprint:string;policies:Record<string,string|number>}
export function parseBriefScope(q:URLSearchParams):BriefScope
export function buildFinancialBrief(statement:ApprovedStatements,options?:{replay?:ScenarioReplay|null;budget?:FormalBudgetComparison|null;reserve?:string}):FinancialBrief
export function loadFinancialBrief(client:unknown,scope:BriefScope):Promise<FinancialBrief|null>
