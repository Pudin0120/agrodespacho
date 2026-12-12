import {createClient} from '@supabase/supabase-js'
import {supabase} from '../../../../lib/supabase'
import {sameOrigin} from '../../../../lib/request-origin'
export const runtime='nodejs'
export const dynamic='force-dynamic'
const headers={'Cache-Control':'private, no-store, max-age=0','X-Content-Type-Options':'nosniff'}
const reply=(data:unknown,status=200)=>Response.json(data,{status,headers})
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const denied=()=>reply({ok:false,message:'Sesión o permisos no válidos.'},403)
const failure=(message='No se confirmó la operación. Consulta el estado antes de repetir.',status=503)=>reply({ok:false,message},status)
export async function POST(request:Request){
 if(!sameOrigin(request))return denied()
 if(!request.headers.get('content-type')?.startsWith('application/json'))return failure('Formato inválido.',415)
 const len=Number(request.headers.get('content-length'))
 if(!Number.isSafeInteger(len)||len<1||len>4096)return failure('Tamaño inválido.',413)
 try{
  if(!request.body)return failure('Solicitud vacía.',400)
  const reader=request.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let raw='',size=0
  try{for(;;){const {value,done}=await reader.read();if(done)break;size+=value.byteLength;if(size>4096)return failure('Tamaño inválido.',413);raw+=decoder.decode(value,{stream:true})}raw+=decoder.decode()}finally{await reader.cancel().catch(()=>{});reader.releaseLock()}
  if(size!==len)return failure('Longitud inválida.',400)
  let p
  try{p=JSON.parse(raw)}catch{return failure('JSON inválido.',400)}
  if(!p||typeof p!=='object'||Array.isArray(p)||!['enroll','verify','discard'].includes(p.action))return failure('Solicitud inválida.',400)
  const client=await supabase({writeCookies:true}),{data:{user},error:authError}=await client.auth.getUser()
  if(authError||!user||(await client.rpc('account_sessions')).error)return denied()
  const [factors,aal]=await Promise.all([client.auth.mfa.listFactors(),client.auth.mfa.getAuthenticatorAssuranceLevel()])
  if(factors.error||aal.error)return failure()
  const all=factors.data.all,verified=all.filter(f=>f.status==='verified')
  if(p.action==='enroll'){
   if(Object.keys(p).some(k=>!['action','password'].includes(k))||typeof p.password!=='string'||p.password.length<1||p.password.length>1024||!user.email)return failure('Confirma tu contraseña actual.',400)
   if(verified.length&&aal.data.currentLevel!=='aal2')return failure('Verifica primero un factor existente.',403)
   if(all.some(f=>f.status==='unverified'&&f.factor_type==='totp'))return failure('Ya hay una configuración pendiente. Cancélala o termínala desde tu cuenta.',409)
   const url=process.env.NEXT_PUBLIC_SUPABASE_URL,key=process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
   if(!url||!key)return failure()
   const isolated=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}})
   try{const login=await isolated.auth.signInWithPassword({email:user.email,password:p.password});if(login.error||login.data.user?.id!==user.id)return failure('No se pudo verificar la contraseña.',400)}
   finally{await isolated.auth.signOut({scope:'local'}).catch(()=>{})}
   const result=await client.auth.mfa.enroll({factorType:'totp',friendlyName:'Agrodespacho '+crypto.randomUUID().slice(0,8),issuer:'Agrodespacho'})
   if(result.error||!result.data?.totp?.secret)return failure('No se pudo iniciar el registro del factor. Comprueba que TOTP esté habilitado.')
   return reply({ok:true,factorId:result.data.id,secret:result.data.totp.secret})
  }
  if(typeof p.factorId!=='string'||!uuid.test(p.factorId))return failure('Factor inválido.',400)
  const factor=all.find(f=>f.id===p.factorId&&f.factor_type==='totp')
  if(!factor)return denied()
  if(p.action==='discard'){
   if(Object.keys(p).some(k=>!['action','factorId'].includes(k))||factor.status!=='unverified')return denied()
   const r=await client.auth.mfa.unenroll({factorId:factor.id})
   return r.error?failure():reply({ok:true})
  }
  if(Object.keys(p).some(k=>!['action','factorId','code'].includes(k))||typeof p.code!=='string'||!/^\d{6}$/.test(p.code))return failure('Introduce los seis dígitos de la aplicación autenticadora.',400)
  const result=await client.auth.mfa.challengeAndVerify({factorId:factor.id,code:p.code})
  if(result.error)return failure('Código inválido, vencido o no confirmado.',400)
  const checked=await client.auth.mfa.getAuthenticatorAssuranceLevel()
  if(checked.error||checked.data.currentLevel!=='aal2')return failure('No se confirmó el nivel de autenticación.')
  return reply({ok:true,aal:'aal2'})
 }catch{return failure()}
}
