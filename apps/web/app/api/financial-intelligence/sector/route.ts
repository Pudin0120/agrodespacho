import {NextResponse} from 'next/server'
import {supabase} from '../../../../lib/supabase'
import {FinancialReadError} from '../../../../features/financial-intelligence/closed-ledger.mjs'
import {loadSectorComparison} from '../../../../features/financial-intelligence/sector-benchmark.mjs'
export const dynamic='force-dynamic'
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const respond=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}})
export async function GET(request:Request){
 const q=new URL(request.url).searchParams,org=q.get('org'),reference=q.get('reference'),version=q.get('version')
 if(!org||!reference||!uuid.test(org)||!uuid.test(reference)||(version!==null&&!uuid.test(version))||['org','reference','version'].some(k=>q.getAll(k).length>1))return respond({error:'INVALID_SECTOR_SCOPE'},400)
 try{
  const client=await supabase(),{data:{user},error}=await client.auth.getUser()
  if(error||!user)return respond({error:'UNAUTHENTICATED'},401)
  const m=await client.from('memberships').select('organization_id').eq('organization_id',org).eq('user_id',user.id).eq('active',true).in('role',['owner','admin','accountant']).maybeSingle()
  if(m.error)return respond({error:'SOURCE_UNAVAILABLE'},503)
  if(!m.data)return respond({error:'FORBIDDEN'},403)
  const result=await loadSectorComparison(client,org,reference,version)
  return result?respond(result):respond({error:'SECTOR_REFERENCE_NOT_FOUND'},404)
 }catch(e){
  const code=e instanceof FinancialReadError?e.code:'SECTOR_UNAVAILABLE'
  if(code==='FORBIDDEN')return respond({error:code},403)
  if(code==='SECTOR_REFERENCE_NOT_APPROVED')return respond({error:code},409)
  if(['PINNED_PERIOD_NOT_FOUND','PINNED_CLASSIFICATION_NOT_FOUND','APPROVED_VERSION_SCOPE_MISMATCH'].includes(code))return respond({error:'APPROVED_CLASSIFICATION_NOT_FOUND'},404)
  return respond({error:'SECTOR_UNAVAILABLE'},503)
 }
}
