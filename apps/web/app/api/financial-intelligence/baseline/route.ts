import {NextResponse} from 'next/server'
import {supabase} from '../../../../lib/supabase'
import {FinancialReadError,loadClosedBaseline} from '../../../../features/financial-intelligence/closed-ledger.mjs'

export const dynamic='force-dynamic'
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
function response(body:unknown,status=200){return NextResponse.json(body,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}})}
export async function GET(request:Request){
 const params=new URL(request.url).searchParams,org=params.get('org'),period=params.get('period')
 if(!org||!period||!uuid.test(org)||!uuid.test(period)||params.getAll('org').length!==1||params.getAll('period').length!==1)return response({error:'INVALID_SCOPE'},400)
 try{
  const client=await supabase(),{data:{user},error:authError}=await client.auth.getUser()
  if(authError||!user)return response({error:'UNAUTHENTICATED'},401)
  const membership=await client.from('memberships').select('organization_id').eq('organization_id',org).eq('user_id',user.id).eq('active',true).in('role',['owner','admin','accountant']).maybeSingle()
  if(membership.error)return response({error:'SOURCE_UNAVAILABLE'},503)
  if(!membership.data)return response({error:'FORBIDDEN'},403)
  const result=await loadClosedBaseline(client,org,period)
  if(!result)return response({error:'CLOSED_BASELINE_NOT_FOUND'},404)
  return response(result)
 }catch(e){
  if(e instanceof FinancialReadError&&e.code==='SOURCE_LIMIT_EXCEEDED')return response({error:'BASELINE_REQUIRES_BATCH_PROCESSING'},422)
  return response({error:'BASELINE_UNAVAILABLE'},503)
 }
}
