'use server'
import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { supabase } from '../lib/supabase'
const field = (data:FormData,name:string) => String(data.get(name) ?? '').trim()
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export async function login(data:FormData) {
 const email=field(data,'email'), password=String(data.get('password')??'')
 const next=field(data,'next')==='/join'?'/join':'/'
 const failure=(code:string)=>'/?'+new URLSearchParams({error:code,...(next==='/join'?{next}:{})})
 if (!email || !password || email.length>254 || password.length>1024) redirect(failure('login'))
 let outcome='success'
 try {
  const client=await supabase({writeCookies:true})
  const {data,error}=await client.auth.signInWithPassword({email,password})
  if(error) outcome=error.status===429?'login_rate':error.code==='email_not_confirmed'?'login_confirm':error.code==='email_provider_disabled'?'login_provider':(error.status??0)>=500||error.name==='AuthRetryableFetchError'?'login_service':'login'
  else if(!data.session||!data.user)outcome='login_service'
 } catch {outcome='login_service'}
 if(outcome!=='success') redirect(failure(outcome))
 revalidatePath('/','layout')
 redirect(next)
}
export async function logout() {
 let confirmed=false
 try {
  const client=await supabase({writeCookies:true})
  const {error}=await client.auth.signOut({scope:'local'})
  confirmed=!error
 } catch {/* Do not report logout as successful if cookies could not be cleared. */}
 if(!confirmed)redirect('/account?logout=unconfirmed')
 revalidatePath('/','layout')
 redirect('/')
}
export async function createProduct(data:FormData) {
 const org=field(data,'organization'), sku=field(data,'sku').toUpperCase(), name=field(data,'name'), family=field(data,'family'), variety=field(data,'variety'), grade=field(data,'grade')
 if(!uuid.test(org)) redirect('/?error=product')
 const target='/?org='+encodeURIComponent(org)
 if(!sku || sku.length>60 || !name || name.length>180 || !family || family.length>100 || variety.length>100 || grade.length>100) redirect(target+'&error=product')
 const client=await supabase()
 const {data:{user}}=await client.auth.getUser()
 if(!user) redirect('/')
 const {data:membership,error:membershipError}=await client.from('memberships').select('role').eq('organization_id',org).eq('user_id',user.id).eq('active',true).maybeSingle()
 if(membershipError || !membership || !['owner','admin','commercial'].includes(membership.role)) redirect(target+'&error=permission')
 const {error}=await client.rpc('product_register',{org,req:crypto.randomUUID(),p:{sku,name,family,variety:variety||null,grade:grade||null}})
 if(error) redirect(target+'&error='+(error.code==='23505'?'duplicate':'product'))
 revalidatePath('/')
 redirect(target+'&saved=1')
}
