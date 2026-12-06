import {boundedBody,BodyLimitError} from '../../../lib/bounded-body.mjs'
import {sameOrigin} from '../../../lib/request-origin'
import {createHash} from 'node:crypto'
import {createClient} from '@supabase/supabase-js'
import {supabase} from '../../../lib/supabase'
import {NextResponse} from 'next/server'
export const runtime='nodejs'
export const dynamic='force-dynamic'
const LIMIT=5*1024*1024
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const bucket='agro-evidence'
const hash=(data:Uint8Array)=>createHash('sha256').update(data).digest('hex')
function mime(bytes:Uint8Array){
 const starts=(values:number[])=>values.every((v,i)=>bytes[i]===v)
 if(starts([255,216,255]))return 'image/jpeg'
 if(starts([137,80,78,71,13,10,26,10]))return 'image/png'
 if(starts([82,73,70,70])&&[87,69,66,80].every((v,i)=>bytes[8+i]===v))return 'image/webp'
 if(starts([37,80,68,70,45]))return 'application/pdf'
 return null
}
const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}
const fail=(message:string,status=400)=>NextResponse.json({ok:false,message},{status,headers})
const success=(id:string)=>NextResponse.json({ok:true,id},{headers})
const get=(data:FormData,key:string)=>String(data.get(key)??'').trim()
export async function POST(request:Request){
 try{
  if(!sameOrigin(request))return fail('Origen no permitido.',403)
  const length=Number(request.headers.get('content-length'))
  if(!Number.isSafeInteger(length)||length<1||length>LIMIT+65536)return fail('Carga demasiado grande o longitud no disponible.',413)
  if(!request.headers.get('content-type')?.startsWith('multipart/form-data;'))return fail('Formato no permitido.',415)
  const client=await supabase(),{data:{user},error:authError}=await client.auth.getUser()
  if(authError||!user)return fail('Sesión no válida.',401)
  const secret=process.env.SUPABASE_EVIDENCE_SERVER_KEY
  const url=process.env.NEXT_PUBLIC_SUPABASE_URL
  if(!secret||!url)return fail('Verificador de archivos no configurado.',503)
  const body=await boundedBody(request,LIMIT+65536)
  const form=await new Request(request.url,{method:'POST',headers:{'Content-Type':request.headers.get('content-type')!},body}).formData(),file=form.get('file')
  const org=get(form,'org'),req=get(form,'request_id'),target=get(form,'target_id'),previous=get(form,'previous_id'),fieldActor=get(form,'field_actor')
  if(fieldActor&&(!uuid.test(fieldActor)||fieldActor!==user.id))return fail('Ingresa con la cuenta que capturó la fotografía.',403)
  if(fieldActor&&(!['dispatch_photo','delivery_proof'].includes(get(form,'category'))||previous||get(form,'expires_on')||get(form,'purpose')!=='Captura de campo' ))return fail('Fotografía de campo no permitida.',400)
  if(!uuid.test(org)||!uuid.test(req)||!uuid.test(target)||(previous&&!uuid.test(previous))||!(file instanceof File)||file.size<1||file.size>LIMIT)return fail('Solicitud o archivo inválido.')
  const bytes=new Uint8Array(await file.arrayBuffer()),detected=mime(bytes)
  if(fieldActor&&(detected!=='image/jpeg'||bytes.length>1024*1024))return fail('Formato de fotografía de campo no permitido.',415)
  if(!detected||file.type!==detected)return fail('Solo se admiten JPEG, PNG, WebP y PDF con firma de archivo compatible.',415)
  const sha=hash(bytes)
  const payload={category:get(form,'category'),target_id:target,previous_id:previous||null,original_name:file.name.replace(/[/\\\u0000-\u001f\u007f]/g,'_').slice(0,180),mime_type:detected,byte_size:bytes.length,sha256:sha,captured_on:get(form,'captured_on'),expires_on:get(form,'expires_on')||null,purpose:get(form,'purpose')}
  const {data:reservation,error:reservationError}=await client.rpc('evidence_command',{org,req,act:'evidence.reserve',p:payload})
  if(reservationError||!reservation?.id||!reservation?.object_path)return fail(reservationError?.code==='23505'?'Archivo ya registrado o solicitud duplicada.':'No se pudo reservar la evidencia.',409)
  const id=String(reservation.id),path=String(reservation.object_path)
  if(!uuid.test(id)||path!==org+'/'+id)return fail('Reserva no válida.',409)
  const {data:record,error:readError}=await client.from('evidence_files').select('status,declared_sha256').eq('organization_id',org).eq('id',id).single()
  if(readError||!record)return fail('Reserva no disponible.',409)
  if(['submitted','approved','rejected'].includes(record.status)&&record.declared_sha256===sha)return success(id)
  if(record.status!=='reserved')return fail('Reserva vencida o abandonada.',409)
  // No overwrite: a retry downloads and verifies the existing immutable object.
  await client.storage.from(bucket).upload(path,file,{contentType:detected,upsert:false})
  const {data:stored,error:downloadError}=await client.storage.from(bucket).download(path)
  if(downloadError||!stored)return fail('No se confirmó la carga. Reintenta la misma solicitud.',502)
  if(stored.size!==bytes.length||stored.size>LIMIT)return fail('El tamaño almacenado no coincide.',409)
  const saved=new Uint8Array(await stored.arrayBuffer())
  if(hash(saved)!==sha||mime(saved)!==detected)return fail('La integridad del archivo no coincide. Abandona la reserva y revisa el archivo.',409)
  // Only the verified server uses this credential. Never expose it to the browser.
  const verifier=createClient(url,secret,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}})
  const {error:verificationError}=await verifier.rpc('evidence_verify_upload',{org,file_id:id,actor:user.id,actual_sha256:sha,actual_size:bytes.length,actual_mime:detected})
  if(verificationError)return fail('No se confirmó la verificación. Reintenta la misma solicitud.',502)
  return success(id)
 }catch(e){if(e instanceof BodyLimitError)return fail(e.message,e.status);return fail('No se confirmó la operación. Conserva la solicitud y reintenta.',500)}
}
export async function GET(request:Request){
 try{
  const id=new URL(request.url).searchParams.get('id')??''
  if(!uuid.test(id))return fail('Archivo no válido.',400)
  const client=await supabase(),{data:{user},error:authError}=await client.auth.getUser()
  if(authError||!user)return fail('Sesión no válida.',401)
  const {data:record,error}=await client.from('evidence_files').select('object_path,mime_type,byte_size,declared_sha256,status').eq('id',id).in('status',['submitted','approved','rejected']).maybeSingle()
  if(error||!record)return fail('Archivo no disponible.',404)
  const {data:blob,error:downloadError}=await client.storage.from(bucket).download(record.object_path)
  if(downloadError||!blob||blob.size!==Number(record.byte_size)||blob.size>LIMIT)return fail('No se pudo comprobar el archivo.',409)
  const bytes=new Uint8Array(await blob.arrayBuffer())
  if(hash(bytes)!==record.declared_sha256||mime(bytes)!==record.mime_type)return fail('Integridad no válida.',409)
  const ext=record.mime_type==='application/pdf'?'pdf':record.mime_type==='image/jpeg'?'jpg':record.mime_type==='image/png'?'png':'webp'
  return new Response(new Blob([bytes],{type:'application/octet-stream'}),{headers:{...headers,'Content-Type':'application/octet-stream','Content-Disposition':'attachment; filename="evidencia-'+id+'.'+ext+'"','Content-Length':String(bytes.length),'Content-Security-Policy':"default-src 'none'; sandbox"}})
 }catch{return fail('No se pudo obtener el archivo.',500)}
}
