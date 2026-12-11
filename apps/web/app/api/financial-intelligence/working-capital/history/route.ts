import {NextResponse} from 'next/server'
import {supabase} from '../../../../../lib/supabase'
import {parseCapitalHistoryScope,loadCapitalHistory} from '../../../../../features/financial-intelligence/working-capital-history.mjs'
import {FinancialReadError} from '../../../../../features/financial-intelligence/closed-ledger.mjs'
export const dynamic='force-dynamic'
const respond=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}})
export async function GET(request:Request){
 let scope
 try{scope=parseCapitalHistoryScope(new URL(request.url).searchParams)}catch{return respond({error:'INVALID_CAPITAL_HISTORY_SCOPE'},400)}
 try{
  const client=await supabase(),{data:{user},error}=await client.auth.getUser()
  if(error||!user)return respond({error:'UNAUTHENTICATED'},401)
  const member=await client.from('memberships').select('organization_id').eq('organization_id',scope.org).eq('user_id',user.id).eq('active',true).in('role',['owner','admin','accountant']).maybeSingle()
  if(member.error)return respond({error:'SOURCE_UNAVAILABLE'},503)
  if(!member.data)return respond({error:'FORBIDDEN'},403)
  return respond(await loadCapitalHistory(client,scope))
 }catch(e){
  const code=e instanceof FinancialReadError?e.code:'CAPITAL_HISTORY_UNAVAILABLE'
  if(code==='FORBIDDEN')return respond({error:code},403)
  if(['PINNED_PERIOD_NOT_FOUND','PINNED_CLASSIFICATION_NOT_FOUND'].includes(code))return respond({error:code},404)
  return respond({error:'CAPITAL_HISTORY_UNAVAILABLE'},503)
 }
}
