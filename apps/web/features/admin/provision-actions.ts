'use server'
import {supabase} from '../../lib/supabase'
import {revalidatePath} from 'next/cache'
type Result={ok:true;id:string}|{ok:false;message:string;retryable:boolean}
type Payload={name:string;branch_name:string;municipality:string;address:string}
export async function provisionCompany(req:string,p:Payload):Promise<Result>{
 const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
 if(typeof req!=='string'||!uuid.test(req)||!p||typeof p!=='object'||Array.isArray(p)||Object.keys(p).some(k=>!['name','branch_name','municipality','address'].includes(k))||!(['name','branch_name','municipality','address'] as const).every(k=>typeof p[k]==='string'&&p[k].length<=(k==='address'?250:k==='municipality'?120:180)))return{ok:false,message:'Revisa los datos.',retryable:false}
 try{
  const client=await supabase(),{data:{user},error:authError}=await client.auth.getUser()
  if(authError||!user)return{ok:false,message:'Sesión no válida.',retryable:false}
  const {data,error}=await client.rpc('company_provision',{req,p})
  if(error)return{ok:false,message:error.code==='42501'?'La autorización de creación no está disponible. Si ya enviaste una solicitud, consulta tus empresas.':['22023','23502','23514','22P02'].includes(error.code)?'Revisa los datos de empresa y sucursal.':'Resultado no confirmado; conserva la misma solicitud.',retryable:!['42501','22023','23502','23514','22P02'].includes(error.code)}
  if(typeof data?.id!=='string'||!uuid.test(data.id))return{ok:false,message:'Resultado no confirmado.',retryable:true}
  try{revalidatePath('/');revalidatePath('/admin/setup')}catch{}
  return{ok:true,id:data.id}
 }catch{return{ok:false,message:'Resultado incierto; reintenta la misma solicitud.',retryable:true}}
}
