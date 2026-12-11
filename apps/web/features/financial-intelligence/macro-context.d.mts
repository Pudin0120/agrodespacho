export type ContextKey='inflation'|'exchange_rate'|'household_consumption'|'agricultural_growth'|'gdp_growth'|'lending_rate'
export type ContextCount=5|10|15|20
export type ContextDefinition={code:string;label:string;unit:'percent'|'cop_per_usd';change:'percentage_points'|'relative_percent';detail:string}
export type ContextObservation={year:number;value:number|null;status:'reported'|'not_reported'|'missing_response_year'|'source_unavailable'}
export type ContextSeries=Omit<ContextDefinition,'change'>&{key:ContextKey;status:'available'|'no_observations'|'source_unavailable';dataset_updated_on:string|null;source_url:string;metadata_url:string;observations:ContextObservation[];latest:ContextObservation|null;previous:ContextObservation|null;change:number|null}
export type MacroContext={schema_version:1;source:'world_bank_world_development_indicators';country:'COL';start_year:number;end_year:number;requested_years:ContextCount;retrieved_at:string;status:'available'|'partial'|'unavailable';series:ContextSeries[];policies:Record<string,string|number>}
export const macroContextCatalog:Readonly<Record<ContextKey,ContextDefinition>>
export function contextWindow(end:number,count:ContextCount):number[]
export function worldBankIndicatorUrl(key:ContextKey,end:number,count:ContextCount):string
export function normalizeWorldBankIndicator(key:ContextKey,payload:unknown,end:number,count:ContextCount):ContextSeries
export function loadMacroContext(end:number,count:ContextCount,options?:{fetcher?:typeof fetch;now?:Date}):Promise<MacroContext>
