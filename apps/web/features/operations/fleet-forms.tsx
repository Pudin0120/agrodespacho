'use client'
import {useState} from 'react'
import {CommandForm} from './forms'
const v=(f:FormData,k:string)=>String(f.get(k)??'').trim()
export type FleetStatus={vehicle_id:string;plate:string;vehicle_type:string;active:boolean;profile_revision:number|null;interval_km:number|null;interval_days:number|null;require_documents:boolean;odometer_km:number|null;reading_date:string|null;last_preventive_on:string|null;last_preventive_km:number|null;next_service_on:string|null;next_service_km:number|null;preventive_status:string;inspection_passed:boolean|null;inspected_on:string|null;readiness:string;recorded_maintenance_cost:number;currency_code:string}
export function FleetConfigure({org,vehicle}:{org:string;vehicle:FleetStatus}){
 return <CommandForm org={org} action="fleet.configure" label="Guardar política de mantenimiento" build={f=>({vehicle_id:vehicle.vehicle_id,revision:vehicle.profile_revision??0,interval_km:v(f,'km'),interval_days:v(f,'days'),require_documents:f.get('docs')==='on'})}>
 <label>Intervalo preventivo (km, opcional)<input name="km" type="number" min={100} max={200000} step={1} defaultValue={vehicle.interval_km??''}/></label>
 <label>Intervalo preventivo (días, opcional)<input name="days" type="number" min={1} max={730} step={1} defaultValue={vehicle.interval_days??''}/></label>
 <label className="confirm"><input name="docs" type="checkbox" defaultChecked={vehicle.require_documents}/>Exigir matrícula, seguro y revisión vehicular aprobados y vigentes en el expediente interno.</label>
 <p>Configura los intervalos según el fabricante, el uso y el técnico responsable. Se requiere por lo menos un intervalo o control documental. Un vencimiento preventivo es una advertencia; una orden abierta, una inspección fallida o la falta de documentación exigida bloquean la operación.</p></CommandForm>
}
export function FleetReading({org,vehicle,today}:{org:string;vehicle:FleetStatus;today:string}){
 return <CommandForm org={org} action="fleet.reading" label="Registrar kilometraje" build={f=>({vehicle_id:vehicle.vehicle_id,date:v(f,'date'),odometer_km:v(f,'km'),note:v(f,'note')})}>
 <label>Fecha<input type="date" name="date" required min={vehicle.reading_date??'2000-01-01'} max={today} defaultValue={today}/></label><label>Odómetro total (km)<input name="km" type="number" min={vehicle.odometer_km??0} max={9999999} step={1} required defaultValue={vehicle.odometer_km??''}/></label><label>Observación<textarea name="note" minLength={5} maxLength={500} required/></label><p>Las lecturas son acumuladas y no se sobrescriben.</p></CommandForm>
}
export function FleetWorkOpen({org,vehicle,today}:{org:string;vehicle:FleetStatus;today:string}){
 return <CommandForm org={org} action="fleet.work_open" label="Abrir orden y bloquear vehículo" build={f=>({vehicle_id:vehicle.vehicle_id,date:today,kind:v(f,'kind'),note:v(f,'note')})}>
 <label>Tipo<select name="kind"><option value="preventive">Preventivo</option><option value="corrective">Correctivo</option></select></label><label>Descripción del trabajo o falla<textarea name="note" required minLength={5} maxLength={500}/></label><p>La orden abierta bloquea nuevas asignaciones y salidas. No cancela reservas existentes.</p><label className="confirm"><input type="checkbox" required/>Confirmo la inmovilización operativa.</label></CommandForm>
}
export function FleetWorkComplete({org,id,revision,today,opened,vehicle}:{org:string;id:string;revision:number;today:string;opened:string;vehicle:FleetStatus}){
 return <CommandForm org={org} action="fleet.work_complete" label="Cerrar mantenimiento realizado" build={f=>({id,revision,date:v(f,'date'),odometer_km:v(f,'km'),cost:v(f,'cost'),provider_reference:v(f,'reference'),note:v(f,'note')})}>
 <label>Fecha de finalización<input name="date" type="date" required min={vehicle.reading_date&&vehicle.reading_date>opened?vehicle.reading_date:opened} max={today} defaultValue={today}/></label>
 <label>Odómetro total (km)<input name="km" type="number" required min={vehicle.odometer_km??0} max={9999999} step={1} defaultValue={vehicle.odometer_km??''}/></label>
 <label>Costo real ({vehicle.currency_code})<input name="cost" inputMode="decimal" pattern="[0-9]{1,12}(\\.[0-9]{1,2})?" required/></label><label>Referencia de taller o comprobante<input name="reference" maxLength={180}/></label><label>Trabajos efectuados y resultado<textarea name="note" minLength={5} maxLength={500} required/></label><p>El costo es un registro operativo, no un pago ni un comprobante contable. Una inspección fallida continúa bloqueando el vehículo hasta una nueva inspección aprobada.</p><label className="confirm"><input type="checkbox" required/>Confirmo la ejecución real del mantenimiento.</label></CommandForm>
}
export function FleetWorkCancel({org,id,revision,today}:{org:string;id:string;revision:number;today:string}){
 return <CommandForm org={org} action="fleet.work_cancel" label="Cancelar orden preventiva" build={f=>({id,revision,date:today,note:v(f,'note')})}><label>Motivo<textarea name="note" required minLength={5} maxLength={500}/></label><label className="confirm"><input type="checkbox" required/>Confirmo la cancelación; no se registra mantenimiento realizado.</label></CommandForm>
}
const checks=[['brakes','Frenos'],['tires','Llantas'],['lights','Luces'],['steering','Dirección'],['fluid_leaks_clear','Ausencia de fugas de fluidos']] as const
export function FleetInspection({org,vehicle,today}:{org:string;vehicle:FleetStatus;today:string}){
 const [answers,setAnswers]=useState<Record<string,string>>({}),evaluated=checks.filter(([k])=>['pass','fail'].includes(answers[k])).length,failed=checks.filter(([k])=>answers[k]==='fail').length
 return <CommandForm org={org} action="fleet.inspect" label="Registrar inspección interna" submitDisabled={evaluated!==checks.length} build={f=>({vehicle_id:vehicle.vehicle_id,date:today,note:v(f,'note'),...Object.fromEntries(checks.map(([k])=>[k,v(f,k)==='pass']))})}>
 {checks.map(([k,label])=><label key={k}>{label}<select name={k} required value={answers[k]??''} onChange={e=>setAnswers(old=>({...old,[k]:e.target.value}))}><option value="">Sin evaluar</option><option value="pass">Conforme</option><option value="fail">No conforme</option></select></label>)}<div className="nx-trip-facts" role="status"><div><small>Evaluados</small><strong>{evaluated} / {checks.length}</strong></div><div><small>No conformes</small><strong>{failed}</strong></div><div><small>Resultado propuesto</small><strong>{failed?'No conforme':evaluated===checks.length?'Conforme':'Pendiente'}</strong></div></div><label>Observaciones de la inspección<textarea name="note" required minLength={5} maxLength={500}/></label><p>Cualquier criterio no conforme bloquea la operación. Este control interno no sustituye una revisión técnico-mecánica ni certifica la seguridad del vehículo.</p><label className="confirm"><input type="checkbox" required/>Confirmo que se verificaron físicamente todos los criterios.</label></CommandForm>
}
