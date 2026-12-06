import 'server-only'
import {createHash} from 'node:crypto'
import type {GatewayProfile} from './fiscal-gateway'

// Fixed origin. No user-supplied URLs, production credentials, or real customer data.
const ORIGIN='https://api-sandbox.factus.com.co'
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const MAX_BODY=262144
type Credentials={client_id:string;client_secret:string;username:string;password:string}
type Ready={state:'configured';credentials:Credentials}|{state:'unsupported'|'production_disabled'|'not_reviewed'|'not_configured'|'invalid_configuration'}
export type FactusRange={id:number;prefix:string;document:string;from:number;to:number;current:number;start_date:string;end_date:string;eligible:boolean}
export type FactusCheck={state:'reachable'|'authentication_failed'|'rate_limited'|'remote_unavailable'|'contract_mismatch'|'uncertain';http_status:number|null;range_count:number|null;eligible_count:number|null;response_sha256:string|null;ranges:FactusRange[]}
function resolve(p:GatewayProfile):Ready{
 if(p.adapter_key!=='factus-sandbox-v2')return {state:'unsupported'}
 if(p.environment!=='sandbox')return {state:'production_disabled'}
 if(p.status!=='reviewed')return {state:'not_reviewed'}
 if(!uuid.test(p.id)||!uuid.test(p.organization_id)||!Number.isInteger(p.revision)||p.revision<1)return {state:'invalid_configuration'}
 const raw=process.env['AGRODESPACHO_FACTUS_SANDBOX_'+p.id.replaceAll('-','').toUpperCase()+'_V'+p.revision]
 if(!raw)return {state:'not_configured'}
 try{
  if(raw.length>16000)return {state:'invalid_configuration'}
  const x=JSON.parse(raw)
  if(x.organization_id!==p.organization_id||x.environment!=='sandbox'||Object.keys(x).some(k=>!['organization_id','environment','client_id','client_secret','username','password'].includes(k)))return {state:'invalid_configuration'}
  for(const k of ['client_id','client_secret','username','password'])if(typeof x[k]!=='string'||!x[k].length||x[k].length>4096||/[\x00-\x1f\x7f]/.test(x[k]))return {state:'invalid_configuration'}
  return {state:'configured',credentials:{client_id:x.client_id,client_secret:x.client_secret,username:x.username,password:x.password}}
 }catch{return {state:'invalid_configuration'}}
}
export function factusReadiness(p:GatewayProfile){return resolve(p).state}
type Json={ [key:string]:unknown }
function object(x:unknown):Json{if(!x||typeof x!=='object'||Array.isArray(x))throw Error('contract');return x as Json}
async function read(response:Response){
 const length=response.headers.get('content-length')
 if(length!==null&&(!/^\d+$/.test(length)||Number(length)>MAX_BODY))throw Error('contract')
 if(!/^application\/json(?:\s*;|$)/i.test(response.headers.get('content-type')??'')||!response.body)throw Error('contract')
 const reader=response.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let size=0,raw=''
 try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>MAX_BODY)throw Error('contract');raw+=decoder.decode(value,{stream:true})}raw+=decoder.decode();return {data:object(JSON.parse(raw)),digest:createHash('sha256').update(raw).digest('hex')}}
 finally{await reader.cancel().catch(()=>{});reader.releaseLock()}
}
function date(x:unknown):x is string{return typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x+'T00:00:00Z'))&&new Date(x+'T00:00:00Z').toISOString().slice(0,10)===x}
function integer(x:unknown):x is number{return typeof x==='number'&&Number.isSafeInteger(x)&&x>=0}
export function normalizeFactusRanges(data:unknown,today:string):{ranges:FactusRange[];lastPage:number}{
 const root=object(data),rows=root.data,pagination=object(root.pagination)
 if(!Array.isArray(rows)||rows.length>500||!integer(pagination.last_page)||pagination.last_page<1||pagination.last_page>50)throw Error('contract')
 const ranges=rows.map(raw=>{
  const r=object(raw),{id,prefix,document,from,to,current,start_date,end_date}=r
  if(!integer(id)||id<1||typeof prefix!=='string'||!/^[A-Za-z0-9-]{0,24}$/.test(prefix)||typeof document!=='string'||document.length>120||/[\x00-\x1f\x7f]/.test(document)||!integer(from)||!integer(to)||!integer(current)||from<1||to<from||!date(start_date)||!date(end_date)||start_date>end_date||typeof r.is_active!=='boolean'||typeof r.is_expired!=='boolean'||typeof r.is_external!=='boolean')throw Error('contract')
  return {id,prefix,document,from,to,current,start_date,end_date,eligible:r.is_active&&!r.is_expired&&!r.is_external&&r.deleted_at===null&&today>=start_date&&today<=end_date&&current>=from&&current<=to}
 })
 return {ranges,lastPage:pagination.last_page}
}
function outcome(status:number,auth=false):FactusCheck['state']{return status===401||status===403||auth&&status===400?'authentication_failed':status===429?'rate_limited':status>=500?'remote_unavailable':'contract_mismatch'}
export async function checkFactus(p:GatewayProfile):Promise<FactusCheck>{
 const binding=resolve(p),fail=(state:FactusCheck['state'],http_status:number|null=null):FactusCheck=>({state,http_status,range_count:null,eligible_count:null,response_sha256:null,ranges:[]})
 if(binding.state!=='configured')return fail('uncertain')
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),25000)
 const send=(path:string,init:RequestInit)=>fetch(ORIGIN+path,{...init,redirect:'error',cache:'no-store',signal:controller.signal})
 try{
  const auth=await send('/oauth/token',{method:'POST',headers:{accept:'application/json','content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'password',...binding.credentials})})
  if(auth.status!==200){await auth.body?.cancel().catch(()=>{});return fail(outcome(auth.status,true),auth.status)}
  let token:string
  try{const {data}=await read(auth);if(typeof data.access_token!=='string'||data.access_token.length<16||data.access_token.length>16384||/[^\x21-\x7e]/.test(data.access_token)||typeof data.token_type!=='string'||data.token_type.toLowerCase()!=='bearer')return fail('contract_mismatch',200);token=data.access_token}catch{return fail(controller.signal.aborted?'uncertain':'contract_mismatch',200)}
  const today=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Bogota',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date())
  const all:FactusRange[]=[],hash=createHash('sha256');let last=1
  for(let page=1;page<=last;page++){
   const q=new URLSearchParams({'filter[document]':'01','filter[is_active]':'1',page:String(page)})
   const response=await send('/v2/numbering-ranges?'+q,{method:'GET',headers:{accept:'application/json',authorization:'Bearer '+token}})
   if(response.status!==200){await response.body?.cancel().catch(()=>{});return fail(outcome(response.status),response.status)}
   try{
    const {data,digest}=await read(response),parsed=normalizeFactusRanges(data,today)
    if(page!==1&&parsed.lastPage!==last)throw Error('contract')
    last=parsed.lastPage;all.push(...parsed.ranges);hash.update(digest)
    if(all.length>500||new Set(all.map(x=>x.id)).size!==all.length)throw Error('contract')
   }catch{return fail(controller.signal.aborted?'uncertain':'contract_mismatch',200)}
  }
  return {state:'reachable',http_status:200,range_count:all.length,eligible_count:all.filter(r=>r.eligible).length,response_sha256:hash.digest('hex'),ranges:all}
 }catch{return fail('uncertain')}finally{clearTimeout(timer)}
}
