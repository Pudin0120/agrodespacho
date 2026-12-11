import {NextResponse} from 'next/server'
import {supabase} from '../../../../lib/supabase'
import {contextWindow,loadMacroContext,type ContextCount} from '../../../../features/financial-intelligence/macro-context.mjs'
export const dynamic='force-dynamic'
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const respond=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}})
export async function GET(request:Request){
 const q=new URL(request.url).searchParams,org=q.get('org'),now=new Date(),endText=q.get('end')??String(now.getUTCFullYear()-1),countText=q.get('years')??'10'
 if(!org||!uuid.test(org)||!/^\d{4}$/.test(endText)||!['5','10','15','20'].includes(countText)||['org','end','years'].some(k=>q.getAll(k).length>1))return respond({error:'INVALID_CONTEXT_SCOPE'},400)
 const end=Number(endText),count=Number(countText) as ContextCount
 try{contextWindow(end,count);if(end>=now.getUTCFullYear())throw Error('future year')}catch{return respond({error:'INVALID_CONTEXT_WINDOW'},400)}
 try{
  const client=await supabase(),{data:{user},error}=await client.auth.getUser()
  if(error||!user)return respond({error:'UNAUTHENTICATED'},401)
  const member=await client.from('memberships').select('organization_id').eq('organization_id',org).eq('user_id',user.id).eq('active',true).in('role',['owner','admin','accountant']).maybeSingle()
  if(member.error)return respond({error:'SOURCE_UNAVAILABLE'},503)
  if(!member.data)return respond({error:'FORBIDDEN'},403)
  return respond(await loadMacroContext(end,count,{now}))
 }catch{return respond({error:'CONTEXT_UNAVAILABLE'},503)}
}
