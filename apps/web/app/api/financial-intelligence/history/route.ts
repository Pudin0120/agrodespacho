import {NextResponse} from 'next/server'
import {supabase} from '../../../../lib/supabase'
import {FinancialReadError} from '../../../../features/financial-intelligence/closed-ledger.mjs'
import {loadHistoricalSeries,monthWindow} from '../../../../features/financial-intelligence/historical-series.mjs'
export const dynamic='force-dynamic'
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const respond=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}})
export async function GET(request:Request){
 const p=new URL(request.url).searchParams,org=p.get('org'),end=p.get('end'),version=p.get('version'),countText=p.get('months')??'12',count=Number(countText)
 if(!org||!uuid.test(org)||!end||(version!==null&&!uuid.test(version))||!/^\d{1,2}$/.test(countText)||['org','end','version','months'].some(k=>p.getAll(k).length>1))return respond({error:'INVALID_SCOPE'},400)
 try{monthWindow(end,count)}catch{return respond({error:'INVALID_HISTORY_WINDOW'},400)}
 try{
  const client=await supabase(),{data:{user},error:authError}=await client.auth.getUser()
  if(authError||!user)return respond({error:'UNAUTHENTICATED'},401)
  const m=await client.from('memberships').select('organization_id').eq('organization_id',org).eq('user_id',user.id).eq('active',true).in('role',['owner','admin','accountant']).maybeSingle()
  if(m.error)return respond({error:'SOURCE_UNAVAILABLE'},503)
  if(!m.data)return respond({error:'FORBIDDEN'},403)
  return respond(await loadHistoricalSeries(client,org,end,count,version))
 }catch(e){
  const code=e instanceof FinancialReadError?e.code:'HISTORY_UNAVAILABLE'
  if(code==='FORBIDDEN')return respond({error:code},403)
  if(['PINNED_PERIOD_NOT_FOUND','PINNED_CLASSIFICATION_NOT_FOUND','APPROVED_VERSION_SCOPE_MISMATCH'].includes(code))return respond({error:'APPROVED_CLASSIFICATION_NOT_FOUND'},404)
  return respond({error:'HISTORY_UNAVAILABLE'},503)
 }
}
