import {NextResponse} from 'next/server'
import {supabase} from '../../../../../lib/supabase'
import {parseEfficiencyScope,loadLogisticsEvidence,filterLogisticsEvidence,type LogisticsEvidenceFilter} from '../../../../../features/analytics/logistics-efficiency.mjs'
export const dynamic='force-dynamic'
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i
const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}
const respond=(body:unknown,status=200)=>NextResponse.json(body,{status,headers})
export async function GET(request:Request){
 const q=new URL(request.url).searchParams,org=q.get('org')
 if(!org||!uuid.test(org)||['org','from','to','dimension','reason','group','month','dispatch','eligibility'].some(k=>q.getAll(k).length>1))return respond({error:'INVALID_EVIDENCE_SCOPE'},400)
 try{
  const client=await supabase(),{data:{user},error}=await client.auth.getUser()
  if(error||!user)return respond({error:'UNAUTHENTICATED'},401)
  const member=await client.from('memberships').select('organization_id').eq('organization_id',org).eq('user_id',user.id).eq('active',true).in('role',['owner','admin','accountant']).maybeSingle()
  if(member.error)return respond({error:'SOURCE_UNAVAILABLE'},503)
  if(!member.data)return respond({error:'FORBIDDEN'},403)
  const company=await client.from('organizations').select('timezone,currency_code').eq('id',org).single()
  if(company.error||!company.data)return respond({error:'SOURCE_UNAVAILABLE'},503)
  const parts=new Intl.DateTimeFormat('en-CA',{timeZone:company.data.timezone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()),today=['year','month','day'].map(k=>parts.find(v=>v.type===k)?.value).join('-')
  let scope
  try{scope=parseEfficiencyScope(q,today)}catch{return respond({error:'INVALID_EVIDENCE_SCOPE'},400)}
  const filter={reason:q.get('reason')??'flagged',group:q.get('group')??'',month:q.get('month')??'',dispatch:q.get('dispatch')??'',eligibility:q.get('eligibility')??'all'} as LogisticsEvidenceFilter
  const source=await loadLogisticsEvidence(client,org,scope,company.data.currency_code,today)
  if(source.status!=='calculated')return respond({error:'EVIDENCE_WINDOW_TOO_LARGE',total_rows:source.total_rows},422)
  let rows
  try{rows=filterLogisticsEvidence(source,filter)}catch{return respond({error:'INVALID_EVIDENCE_FILTER'},400)}
  const payload={...source,filter,matching_rows:rows.length,rows,policies:{...source.policies,summary_scope:'entire_requested_interval; rows_are_filtered_subset'}}
  return NextResponse.json(payload,{headers:{...headers,'Content-Disposition':'attachment; filename="agrodespacho-evidencia-'+scope.to+'.json"'}})
 }catch{return respond({error:'EVIDENCE_SOURCE_UNAVAILABLE'},503)}
}
