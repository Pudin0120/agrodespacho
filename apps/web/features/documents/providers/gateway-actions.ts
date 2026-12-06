'use server'
import {supabase} from '../../../lib/supabase'
import {gatewayReadiness,probeGateway,type GatewayProbe,type GatewayProfile} from '../../../lib/fiscal-gateway'

type Result={ok:true;probe:GatewayProbe}|{ok:false;message:string}
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export async function checkFiscalGateway(org:string,id:string,revision:number):Promise<Result>{
 if(typeof org!=='string'||typeof id!=='string'||!uuid.test(org)||!uuid.test(id)||!Number.isSafeInteger(revision)||revision<1||revision>2147483647)return{ok:false,message:'Solicitud inválida.'}
 try{
  const client=await supabase(),{data:{user},error:authError}=await client.auth.getUser()
  if(authError||!user)return{ok:false,message:'Sesión no válida.'}
  const {data:member,error:memberError}=await client.from('memberships').select('role').eq('organization_id',org).eq('user_id',user.id).eq('active',true).maybeSingle()
  if(memberError||!member||!['owner','admin'].includes(member.role))return{ok:false,message:'Acceso no autorizado.'}
  const {data:profile,error}=await client.from('fiscal_provider_profiles').select('id,organization_id,revision,environment,adapter_key,status').eq('organization_id',org).eq('id',id).eq('revision',revision).maybeSingle()
  if(error||!profile)return{ok:false,message:'Perfil no disponible. Actualiza la página.'}
  if(gatewayReadiness(profile as GatewayProfile)!=='configured')return{ok:false,message:'La configuración segura del servidor no está disponible para esta revisión.'}
  const {data:claim,error:claimError}=await client.rpc('fiscal_gateway_probe_claim',{org,provider:id,expected_revision:revision})
  if(claimError||!claim)return{ok:false,message:claimError?.message==='gateway probe cooldown'?'Espera al menos 30 segundos entre comprobaciones de esta empresa.':'No se autorizó la comprobación.'}
  return{ok:true,probe:await probeGateway(profile as GatewayProfile)}
 }catch{return{ok:false,message:'No se pudo confirmar la comprobación.'}}
}
