import {NextResponse} from 'next/server'
import {supabase} from '../../../../lib/supabase'
import {loadScenarioInvestment,parseInvestmentParams} from '../../../../features/financial-intelligence/investment-analysis.mjs'
import {parseRevisionRefs} from '../../../../features/financial-intelligence/scenario-comparison.mjs'
import {ProjectionError} from '../../../../features/financial-intelligence/projection-ledger.mjs'
import {FinancialReadError} from '../../../../features/financial-intelligence/closed-ledger.mjs'
export const dynamic='force-dynamic'
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const respond=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}})
export async function GET(request:Request){
 const q=new URL(request.url).searchParams,org=q.get('org')
 if(!org||!uuid.test(org)||q.getAll('org').length!==1)return respond({error:'INVALID_SCOPE'},400)
 let refs,options
 try{refs=parseRevisionRefs(q.getAll('ref'));if(refs.length!==2)return respond({error:'INVESTMENT_TWO_REVISIONS_REQUIRED'},400);options=parseInvestmentParams(q)}catch{return respond({error:'INVALID_INVESTMENT_INPUT'},400)}
 try{
  const client=await supabase(),{data:{user},error}=await client.auth.getUser()
  if(error||!user)return respond({error:'UNAUTHENTICATED'},401)
  const m=await client.from('memberships').select('organization_id').eq('organization_id',org).eq('user_id',user.id).eq('active',true).in('role',['owner','admin','accountant']).maybeSingle()
  if(m.error)return respond({error:'SOURCE_UNAVAILABLE'},503)
  if(!m.data)return respond({error:'FORBIDDEN'},403)
  return respond(await loadScenarioInvestment(client,org,refs,options))
 }catch(e){
  const code=e instanceof ProjectionError||e instanceof FinancialReadError?e.code:'INVESTMENT_UNAVAILABLE'
  if(code==='FORBIDDEN')return respond({error:code},403)
  if(code==='COMPARISON_REVISION_NOT_FOUND')return respond({error:code},404)
  if(['COMPARISON_SCOPE_MISMATCH','COMPARISON_OPENING_MISMATCH'].includes(code))return respond({error:code},422)
  return respond({error:'INVESTMENT_UNAVAILABLE'},503)
 }
}
