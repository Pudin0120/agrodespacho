import {NextResponse} from 'next/server'
import {supabase} from '../../../../../lib/supabase'
import {loadBudgetOutlook,parseOutlookParams} from '../../../../../features/financial-intelligence/budget-outlook.mjs'
import {parseActualPins} from '../../../../../features/financial-intelligence/budget-comparison.mjs'
import {FinancialReadError} from '../../../../../features/financial-intelligence/closed-ledger.mjs'
import {ProjectionError} from '../../../../../features/financial-intelligence/projection-ledger.mjs'
export const dynamic='force-dynamic'
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const respond=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}})
export async function GET(request:Request){
 const q=new URL(request.url).searchParams,org=q.get('org'),budget=q.get('budget')
 if(!org||!budget||!uuid.test(org)||!uuid.test(budget)||q.getAll('org').length!==1||q.getAll('budget').length!==1)return respond({error:'INVALID_OUTLOOK_SCOPE'},400)
 let policy,pins
 try{policy=parseOutlookParams(q);pins=parseActualPins(q.getAll('actual'))}catch{return respond({error:'INVALID_OUTLOOK_INPUT'},400)}
 try{
  const client=await supabase(),{data:{user},error}=await client.auth.getUser()
  if(error||!user)return respond({error:'UNAUTHENTICATED'},401)
  const m=await client.from('memberships').select('organization_id').eq('organization_id',org).eq('user_id',user.id).eq('active',true).in('role',['owner','admin','accountant']).maybeSingle()
  if(m.error)return respond({error:'SOURCE_UNAVAILABLE'},503)
  if(!m.data)return respond({error:'FORBIDDEN'},403)
  const result=await loadBudgetOutlook(client,org,budget,policy,pins)
  return result?respond(result):respond({error:'BUDGET_NOT_FOUND'},404)
 }catch(e){
  const code=e instanceof ProjectionError||e instanceof FinancialReadError?e.code:'OUTLOOK_UNAVAILABLE'
  if(code==='FORBIDDEN')return respond({error:code},403)
  if(['BUDGET_NOT_APPROVED','OUTLOOK_SCOPE_MISMATCH','PINNED_ACTUAL_NOT_FOUND'].includes(code))return respond({error:code},422)
  return respond({error:'OUTLOOK_UNAVAILABLE'},503)
 }
}
