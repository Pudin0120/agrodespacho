import Link from 'next/link'
import {supabase} from '../../lib/supabase'
import {OperationalPagination} from './operational-pagination'
import {NexusDataTable} from '../design/nexus-data-table'
import {quantityMilli} from './logistics-model.mjs'
const fmt=(v:unknown)=>{const n=quantityMilli(v);return n===null?'—':new Intl.NumberFormat('es-CO',{maximumFractionDigits:3}).format(n/1000)+' kg'}
const states:Record<string,string>={pending:'Pendiente',matched:'Conciliado',exception:'Diferencia registrada',rejected:'Rechazado'}
export async function ScaleCaptureHistory({org,deviceId,revision,page,returnUrl}:{org:string;deviceId:string;revision:number;page:number;returnUrl:string}){
 const client=await supabase(),size=25,offset=(page-1)*size
 const captures=await client.from('scale_capture_evidence').select('id,ticket_id,device_revision,device_snapshot,gross_kg,tare_kg,created_at,capture_sha256',{count:'exact'}).eq('organization_id',org).eq('device_id',deviceId).order('created_at',{ascending:false}).order('id').range(offset,offset+size-1)
 const rows=captures.data??[],tickets=rows.length?await client.from('weighing_ticket_status').select('id,source_kind,source_id,ticket_reference,review_status,current_ticket,net_kg').eq('organization_id',org).in('id',rows.map(r=>r.ticket_id)):{data:[],error:null}
 const map=new Map((tickets.data??[]).map(t=>[t.id,t])),incomplete=captures.error||tickets.error||rows.some(r=>!map.has(r.ticket_id))
 const href=(p:number)=>returnUrl+'&'+new URLSearchParams({capturePage:String(p)})+'#scale-detail'
 return <section className="nx-commercial-trace"><h3>Capturas electrónicas registradas</h3><p>La configuración histórica se conserva con cada comprobante. No equivale a una certificación metrológica ni demuestra que la báscula esté conectada actualmente.</p>{incomplete?<p role="alert">No se pudieron comprobar todos los vínculos de captura.</p>:<><NexusDataTable key={deviceId+':'+page} label="Historial del dispositivo" scope="Capturas autorizadas por la empresa; cada fila conserva su revisión original." columns={[{label:'Comprobante'},{label:'Registro'},{label:'Revisión del dispositivo'},{label:'Bruto y tara'},{label:'Neto'},{label:'Estado'},{label:'Expediente'}]} rows={rows.map(r=>{const t=map.get(r.ticket_id)!;return {id:r.id,search:[t.ticket_reference,r.created_at,r.device_revision,r.capture_sha256,states[t.review_status]].join(' '),cells:[t.ticket_reference,r.created_at,r.device_revision+(r.device_revision===revision?' · Actual':' · Histórica'),fmt(r.gross_kg)+' / '+fmt(r.tare_kg),fmt(t.net_kg),(states[t.review_status]??t.review_status)+(t.current_ticket?' · Vigente':' · Histórico'),<Link href={'/operations/weighing?'+new URLSearchParams({org,kind:t.source_kind,source:t.source_id,ticket:t.id})+'#weighing-history'}>Comprobante y tramas</Link>]}})}/><OperationalPagination page={page} size={size} count={captures.count} loaded={rows.length} href={href}/></>}</section>
}
