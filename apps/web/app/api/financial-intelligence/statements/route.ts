import {NextResponse} from 'next/server'
import {supabase} from '../../../../lib/supabase'
import {FinancialReadError} from '../../../../features/financial-intelligence/closed-ledger.mjs'
import {loadApprovedStatements} from '../../../../features/financial-intelligence/historical-statements.mjs'
export const dynamic='force-dynamic'
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const respond=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}})
export async function GET(request:Request){
 const p=new URL(request.url).searchParams,org=p.get('org'),period=p.get('period'),version=p.get('version')
 if(!org||!period||!uuid.test(org)||!uuid.test(period)||(version!==null&&!uuid.test(version))||p.getAll('org').length!==1||p.getAll('period').length!==1||p.getAll('version').length>1)return respond({error:'INVALID_SCOPE'},400)
 try{
  const client=await supabase(),{data:{user},error:authError}=await client.auth.getUser()
  if(authError||!user)return respond({error:'UNAUTHENTICATED'},401)
  const membership=await client.from('memberships').select('organization_id').eq('organization_id',org).eq('user_id',user.id).eq('active',true).in('role',['owner','admin','accountant']).maybeSingle()
  if(membership.error)return respond({error:'SOURCE_UNAVAILABLE'},503)
  if(!membership.data)return respond({error:'FORBIDDEN'},403)
  const result=await loadApprovedStatements(client,org,period,version)
  return result?respond(result):respond({error:'APPROVED_CLASSIFICATION_NOT_FOUND'},404)
 }catch(e){return respond({error:e instanceof FinancialReadError&&e.code==='FORBIDDEN'?'FORBIDDEN':'APPROVED_STATEMENTS_UNAVAILABLE'},e instanceof FinancialReadError&&e.code==='FORBIDDEN'?403:503)}
}
