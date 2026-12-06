import {xlsx} from '../../../../lib/report-formats.mjs'
import {supabase} from '../../../../lib/supabase'
import {tasks,priorityLabels} from '../../../../features/integration/model'
export const dynamic='force-dynamic'
export const runtime='nodejs'
const limit=1000
const headers={'Cache-Control':'private, no-store, max-age=0','X-Content-Type-Options':'nosniff'}
const fail=(message:string,status:number)=>Response.json({ok:false,message},{status,headers})
// Neutralize spreadsheet formula injection including leading whitespace and control characters.
function cell(value:unknown){let s=String(value??'');if(/^[\s\u0000-\u001f]*[=+@-]/u.test(s)||/^[\t\r\n]/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"'}
export async function GET(request:Request){
 try{
  const params=new URL(request.url).searchParams,format=params.get('format')??'csv',org=params.get('org')??'',kind=params.get('kind')??'',priority=params.get('priority')??''
  if(!['csv','xlsx'].includes(format))return fail('Formato no válido.',400)
  if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(org)||(kind&&!Object.hasOwn(tasks,kind))||(priority&&!Object.hasOwn(priorityLabels,priority)))return fail('Filtros no válidos.',400)
  const client=await supabase(),{data:{user},error:authError}=await client.auth.getUser()
  if(authError||!user)return fail('Sesión no válida.',401)
  const {data:member,error:memberError}=await client.from('memberships').select('role').eq('organization_id',org).eq('user_id',user.id).eq('active',true).in('role',['owner','admin','accountant']).maybeSingle()
  if(memberError||!member)return fail('Acceso no autorizado.',403)
  let q=client.from('integration_finance_queue').select('task_kind,source_id,business_date,priority,label',{count:'exact'}).eq('organization_id',org)
  if(kind)q=q.eq('task_kind',kind)
  if(priority)q=q.eq('priority',priority)
  const {data,error,count}=await q.order('business_date',{ascending:true,nullsFirst:false}).order('task_kind').order('source_id').order('label').limit(limit)
  if(error||count==null||!data)return fail('No se confirmó el informe.',503)
  if(count>limit||data.length!==count)return fail('La exportación supera el límite de 1000 tareas o no es completa. Aplica filtros adicionales.',422)
  const rows=[['Proceso','Identificador de origen','Descripción','Fecha','Prioridad'],...data.map(r=>[tasks[r.task_kind]?.label??r.task_kind,r.source_id,r.label,r.business_date,priorityLabels[r.priority]??r.priority])]
  if(format==='xlsx')return new Response(xlsx([{name:'Pendientes',rows}]),{headers:{...headers,'Content-Type':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','Content-Disposition':'attachment; filename="agrodespacho-pendientes.xlsx"'}})
  return new Response('\uFEFF'+rows.map(r=>r.map(cell).join(';')).join('\r\n')+'\r\n',{headers:{...headers,'Content-Type':'text/csv; charset=utf-8','Content-Disposition':'attachment; filename="agrodespacho-pendientes.csv"'}})
 }catch{return fail('No se pudo exportar.',503)}
}
