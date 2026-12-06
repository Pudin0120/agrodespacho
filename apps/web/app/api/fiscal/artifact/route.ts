import {createClient} from '@supabase/supabase-js'
import {supabase} from '../../../../lib/supabase'
import {factusReadiness,retrieveFactusArtifact,type FactusArtifactKind} from '../../../../lib/factus-sandbox'
import type {GatewayProfile} from '../../../../lib/fiscal-gateway'
export const runtime='nodejs'
export const dynamic='force-dynamic'
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const headers={'Cache-Control':'private, no-store, max-age=0','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'; sandbox"}
const fail=(message:string,status:number)=>new Response(message,{status,headers:{...headers,'Content-Type':'text/plain; charset=utf-8'}})
export async function GET(request:Request){
 const url=new URL(request.url),org=url.searchParams.get('org')??'',id=url.searchParams.get('invoice')??'',kind=url.searchParams.get('kind') as FactusArtifactKind
 if(request.headers.get('sec-fetch-site')!=='same-origin')return fail('Descarga desde el panel de proveedores.',403)
 if(!uuid.test(org)||!uuid.test(id)||!['pdf','xml','attached_xml'].includes(kind))return fail('Solicitud inválida.',400)
 try{
  const client=await supabase(),{data:{user},error:authError}=await client.auth.getUser()
  if(authError||!user)return fail('Sesión no válida.',401)
  const {data:member,error:memberError}=await client.from('memberships').select('role').eq('organization_id',org).eq('user_id',user.id).eq('active',true).maybeSingle()
  if(memberError||!member||!['owner','admin','accountant'].includes(member.role))return fail('No autorizado.',403)
  const {data:invoice,error:invoiceError}=await client.from('factus_sandbox_invoices').select('id,provider_id,provider_revision,reference_code,remote_number,cufe').eq('organization_id',org).eq('id',id).eq('status','validated').maybeSingle()
  if(invoiceError||!invoice||!invoice.remote_number||!invoice.cufe)return fail('Factura de prueba no disponible.',404)
  const {data:profile,error:profileError}=await client.from('fiscal_provider_profiles').select('id,organization_id,revision,environment,adapter_key,status').eq('organization_id',org).eq('id',invoice.provider_id).eq('revision',invoice.provider_revision).maybeSingle()
  const secret=process.env.SUPABASE_FISCAL_SERVER_KEY,endpoint=process.env.NEXT_PUBLIC_SUPABASE_URL
  if(profileError||!profile||factusReadiness(profile as GatewayProfile)!=='configured'||!secret||!endpoint)return fail('Configuración privada no disponible.',503)
  const server=createClient(endpoint,secret,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}})
  const {data:claim,error:claimError}=await client.rpc('factus_artifact_claim',{org,invoice_key:id,kind})
  if(claimError||typeof claim!=='string'||!uuid.test(claim))return fail('Descarga no autorizada o límite alcanzado.',409)
  const result=await retrieveFactusArtifact(profile as GatewayProfile,{reference_code:invoice.reference_code,remote_number:invoice.remote_number,cufe:invoice.cufe},kind)
  // Recheck membership and immutable source after network I/O, before releasing bytes.
  const {data:stillMember,error:recheckError}=await client.from('memberships').select('role').eq('organization_id',org).eq('user_id',user.id).eq('active',true).maybeSingle()
  const allowed=!recheckError&&!!stillMember&&['owner','admin','accountant'].includes(stillMember.role)
  const delivered=result.ok&&allowed
  const {error:finishError}=await server.rpc('factus_artifact_finish',{org,download_id:claim,actor:user.id,outcome:delivered?'retrieved':result.ok?'failed':result.state,size_bytes:delivered&&result.ok?result.bytes.length:null,digest_value:delivered&&result.ok?result.digest:null})
  if(finishError)return fail('No se confirmó el registro de recuperación.',503)
  if(!allowed)return fail('Acceso revocado.',403)
  if(!result.ok)return fail('No se pudo verificar el archivo del sandbox.',502)
  const bytes=new Uint8Array(result.bytes)
  const filename='SANDBOX-'+id+'-'+kind+(kind==='pdf'?'.pdf':'.xml')
  return new Response(bytes,{status:200,headers:{...headers,'Content-Type':'application/octet-stream','Content-Length':String(bytes.length),'Content-Disposition':'attachment; filename="'+filename+'"','X-Artifact-SHA256':result.digest}})
 }catch{return fail('No se pudo confirmar la recuperación.',503)}
}
