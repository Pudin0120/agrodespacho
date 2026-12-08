import {NextResponse} from 'next/server'
import {supabase} from '../../../../../lib/supabase'
import {boundedJson,BodyLimitError} from '../../../../../lib/bounded-body.mjs'
import {sameOrigin} from '../../../../../lib/request-origin'
import {FinancialReadError} from '../../../../../features/financial-intelligence/closed-ledger.mjs'
import {loadApprovedStatements} from '../../../../../features/financial-intelligence/historical-statements.mjs'
import {ProjectionError} from '../../../../../features/financial-intelligence/projection-ledger.mjs'
import {compileOperatingPlan,type OperatingPlan} from '../../../../../features/financial-intelligence/operating-plan.mjs'
export const runtime='nodejs'
export const dynamic='force-dynamic'
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const valid=(v:unknown):v is string=>typeof v==='string'&&uuid.test(v)
const respond=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}})
export async function POST(request:Request){
 if(!sameOrigin(request))return respond({error:'INVALID_ORIGIN'},403)
 if(!request.headers.get('content-type')?.toLowerCase().startsWith('application/json'))return respond({error:'INVALID_CONTENT_TYPE'},415)
 try{
  const client=await supabase(),{data:{user},error:authError}=await client.auth.getUser()
  if(authError||!user)return respond({error:'UNAUTHENTICATED'},401)
  const body=await boundedJson(request,262144),{period,plan:raw}=body
  if(Object.keys(body).length!==2||!valid(period)||!raw||typeof raw!=='object'||Array.isArray(raw))return respond({error:'INVALID_SCOPE'},400)
  const plan=raw as OperatingPlan,{organization_id:org,classification_version_id:version}=plan
  if(!valid(org)||!valid(version)||!valid(plan.id))return respond({error:'INVALID_SCOPE'},400)
  const membership=await client.from('memberships').select('organization_id').eq('organization_id',org).eq('user_id',user.id).eq('active',true).in('role',['owner','admin','accountant']).maybeSingle()
  if(membership.error)return respond({error:'SOURCE_UNAVAILABLE'},503)
  if(!membership.data)return respond({error:'FORBIDDEN'},403)
  const statement=await loadApprovedStatements(client,org,period,version)
  if(!statement)return respond({error:'APPROVED_CLASSIFICATION_NOT_FOUND'},404)
  return respond(compileOperatingPlan(statement,plan))
 }catch(e){
  if(e instanceof BodyLimitError)return respond({error:'INVALID_BODY'},e.status)
  if(e instanceof ProjectionError)return respond({error:e.code,detail:e.detail},422)
  if(e instanceof FinancialReadError&&e.code==='FORBIDDEN')return respond({error:'FORBIDDEN'},403)
  return respond({error:'OPERATING_PLAN_UNAVAILABLE'},503)
 }
}
