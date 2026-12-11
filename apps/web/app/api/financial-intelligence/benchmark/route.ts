import {NextResponse} from 'next/server'
import {supabase} from '../../../../lib/supabase'
import {FinancialReadError} from '../../../../features/financial-intelligence/closed-ledger.mjs'
import {loadHistoricalBenchmark,validateBenchmarkWindow,type BenchmarkMonths,type BenchmarkComparison} from '../../../../features/financial-intelligence/historical-benchmark.mjs'
export const dynamic='force-dynamic'
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const respond=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}})
export async function GET(request:Request){
 const q=new URL(request.url).searchParams,org=q.get('org'),end=q.get('end'),version=q.get('version'),m=q.get('months')??'3',c=q.get('comparison')??'previous'
 if(!org||!uuid.test(org)||!end||(version!==null&&!uuid.test(version))||!['1','3','6','12'].includes(m)||!['previous','prior_year'].includes(c)||['org','end','version','months','comparison'].some(k=>q.getAll(k).length>1))return respond({error:'INVALID_BENCHMARK_SCOPE'},400)
 const months=Number(m) as BenchmarkMonths,comparison=c as BenchmarkComparison
 try{validateBenchmarkWindow(end,months,comparison)}catch{return respond({error:'INVALID_BENCHMARK_WINDOW'},400)}
 try{
  const client=await supabase(),{data:{user},error}=await client.auth.getUser()
  if(error||!user)return respond({error:'UNAUTHENTICATED'},401)
  const membership=await client.from('memberships').select('organization_id').eq('organization_id',org).eq('user_id',user.id).eq('active',true).in('role',['owner','admin','accountant']).maybeSingle()
  if(membership.error)return respond({error:'SOURCE_UNAVAILABLE'},503)
  if(!membership.data)return respond({error:'FORBIDDEN'},403)
  return respond(await loadHistoricalBenchmark(client,org,end,months,comparison,version))
 }catch(e){
  const code=e instanceof FinancialReadError?e.code:'BENCHMARK_UNAVAILABLE'
  if(code==='FORBIDDEN')return respond({error:code},403)
  if(['PINNED_PERIOD_NOT_FOUND','PINNED_CLASSIFICATION_NOT_FOUND','APPROVED_VERSION_SCOPE_MISMATCH'].includes(code))return respond({error:'APPROVED_CLASSIFICATION_NOT_FOUND'},404)
  return respond({error:'BENCHMARK_UNAVAILABLE'},503)
 }
}
