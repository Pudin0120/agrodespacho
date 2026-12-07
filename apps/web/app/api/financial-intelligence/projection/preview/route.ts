import {NextResponse} from 'next/server'
import {supabase} from '../../../../../lib/supabase'
import {boundedJson,BodyLimitError} from '../../../../../lib/bounded-body.mjs'
import {sameOrigin} from '../../../../../lib/request-origin'
import {FinancialReadError} from '../../../../../features/financial-intelligence/closed-ledger.mjs'
import {loadApprovedStatements} from '../../../../../features/financial-intelligence/historical-statements.mjs'
import {ProjectionError,runProjectionLedger} from '../../../../../features/financial-intelligence/projection-ledger.mjs'
export const runtime='nodejs'
export const dynamic='force-dynamic'
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const valid=(v:unknown):v is string=>typeof v==='string'&&uuid.test(v)
const respond=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}})
export async function POST(request:Request){
 if(!sameOrigin(request))return respond({error:'INVALID_ORIGIN'},403)
 if(!request.headers.get('content-type')?.toLowerCase().startsWith('application/json'))return respond({error:'INVALID_CONTENT_TYPE'},415)
 try{
  const client=await supabase(),{data:{user},error:authError}=await client.auth.getUser()
  if(authError||!user)return respond({error:'UNAUTHENTICATED'},401)
  const body=await boundedJson(request,524288),{org:rawOrg,period:rawPeriod,version:rawVersion,scenario_id:rawScenario,months,events}=body
  if(Object.keys(body).length!==6||!valid(rawOrg)||!valid(rawPeriod)||!valid(rawVersion)||!valid(rawScenario)||typeof months!=='number'||!Number.isSafeInteger(months)||months<1||months>36||!Array.isArray(events)||events.length>2000)return respond({error:'INVALID_SCENARIO'},400)
  const org=rawOrg.toLowerCase(),period=rawPeriod.toLowerCase(),version=rawVersion.toLowerCase(),scenario_id=rawScenario.toLowerCase()
  const m=await client.from('memberships').select('organization_id').eq('organization_id',org).eq('user_id',user.id).eq('active',true).in('role',['owner','admin','accountant']).maybeSingle()
  if(m.error)return respond({error:'SOURCE_UNAVAILABLE'},503)
  if(!m.data)return respond({error:'FORBIDDEN'},403)
  const statement=await loadApprovedStatements(client,org,period,version)
  if(!statement)return respond({error:'APPROVED_CLASSIFICATION_NOT_FOUND'},404)
  if(!statement.projection.ready)return respond({error:'APPROVED_PROJECTION_BASE_REQUIRED',blockers:statement.projection.blockers},422)
  return respond(runProjectionLedger(statement,{id:scenario_id,organization_id:org,classification_version_id:version,months,events}))
 }catch(e){
  if(e instanceof BodyLimitError)return respond({error:'INVALID_BODY'},e.status)
  if(e instanceof ProjectionError)return respond({error:e.code,detail:e.detail},422)
  if(e instanceof FinancialReadError&&e.code==='FORBIDDEN')return respond({error:'FORBIDDEN'},403)
  return respond({error:'PROJECTION_UNAVAILABLE'},503)
 }
}
