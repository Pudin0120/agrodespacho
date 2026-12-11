import {NextResponse} from 'next/server'
import {supabase} from '../../../../lib/supabase'
import {FinancialReadError} from '../../../../features/financial-intelligence/closed-ledger.mjs'
import {ProjectionError} from '../../../../features/financial-intelligence/projection-ledger.mjs'
import {loadFinancialReport,parseReportScope} from '../../../../features/financial-intelligence/financial-report.mjs'
import {serializeFinancialReportCsv} from '../../../../features/financial-intelligence/financial-report-export.mjs'
export const dynamic='force-dynamic'
const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}
const respond=(body:unknown,status=200)=>NextResponse.json(body,{status,headers})
export async function GET(request:Request){
 const q=new URL(request.url).searchParams,format=q.get('format')??'json'
 if(q.getAll('format').length>1||!['json','csv'].includes(format))return respond({error:'INVALID_REPORT_FORMAT'},400)
 let scope
 try{scope=parseReportScope(q)}catch{return respond({error:'INVALID_REPORT_SCOPE'},400)}
 try{
  const client=await supabase(),{data:{user},error}=await client.auth.getUser()
  if(error||!user)return respond({error:'UNAUTHENTICATED'},401)
  const m=await client.from('memberships').select('organization_id').eq('organization_id',scope.org).eq('user_id',user.id).eq('active',true).in('role',['owner','admin','accountant']).maybeSingle()
  if(m.error)return respond({error:'SOURCE_UNAVAILABLE'},503)
  if(!m.data)return respond({error:'FORBIDDEN'},403)
  const report=await loadFinancialReport(client,scope)
  if(!report)return respond({error:'REPORT_APPROVED_SOURCE_REQUIRED'},404)
  const name='agrodespacho-fi360-'+report.sources.actual.month_start+'-'+report.fingerprint.slice(0,12)
  if(format==='csv')return new Response(serializeFinancialReportCsv(report),{headers:{...headers,'Content-Type':'text/csv; charset=utf-8','Content-Disposition':'attachment; filename="'+name+'.csv"'}})
  return new Response(JSON.stringify(report),{headers:{...headers,'Content-Type':'application/json; charset=utf-8','Content-Disposition':'attachment; filename="'+name+'.json"'}})
 }catch(e){
  const code=e instanceof FinancialReadError||e instanceof ProjectionError?e.code:'REPORT_UNAVAILABLE'
  if(code==='FORBIDDEN')return respond({error:code},403)
  if(['BRIEF_SCENARIO_NOT_FOUND','BRIEF_BUDGET_NOT_FOUND','PINNED_PERIOD_NOT_FOUND','PINNED_CLASSIFICATION_NOT_FOUND'].includes(code))return respond({error:code},404)
  if(['BRIEF_SCENARIO_SCOPE_MISMATCH','BRIEF_BUDGET_SCOPE_MISMATCH','REPORT_HISTORY_SCOPE_MISMATCH','APPROVED_VERSION_SCOPE_MISMATCH','INVALID_ACTUAL_PINS'].includes(code))return respond({error:code},422)
  return respond({error:'REPORT_UNAVAILABLE'},503)
 }
}
