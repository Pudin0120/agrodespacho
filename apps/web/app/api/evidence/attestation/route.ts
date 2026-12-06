import {createHash} from 'node:crypto'
import {supabase} from '../../../../lib/supabase'
export const runtime='nodejs'
export const dynamic='force-dynamic'
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}
const fail=(status:number)=>new Response(null,{status,headers})
export async function GET(request:Request){
 try{
  const params=new URL(request.url).searchParams,id=params.get('id')??'',org=params.get('org')??''
  if(!uuid.test(id)||!uuid.test(org))return fail(400)
  const client=await supabase(),{data:{user},error:authError}=await client.auth.getUser()
  if(authError||!user)return fail(401)
  const {data,error}=await client.from('document_attestation_status').select('canonical_payload,signed_sha256,envelope_integrity').eq('organization_id',org).eq('id',id).eq('status','signed').maybeSingle()
  if(error||!data)return fail(404)
  if(!data.envelope_integrity||typeof data.canonical_payload!=='string'||typeof data.signed_sha256!=='string'||createHash('sha256').update(data.canonical_payload,'utf8').digest('hex')!==data.signed_sha256)return fail(409)
  return new Response(JSON.stringify({schema_version:1,method:'authenticated_mfa_attestation',fiscal_or_certified_signature:false,payload_sha256:data.signed_sha256,canonical_payload:data.canonical_payload}),{headers:{...headers,'Content-Type':'application/json; charset=utf-8','Content-Disposition':'attachment; filename="attestation-'+id+'.json"'}})
 }catch{return fail(503)}
}
