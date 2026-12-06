import {supabase} from '../../../../lib/supabase'
export const runtime='nodejs'
export const dynamic='force-dynamic'
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const headers={'Cache-Control':'private, no-store, max-age=0','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'}
function cell(x:unknown,numeric=false){
 let s=String(x??'')
 // Prevent spreadsheet execution of imported names, addresses, IDs and references.
 if(!numeric&&(/^[\s\u0000-\u001f]*[=+@-]/.test(s)||/^[\t\r\n]/.test(s)))s="'"+s
 return '"'+s.replaceAll('"','""')+'"'
}
export async function GET(request:Request){
 const url=new URL(request.url),org=url.searchParams.get('org')??'',id=url.searchParams.get('packet')??''
 if(request.headers.get('sec-fetch-site')!=='same-origin'||!uuid.test(org)||!uuid.test(id))return new Response('Solicitud no autorizada',{status:403,headers})
 try{
  const client=await supabase(),{data:{user},error:authError}=await client.auth.getUser()
  if(authError||!user)return new Response('Sesión no válida',{status:401,headers})
  const member=await client.from('memberships').select('role').eq('organization_id',org).eq('user_id',user.id).eq('active',true).maybeSingle()
  if(member.error||!member.data||!['owner','admin','accountant'].includes(member.data.role))return new Response('No autorizado',{status:403,headers})
  const {data,error}=await client.from('potato_monthly_packets').select('id,month_start,row_count,payload,payload_sha256').eq('organization_id',org).eq('id',id).eq('status','approved').maybeSingle()
  if(error||!data)return new Response('Expediente no disponible',{status:404,headers})
  const rows=data.payload?.rows
  if(!Array.isArray(rows)||rows.length!==data.row_count||rows.length<1||rows.length>500)return new Response('Expediente inválido',{status:409,headers})
  const keys=['purchase_date','collection_date','supplier_document_type','supplier_document','supplier_name','supplier_address','supplier_phone','variety','origin_municipality_code','origin_municipality','lot_code','quantity_kg','purchase_value','report_base','levy','decision','evidence','assessment_evidence']
  const numeric=new Set(['quantity_kg','purchase_value','report_base','levy'])
  const lines=[['registro_interno_no_oficial','mes','huella_sha256',...keys].map(k=>cell(k)).join(';')]
  for(const row of rows)lines.push([cell('NO ES F-RC-06'),cell(data.month_start),cell(data.payload_sha256),...keys.map(k=>cell(row[k],numeric.has(k)&&/^\d+(?:\.\d+)?$/.test(String(row[k]))) )].join(';'))
  return new Response('\uFEFF'+lines.join('\r\n'),{headers:{...headers,'Content-Type':'text/csv; charset=utf-8','Content-Disposition':'attachment; filename="FNFP-interno-'+data.month_start.slice(0,7)+'-'+id+'.csv"'}})
 }catch{return new Response('No se pudo exportar',{status:503,headers})}
}
