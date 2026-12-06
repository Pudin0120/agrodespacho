'use client'
import {CommandForm} from './forms'
const v=(f:FormData,k:string)=>String(f.get(k)??'').trim()
const colombia=(s:string)=>s?s+':00-05:00':''
function DateField({name,label}:{name:string;label:string}){return <label>{label} (hora Colombia)<input name={name} type="datetime-local" required/></label>}
export function OpenContingency({org}:{org:string}){
 return <CommandForm org={org} action="rndc_contingency.open" label="Preparar incidente para revisión" build={f=>({started_at:colombia(v(f,'start')),cause:'ministry_infrastructure',portal_unavailable:f.has('portal'),webservice_unavailable:f.has('service'),source_reference:v(f,'source'),evidence_reference:v(f,'evidence')})}>
 <DateField name="start" label="Inicio de la falla"/><label>Comunicado o referencia verificable del Ministerio<input name="source" required minLength={5} maxLength={300}/></label><label>Soporte de la indisponibilidad<input name="evidence" required minLength={5} maxLength={300}/></label>
 <label className="confirm"><input name="portal" type="checkbox" required/>Portal interactivo no disponible.</label><label className="confirm"><input name="service" type="checkbox" required/>Webservice no disponible.</label><label className="confirm"><input type="checkbox" required/>La causa es atribuible al Ministerio, no a nuestro equipo, red o ERP. Verifiqué el procedimiento oficial.</label>
 </CommandForm>
}
export function ReviewContingency({org,id,decision,report=false}:{org:string;id:string;decision:'active'|'approved'|'rejected';report?:boolean}){
 return <CommandForm org={org} action={report?'rndc_contingency.report_review':'rndc_contingency.review'} label={decision==='rejected'?'Rechazar':report?'Aprobar evidencia de reporte':'Activar control de contingencia'} build={f=>({id,decision,note:v(f,'note')})}><label>Justificación<textarea name="note" required minLength={5} maxLength={500}/></label><label className="confirm"><input type="checkbox" required/>Revisé los soportes externos. Esta decisión es interna.</label></CommandForm>
}
export function RestoreContingency({org,id}:{org:string;id:string}){
 return <CommandForm org={org} action="rndc_contingency.restore" label="Registrar restablecimiento" build={f=>({id,restored_at:colombia(v(f,'restored')),evidence_reference:v(f,'evidence')})}><DateField name="restored" label="Restablecimiento oficial"/><label>Soporte del restablecimiento<input name="evidence" required minLength={5} maxLength={300}/></label><p>El plazo máximo de referencia para regularización es 48 horas desde la hora de restablecimiento, no desde el registro en AgroDespacho.</p><label className="confirm"><input type="checkbox" required/>Confirmo la fecha y hora oficial.</label></CommandForm>
}
export function RegularizePacket({org,packet,stops}:{org:string;packet:string;stops:{stop_id:string;document_reference:string}[]}){
 return <CommandForm org={org} action="rndc_contingency.report" label="Registrar constancia de reporte" disabled={!stops.length} build={f=>({packet_id:packet,submitted_at:colombia(v(f,'submitted')),official_manifest_reference:v(f,'manifest').toUpperCase(),evidence_reference:v(f,'evidence'),official_stops:stops.map(s=>({stop_id:s.stop_id,official_reference:v(f,'ref_'+s.stop_id).toUpperCase(),evidence_reference:v(f,'ev_'+s.stop_id)}))})}>
 <DateField name="submitted" label="Fecha y hora del reporte externo"/><label>Referencia oficial del manifiesto<input name="manifest" required pattern="[A-Za-z0-9-]{3,80}"/></label><label>Constancia verificable de reporte<input name="evidence" required minLength={5} maxLength={300}/></label>
 {stops.map(s=><fieldset key={s.stop_id}><legend>Provisional {s.document_reference}</legend><label>Referencia oficial de remesa<input name={'ref_'+s.stop_id} required pattern="[A-Za-z0-9-]{3,100}"/></label><label>Soporte de remesa<input name={'ev_'+s.stop_id} required minLength={5} maxLength={300}/></label></fieldset>)}
 <p>También se registran reportes extemporáneos para su investigación. Este formulario no transmite información al Ministerio.</p><label className="confirm"><input type="checkbox" required/>Confirmo que las referencias corresponden al reporte efectuado.</label></CommandForm>
}
