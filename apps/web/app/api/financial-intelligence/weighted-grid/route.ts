import {NextResponse} from 'next/server'
import {supabase} from '../../../../lib/supabase'
import {loadWeightedGrid,parseWeightedGridParams} from '../../../../features/financial-intelligence/weighted-grid.mjs'
import {ProjectionError} from '../../../../features/financial-intelligence/projection-ledger.mjs'
import {FinancialReadError} from '../../../../features/financial-intelligence/closed-ledger.mjs'
export const dynamic='force-dynamic'
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const respond=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}})
export async function GET(request:Request){
 const q=new URL(request.url).searchParams,org=q.get('org'),scenario=q.get('scenario'),revision=q.get('revision')
 if(!org||!scenario||!revision||![org,scenario,revision].every(v=>uuid.test(v))||['org','scenario','revision'].some(k=>q.getAll(k).length!==1))return respond({error:'INVALID_SCOPE'},400)
 let input
 try{input=parseWeightedGridParams(q)}catch{return respond({error:'INVALID_WEIGHTED_GRID'},400)}
 try{
  const client=await supabase(),{data:{user},error}=await client.auth.getUser()
  if(error||!user)return respond({error:'UNAUTHENTICATED'},401)
  const m=await client.from('memberships').select('organization_id').eq('organization_id',org).eq('user_id',user.id).eq('active',true).in('role',['owner','admin','accountant']).maybeSingle()
  if(m.error)return respond({error:'SOURCE_UNAVAILABLE'},503)
  if(!m.data)return respond({error:'FORBIDDEN'},403)
  const result=await loadWeightedGrid(client,org,scenario,revision,input)
  return result?respond(result):respond({error:'SCENARIO_REVISION_NOT_FOUND'},404)
 }catch(e){
  const code=e instanceof ProjectionError||e instanceof FinancialReadError?e.code:'ANALYSIS_UNAVAILABLE'
  if(code==='FORBIDDEN')return respond({error:code},403)
  if(['STRESS_GRID_SOURCE_REQUIRED','STRESS_GRID_MANUAL_EVENTS_UNSUPPORTED','STRESS_GRID_SALES_REQUIRED'].includes(code))return respond({error:code},422)
  return respond({error:'WEIGHTED_GRID_UNAVAILABLE'},503)
 }
}
