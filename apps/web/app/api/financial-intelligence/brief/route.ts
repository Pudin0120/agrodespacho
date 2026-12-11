import {NextResponse} from 'next/server'
import {supabase} from '../../../../lib/supabase'
import {FinancialReadError} from '../../../../features/financial-intelligence/closed-ledger.mjs'
import {ProjectionError} from '../../../../features/financial-intelligence/projection-ledger.mjs'
import {loadFinancialBrief,parseBriefScope} from '../../../../features/financial-intelligence/financial-brief.mjs'
export const dynamic='force-dynamic'
const respond=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}})
export async function GET(request:Request){
 let scope
 try{scope=parseBriefScope(new URL(request.url).searchParams)}catch{return respond({error:'INVALID_BRIEF_SCOPE'},400)}
 try{
  const client=await supabase(),{data:{user},error}=await client.auth.getUser()
  if(error||!user)return respond({error:'UNAUTHENTICATED'},401)
  const member=await client.from('memberships').select('organization_id').eq('organization_id',scope.org).eq('user_id',user.id).eq('active',true).in('role',['owner','admin','accountant']).maybeSingle()
  if(member.error)return respond({error:'SOURCE_UNAVAILABLE'},503)
  if(!member.data)return respond({error:'FORBIDDEN'},403)
  const result=await loadFinancialBrief(client,scope)
  return result?respond(result):respond({error:'BRIEF_APPROVED_SOURCE_REQUIRED'},404)
 }catch(e){
  const code=e instanceof FinancialReadError||e instanceof ProjectionError?e.code:'BRIEF_UNAVAILABLE'
  if(code==='FORBIDDEN')return respond({error:code},403)
  if(['BRIEF_SCENARIO_NOT_FOUND','BRIEF_BUDGET_NOT_FOUND','PINNED_CLASSIFICATION_NOT_FOUND','PINNED_PERIOD_NOT_FOUND'].includes(code))return respond({error:code},404)
  if(['BRIEF_SCENARIO_SCOPE_MISMATCH','BRIEF_BUDGET_SCOPE_MISMATCH','APPROVED_VERSION_SCOPE_MISMATCH'].includes(code))return respond({error:code},422)
  return respond({error:'BRIEF_UNAVAILABLE'},503)
 }
}
