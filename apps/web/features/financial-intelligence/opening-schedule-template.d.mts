import type {PositionExposure} from './position-exposure.mjs'
import type {DriverDraft} from './operating-plan-editor.mjs'
export type OpeningScheduleBucket='trade_receivables'|'producer_payables'|'transport_payables'
export type OpeningScheduleDate={date:string;amount:string}
export type OpeningScheduleSource={schema_version:1;source:'current_positions_as_opening_settlement_hypotheses';organization_id:string;currency_code:string;as_of:string;opening_month:string;blockers:string[];excluded_unmapped_positions:number;groups:{kind:string;bucket:OpeningScheduleBucket;opening_balance:string;positions:number;current_balance:string;postopening_excluded:string;undated_excluded:string;dated_candidate:string;dates:OpeningScheduleDate[]}[];policies:Record<string,string|number>}
export type OpeningScheduleWindow={from:string;to:string}
export type OpeningSchedulePreview={bucket:OpeningScheduleBucket;as_of:string;opening_balance:string;amount:string;after_horizon:string;outside_supported_dates:string;unselected_dates:string;window:OpeningScheduleWindow|null;remaining_opening_balance:string;existing_rows:number;rows:OpeningScheduleDate[];blockers:string[]}
export const openingScheduleMap:Readonly<Record<string,OpeningScheduleBucket>>
export function prepareOpeningSchedule(source:PositionExposure,org:string,currency:string,opening:string,balances:Record<string,string>):OpeningScheduleSource
export function previewOpeningSchedule(source:OpeningScheduleSource,bucket:OpeningScheduleBucket,end:string,drafts:DriverDraft[],window?:OpeningScheduleWindow|null):OpeningSchedulePreview
export function buildOpeningScheduleDrafts(source:OpeningScheduleSource,bucket:OpeningScheduleBucket,end:string,drafts:DriverDraft[],ids:string[],window?:OpeningScheduleWindow|null):DriverDraft[]
