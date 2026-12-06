import {supabase} from '../../../lib/supabase'
import {pdf,xlsx,type Cell} from '../../../lib/report-formats.mjs'
export const dynamic='force-dynamic'
export const runtime='nodejs'
const headers={'Cache-Control':'private, no-store, max-age=0','X-Content-Type-Options':'nosniff'}
const fail=(message:string,status:number)=>Response.json({ok:false,message},{status,headers})
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const str=(v:unknown)=>v==null?'Sin dato':String(v)
const amount=(v:unknown,c:unknown)=>str(v)+' '+str(c)
const labels:Record<string,string>={sale_invoice:'Venta propia',supplier_invoice:'Factura recibida',support_document:'Documento soporte interno',commission_invoice:'Comisión',credit_note:'Nota crédito interna',debit_note:'Nota débito interna',support_adjustment:'Ajuste interno',draft:'Borrador',prepared:'Preparado internamente',rejected:'Rechazado',delivered:'Entregado',delivered_with_exceptions:'Entregado con diferencias',reserved:'Reservado',in_transit:'En tránsito',cancelled:'Cancelado',approved:'Aprobado',settled:'Liquidado'}
const label=(v:unknown)=>labels[String(v)]??str(v)
const pdfResponse=(title:string,subtitle:string,lines:string[],filename:string)=>new Response(pdf({title,subtitle,lines}),{headers:{...headers,'Content-Type':'application/pdf','Content-Disposition':'attachment; filename="'+filename+'.pdf"'}})
const excelResponse=(sheets:{name:string;rows:Cell[][]}[],filename:string)=>new Response(xlsx(sheets),{headers:{...headers,'Content-Type':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','Content-Disposition':'attachment; filename="'+filename+'.xlsx"'}})
type Row=Record<string,unknown>
function asRows(x:unknown):Row[]{if(!Array.isArray(x)||x.some(r=>!r||typeof r!=='object'||Array.isArray(r)))throw Error('Invalid report data');return x as Row[]}
export async function GET(request:Request){
 try{
  const p=new URL(request.url).searchParams,org=p.get('org')??'',kind=p.get('kind')??'',id=p.get('id')??''
  if(!uuid.test(org)||!uuid.test(id)||!['document','dispatch','trial'].includes(kind))return fail('Filtros no válidos.',400)
  const client=await supabase(),{data:{user},error:authError}=await client.auth.getUser()
  if(authError||!user)return fail('Sesión no válida.',401)
  const {data:member,error:memberError}=await client.from('memberships').select('role').eq('organization_id',org).eq('user_id',user.id).eq('active',true).in('role',['owner','admin','accountant']).maybeSingle()
  if(memberError||!member)return fail('Acceso no autorizado.',403)
  const {data:company,error:companyError}=await client.from('organizations').select('name,currency_code,timezone').eq('id',org).single()
  if(companyError||!company)return fail('Empresa no disponible.',503)
  const generated=new Intl.DateTimeFormat('es-CO',{timeZone:company.timezone,dateStyle:'short',timeStyle:'short'}).format(new Date())
  if(kind==='document'){
   const {data:d,error}=await client.from('business_documents').select('id,document_kind,status,document_date,internal_reference,source_kind,source_id,source_date,party_snapshot,issuer_snapshot,tax_snapshot,currency_code,base_amount::text,evidence_reference,external_number,external_issue_date,note_direction,reason').eq('organization_id',org).eq('id',id).maybeSingle()
   if(error)return fail('No se pudo consultar el documento.',503)
   if(!d)return fail('Documento no disponible.',404)
   if(d.status!=='prepared')return fail('Solo se exportan documentos preparados internamente.',409)
   const {data:lines,error:lineError,count}=await client.from('document_lines').select('line_no,description,quantity::text,unit,unit_price::text,base_amount::text',{count:'exact'}).eq('organization_id',org).eq('document_id',id).order('line_no').limit(500)
   if(lineError||!lines||count==null)return fail('No se pudieron confirmar las líneas.',503)
   if(!count||count>500||count!==lines.length)return fail('Documento vacío o excede el límite de exportación.',422)
   const party=d.party_snapshot as Row,issuer=d.issuer_snapshot as Row,taxes=asRows(d.tax_snapshot)
   const body=['DOCUMENTO INTERNO - SIN VALIDEZ COMO FACTURA ELECTRÓNICA DIAN','No firmado, transmitido ni validado por autoridad fiscal.','Referencia: '+str(d.internal_reference),'Identificador: '+id,'Tipo: '+label(d.document_kind)+' | Estado: '+label(d.status),'Fecha documental: '+d.document_date+' | Fecha origen: '+d.source_date,'Emisor registrado: '+str(issuer?.name??issuer?.legal_name),'Tercero: '+str(party?.name),'Identificación tercero: '+str(party?.document_type)+' '+str(party?.document_number),'Origen: '+str(d.source_kind)+' / '+str(d.source_id),'Evidencia de origen: '+str(d.evidence_reference),...(d.external_number?['Referencia externa recibida: '+str(d.external_number)+' | '+str(d.external_issue_date)]:[]),...(d.reason?['Motivo: '+str(d.reason)+' | '+str(d.note_direction)]:[]),'','DETALLE DE CONCEPTOS',...lines.flatMap(l=>[str(l.line_no)+'. '+str(l.description),'Cantidad: '+str(l.quantity)+' '+str(l.unit)+' | Precio base: '+amount(l.unit_price,d.currency_code),'Importe base: '+amount(l.base_amount,d.currency_code),'']),'BASE DOCUMENTADA: '+amount(d.base_amount,d.currency_code),'','EVALUACIONES FISCALES CONSERVADAS (NO TOTAL FISCAL)',...(taxes.length?taxes.map(t=>str(t.tax_kind)+' | '+str(t.jurisdiction)+' | '+str(t.decision)+' | '+amount(t.amount,d.currency_code)):['Sin evaluaciones aprobadas en la instantánea; no implica exención.']),'Los importes de evaluaciones no se suman automáticamente a la base.']
   return pdfResponse('Comprobante comercial interno',generated+' | '+company.name,body,'documento-interno-'+id)
  }
  if(kind==='dispatch'){
   const {data,error}=await client.rpc('dispatch_trace',{org,dispatch_key:id})
   if(error)return fail('Despacho no disponible o consulta no confirmada.',error.code==='P0002'?404:503)
   if(!data?.dispatch)return fail('Despacho no disponible.',404)
   const d=data.dispatch as Row,items=asRows(data.items),receivables=asRows(data.receivables),producers=asRows(data.producer_settlements),transport=asRows(data.transport_contracts),docs=asRows(data.documents),vouchers=asRows(data.vouchers)
   const body=['EXPEDIENTE OPERATIVO INTERNO - NO ES MANIFIESTO OFICIAL RNDC','Despacho: '+str(d.reference??d.id),'Identificador: '+id,'Estado: '+label(d.status)+' | Programación: '+str(d.scheduled_date),'Vehículo: '+str(d.vehicle_plate),'','PARTIDAS Y ENTREGAS',...items.flatMap(i=>[str(i.product_name)+' | '+str(i.presentation_name)+' | Lote '+str(i.lot_code),'Destino '+str(i.sequence_no)+': '+str(i.destination),'Despachado: '+str(i.quantity)+' '+str(i.unit)+' | Peso: '+str(i.weight_kg)+' kg','Aceptado: '+str(i.accepted_qty)+' | Rechazado: '+str(i.rejected_qty)+' | Faltante: '+str(i.missing_qty),'Devuelto: '+str(i.returned_qty)+' | Pérdida: '+str(i.loss_qty)+' | Sin resolver: '+str(i.unresolved_qty),'Compra: '+str(i.purchase_id),'Venta: '+str(i.sale_id),'']), 'OBLIGACIONES RELACIONADAS (NO SUMAR POR PARTIDA)',...receivables.map(r=>'Cartera '+str(r.id)+' | '+label(r.status)+' | Pendiente '+amount(r.amount_due,r.currency_code)),...producers.map(r=>'Productor '+str(r.id)+' | '+label(r.status)+' | Pendiente '+amount(r.amount_due,r.currency_code)),...transport.map(r=>'Transporte '+str(r.id)+' | '+label(r.status)+' | Pendiente '+amount(r.amount_due,r.currency_code)),'','DOCUMENTOS Y COMPROBANTES RELACIONADOS',...docs.map(r=>str(r.internal_reference??r.id)+' | '+label(r.document_kind)+' | '+label(r.status)),...vouchers.map(r=>'Comprobante '+str(r.voucher_no??r.id)+' | '+str(r.source_kind)+' | '+label(r.status)),'','Evidencias aprobadas: '+str(data.evidence_count),'Liquidaciones y contratos completos pueden abarcar otras partidas. No es un cierre financiero.']
   if(body.length>2000)return fail('Expediente supera el límite de exportación.',422)
   return pdfResponse('Expediente de despacho',generated+' | '+company.name,body,'despacho-'+id)
  }
  const {data:balances,error,count}=await client.from('ledger_trial_balance').select('code,account_name,account_class,normal_side,currency_code,debit::text,credit::text,net_debit::text',{count:'exact'}).eq('organization_id',org).eq('period_id',id).order('code').order('account_id').limit(1000)
  if(error||count==null||!balances)return fail('No se pudo confirmar el balance.',503)
  if(count!==balances.length||count>1000)return fail('Balance supera el límite de exportación.',422)
  const rows:Cell[][]=[['Código','Cuenta','Clase','Naturaleza','Moneda','Débito exacto','Crédito exacto','Neto débito exacto'],...balances.map(b=>[b.code,b.account_name,b.account_class,b.normal_side,b.currency_code,b.debit,b.credit,b.net_debit])]
  if(!count)return fail('Período sin movimientos visibles.',404)
  return excelResponse([{name:'Balance por periodo',rows},{name:'Contexto',rows:[['Campo','Valor'],['Empresa',company.name],['Periodo',id],['Generado',generated],['Alcance','Balance de comprobación del periodo; no estados financieros certificados.'],['Importes','Texto decimal exacto para evitar pérdida de precisión en Excel.']]}],'balance-'+id)
 }catch{return fail('No se pudo generar el informe completo.',503)}
}
