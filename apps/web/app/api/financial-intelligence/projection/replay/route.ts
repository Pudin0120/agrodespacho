import {NextResponse} from 'next/server'
import {supabase} from '../../../../../lib/supabase'
import {replayScenarioRevision} from '../../../../../features/financial-intelligence/scenario-replay.mjs'
import {ProjectionError} from '../../../../../features/financial-intelligence/projection-ledger.mjs'
export const runtime='nodejs'
export const dynamic='force-dynamic'
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const respond=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}})
export async function GET(request:Request){
 const p=new URL(request.url).searchParams,rawOrg=p.get('org'),rawScenario=p.get('scenario'),rawRevision=p.get('revision')
 if(!rawOrg||!uuid.test(rawOrg)||!rawScenario||!uuid.test(rawScenario)||(rawRevision!==null&&!uuid.test(rawRevision))||['org','scenario','revision'].some(k=>p.getAll(k).length>1))return respond({error:'INVALID_SCOPE'},400)
 const org=rawOrg.toLowerCase(),scenario=rawScenario.toLowerCase(),revision=rawRevision?.toLowerCase()??null
 try{
  const client=await supabase(),{data:{user},error:authError}=await client.auth.getUser()
  if(authError||!user)return respond({error:'UNAUTHENTICATED'},401)
  const m=await client.from('memberships').select('organization_id').eq('organization_id',org).eq('user_id',user.id).eq('active',true).in('role',['owner','admin','accountant']).maybeSingle()
  if(m.error)return respond({error:'SOURCE_UNAVAILABLE'},503)
  if(!m.data)return respond({error:'FORBIDDEN'},403)
  const result=await replayScenarioRevision(client,org,scenario,revision)
  return result?respond(result):respond({error:'SCENARIO_REVISION_NOT_FOUND'},404)
 }catch(e){
  if(e instanceof ProjectionError&&e.code==='FORBIDDEN')return respond({error:'FORBIDDEN'},403)
  if(e instanceof ProjectionError&&e.code==='SCENARIO_ENGINE_UNSUPPORTED')return respond({error:e.code},409)
  return respond({error:'SCENARIO_REPLAY_UNAVAILABLE'},503)
 }
}
