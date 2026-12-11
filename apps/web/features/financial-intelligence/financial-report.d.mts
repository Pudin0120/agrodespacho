import type {BriefScope,FinancialBrief} from './financial-brief.mjs'
import type {HistoricalSeries} from './historical-series.mjs'
import type {ApprovedStatements} from './historical-statements.mjs'
import type {ScenarioReplay} from './scenario-replay.mjs'
import type {FormalBudgetComparison} from './budget-governance.mjs'
export type ReportScope=BriefScope&{history_months:number;budget_pins:Record<string,string>}
export type ReportColumn={key:string;label:string;unit:'text'|'money'|'percent'|'days'|'multiple'}
export type ReportRow={id:string;values:Record<string,string|null>}
export type ReportSection={id:string;title:string;description:string;columns:ReportColumn[];rows:ReportRow[]}
export type ReportHistorySource={start_month:string;end_month:string;month_count:number;approved_months:number;currency_code:string|null;blockers:string[];changes:unknown[];months:Pick<HistoricalSeries['months'][number],'month_start'|'period_id'|'classification_version_id'|'revision'|'currency_code'|'status'>[]}
export type FinancialReport={schema_version:1;source:'reconciled_financial_management_report';organization_id:string;currency_code:string;sources:{actual:FinancialBrief['actual'];history:ReportHistorySource|null;scenario:FinancialBrief['projected'];budget:FinancialBrief['budgeted']};controls:{reconciliation:'reconciled';account_count:number;voucher_count:string;clearing:ApprovedStatements['control']['clearing'];warnings:ApprovedStatements['control']['warnings'];projection_ready:boolean;projection_blockers:string[]};sections:ReportSection[];brief_fingerprint:string;fingerprint:string;policies:Record<string,string|number>}
export function parseReportScope(q:URLSearchParams):ReportScope
export function buildFinancialReport(statement:ApprovedStatements,options?:{history?:HistoricalSeries|null;replay?:ScenarioReplay|null;budget?:FormalBudgetComparison|null;reserve?:string}):FinancialReport
export function loadFinancialReport(client:unknown,scope:ReportScope):Promise<FinancialReport|null>
