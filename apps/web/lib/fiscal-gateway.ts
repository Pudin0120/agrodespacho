import 'server-only'
import {randomUUID} from 'node:crypto'

export type GatewayProfile={id:string;organization_id:string;revision:number;environment:string;adapter_key:string;status:string}
type Binding={organization_id:string;profile_id:string;revision:number;environment:'sandbox';adapter_key:'gateway-contract-v1'}
export type GatewayReadiness='unsupported_adapter'|'profile_not_reviewed'|'production_disabled'|'not_configured'|'invalid_configuration'|'credentials_missing'|'configured'
export type GatewayProbe={state:'reachable'|'not_configured'|'authentication_failed'|'rate_limited'|'remote_unavailable'|'contract_mismatch'|'unexpected_response'|'uncertain';elapsed_ms:number}
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const MAX_BINDINGS=500,MAX_RESPONSE=8192,MAX_TIMEOUT=10000
type Resolved={state:'configured';origin:string;token:string}|{state:Exclude<GatewayReadiness,'configured'>}
function resolve(profile:GatewayProfile):Resolved{
 if(profile.adapter_key!=='gateway-contract-v1')return{state:'unsupported_adapter'}
 if(profile.status!=='reviewed')return{state:'profile_not_reviewed'}
 if(profile.environment!=='sandbox')return{state:'production_disabled'}
 if(!uuid.test(profile.id)||!uuid.test(profile.organization_id)||!Number.isSafeInteger(profile.revision)||profile.revision<1)return{state:'invalid_configuration'}
 const raw=process.env.AGRODESPACHO_FISCAL_GATEWAY_BINDINGS,origin=process.env.AGRODESPACHO_FISCAL_GATEWAY_ORIGIN
 if(!raw||!origin)return{state:'not_configured'}
 try{
  if(raw.length>200000)return{state:'invalid_configuration'}
  const url=new URL(origin)
  if(url.protocol!=='https:'||url.username||url.password||url.pathname!=='/'||url.search||url.hash||url.port||url.origin!==origin||!/^([a-z0-9-]+\.)+[a-z]{2,63}$/i.test(url.hostname)||/\.(local|localhost|internal|test|invalid|example)$/i.test(url.hostname))return{state:'invalid_configuration'}
  const data:unknown=JSON.parse(raw)
  if(!Array.isArray(data)||data.length>MAX_BINDINGS||data.some(b=>!b||typeof b!=='object'||!uuid.test(b.organization_id)||!uuid.test(b.profile_id)||!Number.isSafeInteger(b.revision)||b.revision<1||b.environment!=='sandbox'||b.adapter_key!=='gateway-contract-v1'))return{state:'invalid_configuration'}
  const matches=(data as Binding[]).filter(b=>b.organization_id.toLowerCase()===profile.organization_id.toLowerCase()&&b.profile_id.toLowerCase()===profile.id.toLowerCase())
  if(!matches.length)return{state:'not_configured'}
  if(matches.length!==1)return{state:'invalid_configuration'}
  if(matches[0].revision!==profile.revision)return{state:'not_configured'}
  const key='AGRODESPACHO_FISCAL_TOKEN_'+profile.id.replaceAll('-','').toUpperCase()+'_V'+profile.revision
  const token=process.env[key]
  if(!token)return{state:'credentials_missing'}
  if(token.length<16||token.length>4096||/[^\x21-\x7e]/.test(token))return{state:'invalid_configuration'}
  return{state:'configured',origin:url.origin,token}
 }catch{return{state:'invalid_configuration'}}
}
export function gatewayReadiness(profile:GatewayProfile):GatewayReadiness{return resolve(profile).state}
async function limitedJson(response:Response):Promise<unknown>{
 const length=response.headers.get('content-length')
 if(length!==null&&(!/^\d+$/.test(length)||Number(length)>MAX_RESPONSE))throw Error('response size')
 if(!/^application\/json(?:\s*;|$)/i.test(response.headers.get('content-type')??''))throw Error('content type')
 if(!response.body)throw Error('empty response')
 const reader=response.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true})
 let size=0,body=''
 try{
  for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>MAX_RESPONSE)throw Error('response size');body+=decoder.decode(value,{stream:true})}
  body+=decoder.decode()
 }finally{await reader.cancel().catch(()=>{});reader.releaseLock()}
 return JSON.parse(body)
}
export async function probeGateway(profile:GatewayProfile):Promise<GatewayProbe>{
 const start=Date.now(),finish=(state:GatewayProbe['state']):GatewayProbe=>({state,elapsed_ms:Math.max(0,Date.now()-start)})
 const binding=resolve(profile)
 if(binding.state!=='configured')return finish('not_configured')
 const nonce=randomUUID(),controller=new AbortController(),timer=setTimeout(()=>controller.abort(),MAX_TIMEOUT)
 try{
  const response=await fetch(new URL('/v1/health',binding.origin),{method:'POST',headers:{authorization:'Bearer '+binding.token,'content-type':'application/json',accept:'application/json'},body:JSON.stringify({contract_version:1,nonce,purpose:'connectivity_only'}),redirect:'error',cache:'no-store',signal:controller.signal})
  if(response.status===401||response.status===403){await response.body?.cancel().catch(()=>{});return finish('authentication_failed')}
  if(response.status===429){await response.body?.cancel().catch(()=>{});return finish('rate_limited')}
  if(response.status>=500){await response.body?.cancel().catch(()=>{});return finish('remote_unavailable')}
  if(response.status!==200){await response.body?.cancel().catch(()=>{});return finish('unexpected_response')}
  let parsed:unknown
  try{parsed=await limitedJson(response)}catch{return finish(controller.signal.aborted?'uncertain':'contract_mismatch')}
  if(!parsed||typeof parsed!=='object'||Array.isArray(parsed))return finish('contract_mismatch')
  const body=parsed as Record<string,unknown>
  if(body.contract_version!==1||body.nonce!==nonce||body.status!=='ok')return finish('contract_mismatch')
  return finish('reachable')
 }catch{return finish('uncertain')}
 finally{clearTimeout(timer)}
}
