// Public macroeconomic context only. No organization ID, user data or financial
// inputs are transmitted to the external source.
const catalog=Object.freeze({
 inflation:{code:'FP.CPI.TOTL.ZG',label:'Inflación de precios al consumidor',unit:'percent',change:'percentage_points',detail:'Variación anual del IPC nacional, no inflación específica de insumos agrícolas.'},
 exchange_rate:{code:'PA.NUS.FCRF',label:'Tipo de cambio oficial promedio',unit:'cop_per_usd',change:'relative_percent',detail:'Promedio anual COP/USD; no equivale a la TRM del día ni a una tasa contractual.'},
 household_consumption:{code:'NE.CON.PRVT.KD.ZG',label:'Consumo real de hogares e ISFLSH',unit:'percent',change:'percentage_points',detail:'Crecimiento anual agregado, no demanda específica de papa.'},
 agricultural_growth:{code:'NV.AGR.TOTL.KD.ZG',label:'Valor agregado real agropecuario',unit:'percent',change:'percentage_points',detail:'Crecimiento anual de agricultura, silvicultura y pesca, no volumen de comercialización.'},
 gdp_growth:{code:'NY.GDP.MKTP.KD.ZG',label:'Crecimiento del PIB real',unit:'percent',change:'percentage_points',detail:'Crecimiento anual de la economía nacional.'},
 lending_rate:{code:'FR.INR.LEND',label:'Tasa activa de referencia estadística',unit:'percent',change:'percentage_points',detail:'Tasa de préstamos reportada al Banco Mundial; no es una oferta de financiación ni la tasa de política monetaria.'}
})
export const macroContextCatalog=catalog
const validYear=y=>Number.isSafeInteger(y)&&y>=1960&&y<=2100
function validDate(value){
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return false
 const d=new Date(value+'T00:00:00Z')
 return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===value
}
const check=(ok,code)=>{if(!ok)throw Error(code)}
export function contextWindow(end,count){
 check(validYear(end)&&[5,10,15,20].includes(count)&&end-count+1>=1960,'INVALID_CONTEXT_WINDOW')
 return Array.from({length:count},(_,i)=>end-count+1+i)
}
export function worldBankIndicatorUrl(key,end,count){
 const years=contextWindow(end,count)
 check(Object.hasOwn(catalog,key),'INVALID_CONTEXT_INDICATOR')
 const url=new URL('https://api.worldbank.org/v2/country/COL/indicator/'+catalog[key].code)
 url.search=new URLSearchParams({format:'json',source:'2',date:years[0]+':'+end,per_page:'100',page:'1'}).toString()
 return url.toString()
}
function numberOrNull(value,key){
 if(value===null)return null
 check(typeof value==='number'&&Number.isFinite(value)&&Math.abs(value)<=1e9&&(key!=='exchange_rate'||value>0),'INVALID_CONTEXT_OBSERVATION')
 return value
}
const observed=(row)=>row.value!==null
export function normalizeWorldBankIndicator(key,payload,end,count){
 const years=contextWindow(end,count),definition=catalog[key]
 check(Object.hasOwn(catalog,key)&&Array.isArray(payload)&&payload.length===2,'INVALID_CONTEXT_PAYLOAD')
 const [meta,rows]=payload
 check(meta&&Number(meta.page)===1&&Number(meta.pages)<=1&&Number.isSafeInteger(Number(meta.total))&&Number(meta.total)>=0&&String(meta.sourceid)==='2','INVALID_CONTEXT_METADATA')
 check((rows===null&&Number(meta.total)===0)||(Array.isArray(rows)&&rows.length===Number(meta.total)&&rows.length<=years.length),'INCOMPLETE_CONTEXT_PAYLOAD')
 const map=new Map()
 for(const row of rows??[]){
  const year=Number(row.date)
  check(row.countryiso3code==='COL'&&row.indicator?.id===definition.code&&typeof row.date==='string'&&/^\d{4}$/.test(row.date)&&years.includes(year)&&!map.has(year),'CONTEXT_SCOPE_MISMATCH')
  map.set(year,numberOrNull(row.value,key))
 }
 const observations=years.map(year=>({year,value:map.get(year)??null,status:map.has(year)?map.get(year)===null?'not_reported':'reported':'missing_response_year'}))
 const latest=[...observations].reverse().find(observed)??null
 const previous=latest?observations.find(o=>o.year===latest.year-1&&observed(o))??null:null
 const change=latest&&previous?definition.change==='relative_percent'?(latest.value/previous.value-1)*100:latest.value-previous.value:null
 return {key,...definition,status:latest?'available':'no_observations',dataset_updated_on:validDate(meta.lastupdated)?meta.lastupdated:null,source_url:worldBankIndicatorUrl(key,end,count),metadata_url:'https://data.worldbank.org/indicator/'+definition.code+'?locations=CO',observations,latest,previous,change:change!==null&&Number.isFinite(change)?change:null}
}
async function readBoundedJson(response){
 check(response.ok,'CONTEXT_HTTP_ERROR')
 const declared=response.headers.get('content-length')
 if(declared!==null)check(Number(declared)<=262144,'CONTEXT_BODY_LIMIT')
 check(response.body,'CONTEXT_BODY_MISSING')
 const reader=response.body.getReader(),parts=[];let length=0
 try{for(;;){const r=await reader.read();if(r.done)break;length+=r.value.byteLength;check(length<=262144,'CONTEXT_BODY_LIMIT');parts.push(r.value)}}finally{try{await reader.cancel()}catch{}reader.releaseLock()}
 const bytes=new Uint8Array(length);let offset=0
 for(const p of parts){bytes.set(p,offset);offset+=p.byteLength}
 return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes))
}
export async function loadMacroContext(end,count,{fetcher=fetch,now=new Date()}={}){
 const years=contextWindow(end,count)
 check(now instanceof Date&&Number.isFinite(now.getTime())&&end<now.getUTCFullYear(),'INVALID_CONTEXT_WINDOW')
 const series=await Promise.all(Object.keys(catalog).map(async key=>{
  try{
   const response=await fetcher(worldBankIndicatorUrl(key,end,count),{headers:{accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(8000),next:{revalidate:21600}})
   return normalizeWorldBankIndicator(key,await readBoundedJson(response),end,count)
  }catch{return {key,...catalog[key],status:'source_unavailable',dataset_updated_on:null,source_url:worldBankIndicatorUrl(key,end,count),metadata_url:'https://data.worldbank.org/indicator/'+catalog[key].code+'?locations=CO',observations:years.map(year=>({year,value:null,status:'source_unavailable'})),latest:null,previous:null,change:null}}
 }))
 return {schema_version:1,source:'world_bank_world_development_indicators',country:'COL',start_year:years[0],end_year:end,requested_years:count,retrieved_at:now.toISOString(),status:series.every(s=>s.status==='available')?'available':series.some(s=>s.status==='available')?'partial':'unavailable',series,policies:{period:'complete_calendar_years_only; no_forecasts_or_daily_data',revision:'historical_values_may_be_revised; dataset_update_date_is_not_observation_publication_date',missing:'never_imputed; year_over_year_change_requires_adjacent_year',privacy:'fixed_public_country_indicator_requests_no_tenant_data',mapping:'context_only_no_automatic_transmission_to_enterprise_assumptions',official_ledger_writes:0}}
}
