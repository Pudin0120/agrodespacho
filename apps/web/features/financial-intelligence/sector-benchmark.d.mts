import type {HistoricalSeries} from './historical-series.mjs'
export type SectorMetricKey='direct_margin'|'operating_margin'|'net_margin'|'liabilities_to_assets'
export type SectorSize='micro'|'small'|'medium'|'large'|'all'
export type SectorMetric={key:SectorMetricKey;median:string;p25:string|null;p75:string|null;sample_count:number}
export type SectorReference={id:string;organization_id:string;reference_year:number;country_code:'CO';ciiu_code:string;company_size:SectorSize;geography:string;cohort_definition:string;publisher:string;publication_title:string;source_url:string;source_locator:string;publication_date:string;methodology:string;metrics:SectorMetric[];proposed_by:string;proposed_at:string;status:'pending'|'approved'|'rejected'|'withdrawn';decided_by:string|null;decided_at:string|null;decision_note:string|null}
export type SectorComparisonRow=SectorMetric&{label:string;company:string|null;delta_median_pp:string|null;position:'unavailable'|'median_only'|'below_p25'|'above_p75'|'within_quartiles';reason:string|null}
export type SectorComparison={schema_version:1;source:'reviewed_external_sector_comparison';organization_id:string;reference:SectorReference;status:'blocked'|'comparable';blockers:string[];source_months:Pick<HistoricalSeries['months'][number],'month_start'|'status'|'period_id'|'classification_version_id'|'revision'|'currency_code'>[];rows:SectorComparisonRow[]|null;policies:Record<string,string|number>}
export const sectorMetrics:Readonly<Record<SectorMetricKey,{label:string;definition:string}>>
export const sectorSizes:Readonly<Record<SectorSize,string>>
export function validateSectorMetrics(rows:unknown):SectorMetric[]
export function validateSectorReference(row:unknown,org:string):SectorReference
export function readSectorReference(client:unknown,org:string,reference:string):Promise<SectorReference|null>
export function compareSectorReference(series:HistoricalSeries,reference:SectorReference):SectorComparison
export function loadSectorComparison(client:unknown,org:string,referenceId:string,version?:string|null):Promise<SectorComparison|null>
