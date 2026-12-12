import {boundedJson,BodyLimitError} from '../../../lib/bounded-body.mjs'
import {createClient} from '@supabase/supabase-js'
import {supabase} from '../../../lib/supabase'
import {validatedRequestOrigin} from '../../../lib/request-origin'
export const runtime='nodejs'
export const dynamic='force-dynamic'
const headers={'Cache-Control':'private, no-store, max-age=0','X-Content-Type-Options':'nosniff'}
const reply=(data:unknown,status=200)=>Response.json(data,{status,headers})
const emailValid=(v:unknown):v is string=>typeof v==='string'&&v.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)
const passwordValid=(v:unknown):v is string=>typeof v==='string'&&Array.from(v).length>=12&&new TextEncoder().encode(v).length<=72&&!v.includes('\u0000')
function isolated(){
 const url=process.env.NEXT_PUBLIC_SUPABASE_URL,key=process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
 if(!url||!key)throw Error('Auth environment unavailable')
 return createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false,flowType:'implicit'}})
}
const generic='Si existe una cuenta y el servicio de correo está disponible, recibirás un enlace o código. Revisa también el correo no deseado.'
const invalid=()=>reply({ok:false,message:'Datos no válidos. La contraseña debe tener al menos 12 caracteres y como máximo 72 bytes.'},400)
const unauthorized=()=>reply({ok:false,message:'Sesión no válida. Inicia sesión nuevamente.'},401)
export async function POST(request:Request){
 const origin=validatedRequestOrigin(request)
 if(!origin)return reply({ok:false,message:'Origen no permitido.'},403)
 if(!request.headers.get('content-type')?.startsWith('application/json'))return reply({ok:false,message:'Formato no admitido.'},415)
 const len=Number(request.headers.get('content-length'))
 if(!Number.isSafeInteger(len)||len<1||len>8192)return reply({ok:false,message:'Tamaño de solicitud no válido.'},413)
 let p:Record<string,unknown>
 try{p=await boundedJson(request,8192)}catch(e){return e instanceof BodyLimitError?reply({ok:false,message:e.message},e.status):invalid()}
 if(p.action==='request'){
  if(!emailValid(p.email))return invalid()
  // Do not disclose whether an account exists or provider delivery succeeded.
  try{
   const result=await isolated().auth.resetPasswordForEmail(p.email.toLowerCase(),{redirectTo:origin+'/recover'})
   if(result.error)console.warn('Account recovery provider rejected request',{status:result.error.status,code:result.error.code})
  }catch{console.warn('Account recovery provider unavailable')}
  return reply({ok:true,message:generic},202)
 }
 if(p.action==='recover'||p.action==='recover_link'||p.action==='recover_token'){
  const byLink=p.action==='recover_link',byToken=p.action==='recover_token'
  const validAccess=(v:unknown):v is string=>typeof v==='string'&&v.length<=4096&&/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(v)
  const validRefresh=(v:unknown):v is string=>typeof v==='string'&&v.length>=8&&v.length<=1024&&/^[A-Za-z0-9_-]+$/.test(v)
  const validToken=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{16,1024}$/.test(v)
  if(!passwordValid(p.password)||(byLink?(!validAccess(p.access_token)||!validRefresh(p.refresh_token)):byToken?!validToken(p.token_hash):(!emailValid(p.email)||typeof p.code!=='string'||!/^(?:\d{6}|\d{8})$/.test(p.code))))return invalid()
  let temp:ReturnType<typeof isolated>|null=null,changed=false
  try{
   temp=isolated()
   // An email link supplies a Supabase-issued session, not an ERP session or an administrator credential.
   // Supabase validates the tokens and enforces its own password/MFA rules. Never trust the fragment type as authorization.
   const {data,error}=byLink?await temp.auth.setSession({access_token:p.access_token as string,refresh_token:p.refresh_token as string}):byToken?await temp.auth.verifyOtp({token_hash:p.token_hash as string,type:'recovery'}):await temp.auth.verifyOtp({email:(p.email as string).toLowerCase(),token:p.code as string,type:'recovery'})
   if(error||!data.session)return reply({ok:false,message:'Enlace o código no válido, vencido o ya utilizado.'},400)
   const verified=await temp.auth.getUser()
   if(verified.error||!verified.data.user||verified.data.user.id!==data.session.user.id)return reply({ok:false,message:'No se pudo validar la sesión de recuperación.'},400)
   // A signed access token can outlive its revoked session. Apply the same
   // live-session guard as the ERP before any password mutation.
   const live=await temp.rpc('account_sessions')
   if(live.error||!live.data?.sessions?.some((session:{current:boolean})=>session.current===true))return reply({ok:false,message:'La sesión de recuperación ya no está activa. Solicita un nuevo enlace o código.'},400)
   const update=await temp.auth.updateUser({password:p.password})
   if(update.error)return reply({ok:false,message:'No se pudo cambiar la contraseña. Solicita un nuevo enlace o código e inténtalo nuevamente.'},400)
   changed=true
   const revocation=await temp.auth.signOut({scope:'global'})
   return reply({ok:true,revoked:!revocation.error,message:revocation.error?'Contraseña actualizada, pero no se confirmó el cierre de todas las sesiones. Inicia sesión y ciérralas desde Seguridad.':'Contraseña actualizada y cierre global confirmado. Inicia sesión nuevamente.'})
  }catch{return reply({ok:changed,revoked:false,message:changed?'Contraseña actualizada; no se confirmó la revocación.':'No se confirmó la operación. Solicita un nuevo enlace o código si es necesario.'},changed?200:503)}
  finally{if(temp&&!changed){try{await temp.auth.signOut({scope:'local'})}catch{/* temporary client discarded */}}}
 }
 if(!['change','others','global'].includes(String(p.action)))return invalid()
 try{
  const client=await supabase({writeCookies:true}),{data:{user},error}=await client.auth.getUser()
  if(error||!user)return unauthorized()
  const access=await client.rpc('account_sessions')
  if(access.error)return unauthorized()
  if(p.action==='others'||p.action==='global'){
   const r=await client.auth.signOut({scope:p.action})
   if(r.error)return reply({ok:false,message:'No se confirmó el cierre de sesiones. Reintenta.'},503)
   return reply({ok:true,revoked:true,message:p.action==='others'?'Las demás sesiones fueron cerradas.':'Todas las sesiones fueron cerradas.'})
  }
  if(!user.email||typeof p.current!=='string'||p.current.length<1||p.current.length>1024||!passwordValid(p.password)||p.current===p.password)return invalid()
  const temp=isolated()
  let changed=false
  try{
   const login=await temp.auth.signInWithPassword({email:user.email,password:p.current})
   if(login.error||login.data.user?.id!==user.id)return reply({ok:false,message:'No se pudo verificar la contraseña actual.'},400)
   const update=await temp.auth.updateUser({password:p.password})
   if(update.error)return reply({ok:false,message:'No se confirmó el cambio de contraseña.'},400)
   changed=true
   const revoked=await temp.auth.signOut({scope:'global'})
   return reply({ok:true,revoked:!revoked.error,message:revoked.error?'Contraseña cambiada; no se confirmó el cierre global.':'Contraseña cambiada y sesiones cerradas. Inicia sesión nuevamente.'})
  }catch{return reply({ok:changed,revoked:false,message:changed?'Contraseña cambiada; cierre global no confirmado.':'Resultado no confirmado.'},changed?200:503)}
  finally{if(!changed){try{await temp.auth.signOut({scope:'local'})}catch{/* temporary client discarded */}}}
 }catch{return reply({ok:false,message:'No se confirmó la operación.'},503)}
}
