'use server'
import {supabase} from '../../../lib/supabase'
import {createClient} from '@supabase/supabase-js'
import {revalidatePath} from 'next/cache'
import {checkFactus,factusReadiness,type FactusCheck} from '../../../lib/factus-sandbox'
import type {GatewayProfile} from '../../../lib/fiscal-gateway'
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
type Result={ok:true;check:FactusCheck;id:string}|{ok:false;message:string}
export async function runFactusCheck(org:string,id:string,revision:number):Promise<Result>{
 if(typeof org!=='string'||typeof id!=='string'||!uuid.test(org)||!uuid.test(id)||!Number.isInteger(revision)||revision<1||revision>2147483647)return {ok:false,message:'Solicitud inválida.'}
 try{
  const client=await supabase(),{data:{user},error:authError}=await client.auth.getUser()
  if(authError||!user)return {ok:false,message:'Sesión no válida.'}
  const {data:member,error:memberError}=await client.from('memberships').select('role').eq('organization_id',org).eq('user_id',user.id).eq('active',true).maybeSingle()
  if(memberError||!member||!['owner','admin'].includes(member.role))return {ok:false,message:'Acceso no autorizado.'}
  const {data:profile,error}=await client.from('fiscal_provider_profiles').select('id,organization_id,revision,environment,adapter_key,status').eq('organization_id',org).eq('id',id).eq('revision',revision).maybeSingle()
  if(error||!profile||factusReadiness(profile as GatewayProfile)!=='configured')return {ok:false,message:'Perfil de pruebas o credenciales privadas no disponibles.'}
  const secret=process.env.SUPABASE_FISCAL_SERVER_KEY,url=process.env.NEXT_PUBLIC_SUPABASE_URL
  if(!secret||!url)return {ok:false,message:'Registro de resultados de servidor no configurado.'}
  const verifier=createClient(url,secret,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}})
  const {data:claim,error:claimError}=await client.rpc('factus_check_claim',{org,provider:id,expected_revision:revision})
  if(claimError||typeof claim!=='string'||!uuid.test(claim))return {ok:false,message:claimError?.message==='factus check cooldown'?'Espera un minuto entre comprobaciones.':'No se autorizó la comprobación.'}
  const check=await checkFactus(profile as GatewayProfile)
  const {error:finishError}=await verifier.rpc('factus_check_finish',{org,check_id:claim,actor:user.id,outcome:check.state,status_code:check.http_status,ranges:check.range_count,eligible:check.eligible_count,digest_value:check.response_sha256})
  if(finishError)return {ok:false,message:'No se confirmó el registro del resultado. Consulta el historial; no se emitió ningún documento.'}
  try{revalidatePath('/finance/documents/providers')}catch{}
  return {ok:true,check,id:claim}
 }catch{return {ok:false,message:'Resultado no confirmado. Consulta el historial.'}}
}
