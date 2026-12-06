import 'server-only'
import {createClient} from '@supabase/supabase-js'
import {whatsappBinding} from './whatsapp-adapter.mjs'
export function communicationDb(){
 const url=process.env.NEXT_PUBLIC_SUPABASE_URL,key=process.env.AGRODESPACHO_COMMUNICATION_SERVICE_KEY
 if(!url||!key)return null
 return createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}})
}
export function communicationServer(org:string){
 const binding=whatsappBinding(org,process.env),client=communicationDb()
 return binding&&client?{binding,client}:null
}
export function whatsappConfigured(org:string){return !!whatsappBinding(org,process.env)&&!!process.env.NEXT_PUBLIC_SUPABASE_URL&&!!process.env.AGRODESPACHO_COMMUNICATION_SERVICE_KEY}
