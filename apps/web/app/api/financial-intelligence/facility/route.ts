import {NextResponse} from 'next/server'
import {supabase} from '../../../../lib/supabase'
import {loadLiquidityFacility,loadLiquidityFacilitySizing,parseFacilityParams} from '../../../../features/financial-intelligence/liquidity-facility.mjs'
import {ProjectionError} from '../../../../features/financial-intelligence/projection-ledger.mjs'
import {FinancialReadError} from '../../../../features/financial-intelligence/closed-ledger.mjs'
export const dynamic='force-dynamic'
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const respond=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}})
export async function GET(request:Request){
 const q=new URL(request.url).searchParams,org=q.get('org'),scenario=q.get('scenario'),revision=q.get('revision')
 if(!org||!scenario||!revision||![org,scenario,revision].every(x=>uuid.test(x))||['org','scenario','revision'].some(k=>q.getAll(k).length!==1))return respond({error:'INVALID_SCOPE'},400)
 const size=q.getAll('size')
 if(size.length>1||size.length===1&&size[0]!=='1')return respond({error:'INVALID_FACILITY_MODE'},400)
 let policy
 try{policy=parseFacilityParams(q)}catch{return respond({error:'INVALID_FACILITY_INPUT'},400)}
 try{
  const client=await supabase(),{data:{user},error}=await client.auth.getUser()
  if(error||!user)return respond({error:'UNAUTHENTICATED'},401)
  const m=await client.from('memberships').select('organization_id').eq('organization_id',org).eq('user_id',user.id).eq('active',true).in('role',['owner','admin','accountant']).maybeSingle()
  if(m.error)return respond({error:'SOURCE_UNAVAILABLE'},503)
  if(!m.data)return respond({error:'FORBIDDEN'},403)
  const result=await (size.length?loadLiquidityFacilitySizing(client,org,scenario,revision,policy):loadLiquidityFacility(client,org,scenario,revision,policy))
  return result?respond(result):respond({error:'SCENARIO_REVISION_NOT_FOUND'},404)
 }catch(e){
  if((e instanceof ProjectionError||e instanceof FinancialReadError)&&e.code==='FORBIDDEN')return respond({error:'FORBIDDEN'},403)
  return respond({error:'FACILITY_SIMULATION_UNAVAILABLE'},503)
 }
}
