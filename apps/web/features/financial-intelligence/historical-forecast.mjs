import {createHash} from 'node:crypto'
import {moneyToMinor,minorToMoney} from './foundation.mjs'
import {FinancialReadError,nextMonth} from './closed-ledger.mjs'
import {loadHistoricalSeries,monthWindow} from './historical-series.mjs'
const check=(ok,code)=>{if(!ok)throw new FinancialReadError(code)}
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const money=moneyToMinor,fmt=minorToMoney,abs=n=>n<0n?-n:n
const rounded=(n,d)=>(n<0n?-1n:1n)*((abs(n)+d/2n)/d)
export const forecastTargets=Object.freeze({
 operating_revenue:'Ingresos operacionales',
 direct_costs:'Costos directos',
 operating_profit:'Resultado operacional',
 net_profit:'Resultado neto'
})
export const forecastModels=Object.freeze({
 naive:'Último mes observado',
 mean3:'Promedio móvil de 3 meses',
 mean6:'Promedio móvil de 6 meses',
 median6:'Mediana de los últimos 6 meses',
 seasonal12:'Mismo mes del año anterior',
 drift:'Tendencia lineal entre extremos',
 linear:'Tendencia por mínimos cuadrados'
})
const modelKeys=Object.keys(forecastModels)
const minTrain=12
export function validateForecastOptions(input){
 check(input&&typeof input==='object'&&!Array.isArray(input)&&Object.keys(input).length===3&&Object.hasOwn(forecastTargets,input.target)&&[18,24,30,36].includes(input.history_months)&&[1,3,6,12].includes(input.horizon),'INVALID_FORECAST_OPTIONS')
 return {target:input.target,history_months:input.history_months,horizon:input.horizon}
}
export function parseForecastOptions(q){
 const one=k=>{const v=q.getAll(k);check(v.length<=1,'INVALID_FORECAST_PARAMETER');return v[0]}
 const target=one('target')??'operating_revenue',history=one('history')??'36',horizon=one('horizon')??'6'
 check(/^\d{1,2}$/.test(history)&&/^\d{1,2}$/.test(horizon),'INVALID_FORECAST_OPTIONS')
 return validateForecastOptions({target,history_months:Number(history),horizon:Number(horizon)})
}
function predict(model,train,steps){
 check(modelKeys.includes(model)&&Array.isArray(train)&&train.length>=minTrain&&Number.isSafeInteger(steps)&&steps>=1&&steps<=12,'INVALID_FORECAST_MODEL')
 const last=train.at(-1),first=train[0]
 if(model==='naive')return Array(steps).fill(last)
 if(model==='mean3'||model==='mean6'){
  const n=model==='mean3'?3:6,value=rounded(train.slice(-n).reduce((a,b)=>a+b,0n),BigInt(n))
  return Array(steps).fill(value)
 }
 if(model==='median6'){
  const six=train.slice(-6).sort((a,b)=>a===b?0:a<b?-1:1)
  return Array(steps).fill(rounded(six[2]+six[3],2n))
 }
 if(model==='seasonal12')return Array.from({length:steps},(_,i)=>train[train.length-12+i%12])
 if(model==='linear'){
  // Exact least squares for t=0,...,n-1. Compute the intercept and slope
  // in one common denominator, then round only the predicted cent value.
  const n=BigInt(train.length),sx=n*(n-1n)/2n,sxx=n*(n-1n)*(2n*n-1n)/6n
  const sy=train.reduce((a,b)=>a+b,0n),sxy=train.reduce((a,v,i)=>a+BigInt(i)*v,0n)
  const d=n*sxx-sx*sx,slope=n*sxy-sx*sy,intercept=sy*sxx-sx*sxy
  check(d>0n,'INVALID_FORECAST_MODEL')
  return Array.from({length:steps},(_,i)=>rounded(intercept+slope*(n+BigInt(i)),d))
 }
 return Array.from({length:steps},(_,i)=>last+rounded((last-first)*BigInt(i+1),BigInt(train.length-1)))
}
function score(errors,actuals){
 check(errors.length===actuals.length&&errors.length>0,'INVALID_FORECAST_SCORE')
 const n=BigInt(errors.length),sumAbs=errors.reduce((s,v)=>s+abs(v),0n),sum=errors.reduce((s,v)=>s+v,0n),denom=actuals.reduce((s,v)=>s+abs(v),0n)
 return {observations:errors.length,absolute_error_sum:fmt(sumAbs),mean_absolute_error:fmt(rounded(sumAbs,n)),mean_signed_error:fmt(rounded(sum,n)),maximum_absolute_error:fmt(errors.reduce((m,v)=>abs(v)>m?abs(v):m,0n)),weighted_absolute_percentage_error:denom===0n?null:fmt(rounded(sumAbs*10000n,denom)),ranking_error:sumAbs}
}
function publicScore(s){const {ranking_error,...rest}=s;return rest}
function evaluateCandidate(model,values,dates,developmentEnd,steps){
 const errors=[],actuals=[],origins=[],byLead=Array.from({length:steps},()=>({errors:[],actuals:[]}))
 for(let origin=minTrain;origin+steps<=developmentEnd;origin++){
  const forecast=predict(model,values.slice(0,origin),steps)
  const rows=forecast.map((v,i)=>{
   const actual=values[origin+i],error=v-actual
   errors.push(error);actuals.push(actual);byLead[i].errors.push(error);byLead[i].actuals.push(actual)
   return {lead:i+1,month_start:dates[origin+i],actual:fmt(actual),forecast:fmt(v),signed_error:fmt(error)}
  })
  origins.push({trained_through:dates[origin-1],rows})
 }
 check(origins.length>=3,'INSUFFICIENT_FORECAST_ORIGINS')
 return {model,score:score(errors,actuals),origins,by_lead:byLead.map((r,i)=>({lead:i+1,...publicScore(score(r.errors,r.actuals))}))}
}
export function buildHistoricalForecast(series,optionsInput){
 const options=validateForecastOptions(optionsInput)
 check(series?.schema_version===1&&uuid.test(series.organization_id),'INVALID_FORECAST_SOURCE')
 const window=monthWindow(series.end_month,options.history_months)
 check(series.start_month===window[0]&&series.month_count===window.length&&Array.isArray(series.months)&&series.months.length===window.length&&series.months.every((r,i)=>r.month_start===window[i]),'FORECAST_SCOPE_MISMATCH')
 const steps=Math.min(options.horizon,6),developmentEnd=window.length-steps,developmentOrigins=developmentEnd-minTrain-steps+1,blockers=[]
 if(developmentOrigins<3)blockers.push('insufficient_development_origins')
 if(series.months.some(r=>r.status!=='approved'||!r.metrics))blockers.push('incomplete_months')
 if(!series.currency_code||!/^[A-Z]{3}$/.test(series.currency_code)||series.months.some(r=>r.status==='approved'&&r.currency_code!==series.currency_code))blockers.push('multiple_or_unavailable_currencies')
 if(!series.comparability||!Array.isArray(series.comparability.changes)||!Array.isArray(series.comparability.blockers)||series.comparability.changes.length||series.comparability.blockers.some(b=>b!=='incomplete_months'))blockers.push('classification_or_continuity_changed')
 if(series.months.some(r=>r.status==='approved'&&(!uuid.test(r.period_id??'')||!uuid.test(r.classification_version_id??'')||!Number.isSafeInteger(r.revision)||r.revision<1)))blockers.push('unverified_source_revision')
 const sources=series.months.map(r=>({month_start:r.month_start,status:r.status,period_id:r.period_id,classification_version_id:r.classification_version_id,revision:r.revision,currency_code:r.currency_code,value:r.status==='approved'&&r.metrics?r.metrics[options.target]:null}))
 const scope={schema_version:1,source:'closed_ledger_temporal_forecast',organization_id:series.organization_id,currency_code:series.currency_code,options,start_month:window[0],end_month:series.end_month,source_months:sources,blockers,design:{minimum_training_months:minTrain,validation_leads:steps,development_origins:Math.max(0,developmentOrigins),holdout_months:steps,development_end_month:window[developmentEnd-1],holdout_start_month:window[developmentEnd]},policies:{model:'seven_deterministic_candidates_single_target_not_joint_financial_statements',selection:'expanding_origin_common_multistep_windows_minimum_exact_total_absolute_error_ties_in_declared_model_order',holdout:'last_validation_leads_excluded_from_candidate_selection_and_training_until_final_refit',validation:'historical_holdout_not_guarantee_of_future_accuracy; overlapping_development_windows_not_independent',extrapolation:'forecasts_beyond_six_months_not_validated_at_same_lead',uncertainty:'candidate_disagreement_range_only_not_calibrated_prediction_interval_or_probability',rounding:'exact_minor_units_half_away_from_zero',missing:'no_imputation_or_silent_discontinuity',official_ledger_writes:0}}
 if(blockers.length)return {...scope,status:'blocked',analysis:null}
 const values=sources.map(r=>money(r.value))
 const candidates=modelKeys.map(model=>evaluateCandidate(model,values,window,developmentEnd,steps))
 const ordered=[...candidates].sort((a,b)=>a.score.ranking_error===b.score.ranking_error?modelKeys.indexOf(a.model)-modelKeys.indexOf(b.model):a.score.ranking_error<b.score.ranking_error?-1:1)
 const chosen=ordered[0],holdoutForecast=predict(chosen.model,values.slice(0,developmentEnd),steps),naiveHoldout=predict('naive',values.slice(0,developmentEnd),steps)
 const holdoutActual=values.slice(developmentEnd)
 const holdout=holdoutForecast.map((v,i)=>({month_start:window[developmentEnd+i],lead:i+1,actual:fmt(holdoutActual[i]),forecast:fmt(v),naive:fmt(naiveHoldout[i]),signed_error:fmt(v-holdoutActual[i])}))
 const selectedScore=score(holdoutForecast.map((v,i)=>v-holdoutActual[i]),holdoutActual),naiveScore=score(naiveHoldout.map((v,i)=>v-holdoutActual[i]),holdoutActual)
 const future=predict(chosen.model,values,options.horizon),naive=predict('naive',values,options.horizon)
 const futureCandidates=modelKeys.map(model=>({model,values:predict(model,values,options.horizon)}))
 let cursor=series.end_month
 const forecast=future.map((v,i)=>{cursor=nextMonth(cursor);const estimates=futureCandidates.map(c=>c.values[i]),low=estimates.reduce((a,b)=>a<b?a:b),high=estimates.reduce((a,b)=>a>b?a:b);return {month_start:cursor,lead:i+1,forecast:fmt(v),naive:fmt(naive[i]),delta_naive:fmt(v-naive[i]),candidate_min:fmt(low),candidate_max:fmt(high),candidate_spread:fmt(high-low),validated_lead:i<steps}})
 const input_sha256=createHash('sha256').update(JSON.stringify({version:1,organization_id:series.organization_id,currency_code:series.currency_code,options,sources}),'utf8').digest('hex')
 return {...scope,status:'calculated',analysis:{input_sha256,selected_model:chosen.model,candidates:ordered.map((r,i)=>({rank:i+1,model:r.model,score:publicScore(r.score),by_lead:r.by_lead,origins:r.origins})),holdout:{rows:holdout,selected_score:publicScore(selectedScore),naive_score:publicScore(naiveScore),comparison:selectedScore.ranking_error<naiveScore.ranking_error?'lower_absolute_error':selectedScore.ranking_error>naiveScore.ranking_error?'higher_absolute_error':'equal_absolute_error'},forecast,forecast_total:fmt(future.reduce((a,b)=>a+b,0n)),naive_total:fmt(naive.reduce((a,b)=>a+b,0n)),candidate_forecasts:futureCandidates.map(c=>({model:c.model,values:c.values.map(fmt),total:fmt(c.values.reduce((a,b)=>a+b,0n))}))}}
}
export async function loadHistoricalForecast(client,org,end,optionsInput,version=null){
 const options=validateForecastOptions(optionsInput)
 check(uuid.test(org)&&(version===null||uuid.test(version)),'INVALID_SCOPE')
 return buildHistoricalForecast(await loadHistoricalSeries(client,org,end,options.history_months,version),options)
}
