import {NextResponse} from 'next/server'
import {supabase} from '../../../../lib/supabase'
import {FinancialReadError} from '../../../../features/financial-intelligence/closed-ledger.mjs'
import {monthWindow} from '../../../../features/financial-intelligence/historical-series.mjs'
import {loadHistoricalForecast,parseForecastOptions} from '../../../../features/financial-intelligence/historical-forecast.mjs'
export const dynamic='force-dynamic'
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const respond=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}})
export async function GET(request:Request){
 const q=new URL(request.url).searchParams,org=q.get('org'),end=q.get('end'),version=q.get('version')
 if(!org||!end||!uuid.test(org)||(version!==null&&!uuid.test(version))||['org','end','version'].some(k=>q.getAll(k).length>1))return respond({error:'INVALID_FORECAST_SCOPE'},400)
 let options
 try{options=parseForecastOptions(q);monthWindow(end,options.history_months)}catch{return respond({error:'INVALID_FORECAST_OPTIONS'},400)}
 try{
  const client=await supabase(),{data:{user},error}=await client.auth.getUser()
  if(error||!user)return respond({error:'UNAUTHENTICATED'},401)
  const m=await client.from('memberships').select('organization_id').eq('organization_id',org).eq('user_id',user.id).eq('active',true).in('role',['owner','admin','accountant']).maybeSingle()
  if(m.error)return respond({error:'SOURCE_UNAVAILABLE'},503)
  if(!m.data)return respond({error:'FORBIDDEN'},403)
  return respond(await loadHistoricalForecast(client,org,end,options,version))
 }catch(e){
  const code=e instanceof FinancialReadError?e.code:'FORECAST_UNAVAILABLE'
  if(code==='FORBIDDEN')return respond({error:code},403)
  if(['PINNED_PERIOD_NOT_FOUND','PINNED_CLASSIFICATION_NOT_FOUND','APPROVED_VERSION_SCOPE_MISMATCH'].includes(code))return respond({error:'APPROVED_CLASSIFICATION_NOT_FOUND'},404)
  return respond({error:'FORECAST_UNAVAILABLE'},503)
 }
}
