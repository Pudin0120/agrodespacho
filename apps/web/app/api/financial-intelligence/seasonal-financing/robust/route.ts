import {NextResponse} from 'next/server'
import {supabase} from '../../../../../lib/supabase'
import {parseRevisionRefs} from '../../../../../features/financial-intelligence/scenario-comparison.mjs'
import {parseSeasonalParams} from '../../../../../features/financial-intelligence/seasonal-financing.mjs'
import {loadRobustSeasonalFinancing} from '../../../../../features/financial-intelligence/robust-seasonal-financing.mjs'
import {FinancialReadError} from '../../../../../features/financial-intelligence/closed-ledger.mjs'
import {ProjectionError} from '../../../../../features/financial-intelligence/projection-ledger.mjs'
export const dynamic='force-dynamic'
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const respond=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}})
export async function GET(request:Request){
 const q=new URL(request.url).searchParams,org=q.get('org')
 if(!org||!uuid.test(org)||q.getAll('org').length!==1)return respond({error:'INVALID_SEASONAL_SCOPE'},400)
 let refs,policy
 try{refs=parseRevisionRefs(q.getAll('ref'));policy=parseSeasonalParams(q)}catch{return respond({error:'INVALID_ROBUST_FINANCING_INPUT'},400)}
 try{
  const client=await supabase(),{data:{user},error}=await client.auth.getUser()
  if(error||!user)return respond({error:'UNAUTHENTICATED'},401)
  const member=await client.from('memberships').select('organization_id').eq('organization_id',org).eq('user_id',user.id).eq('active',true).in('role',['owner','admin','accountant']).maybeSingle()
  if(member.error)return respond({error:'SOURCE_UNAVAILABLE'},503)
  if(!member.data)return respond({error:'FORBIDDEN'},403)
  return respond(await loadRobustSeasonalFinancing(client,org,refs,policy))
 }catch(e){
  const code=e instanceof ProjectionError||e instanceof FinancialReadError?e.code:'ROBUST_FINANCING_UNAVAILABLE'
  if(code==='FORBIDDEN')return respond({error:code},403)
  if(code==='COMPARISON_REVISION_NOT_FOUND')return respond({error:code},404)
  if(['COMPARISON_SCOPE_MISMATCH','COMPARISON_OPENING_MISMATCH','SEASONAL_DRAW_OUTSIDE_HORIZON','INVALID_LOAN_HORIZON'].includes(code))return respond({error:code},422)
  return respond({error:'ROBUST_FINANCING_UNAVAILABLE'},503)
 }
}
