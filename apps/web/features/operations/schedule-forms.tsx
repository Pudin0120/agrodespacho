'use client'
import {useState} from 'react'
import {CommandForm} from './forms'
import type {Availability} from './availability'
const v=(f:FormData,k:string)=>String(f.get(k)??'').trim()
export const availabilityLabels:Record<string,string>={available:'Disponible',conditional:'Condicionado a finalizar viaje actual',blocked:'Bloqueado',reserved:'Reservado',in_transit:'En tránsito',inactive:'Sin habilitación'}
export function ResourceBlock({org,today,resources}:{org:string;today:string;resources:Availability[]}){
 const [kind,setKind]=useState<'driver'|'vehicle'>('vehicle'),[start,setStart]=useState(today),[end,setEnd]=useState(today)
 const choices=resources.filter(r=>r.resource_kind===kind)
 return <CommandForm org={org} action="schedule.block" label="Registrar bloqueo" submitDisabled={!choices.length||!start||!end||start<today||end<start} build={f=>({[kind==='driver'?'driver_id':'vehicle_id']:v(f,'resource'),start_date:v(f,'start'),end_date:v(f,'end'),reason:v(f,'reason')})}><label>Tipo de recurso<select value={kind} onChange={e=>setKind(e.target.value as typeof kind)}><option value="vehicle">Vehículo</option><option value="driver">Conductor</option></select></label><label>Recurso<select key={kind} name="resource" required defaultValue=""><option value="">Seleccionar</option>{choices.map(r=><option value={r.resource_id} key={r.resource_id}>{r.label}</option>)}</select></label><label>Desde (inclusive)<input name="start" type="date" required min={today} value={start} onChange={e=>setStart(e.target.value)}/></label><label>Hasta (inclusive)<input name="end" type="date" required min={start>=today?start:today} value={end} onChange={e=>setEnd(e.target.value)}/></label><p role="status">{start&&end&&start>=today&&end>=start?Math.round((Date.parse(end+'T00:00:00Z')-Date.parse(start+'T00:00:00Z'))/86400000)+1+' días inclusive':'Revisa el rango de fechas.'}</p><label>Motivo<textarea name="reason" required minLength={5} maxLength={500}/></label><p>El bloqueo no cancela viajes ni libera reservas de mercancía. Si existe una asignación incompatible, debe resolverse primero.</p></CommandForm>
}
export function ReleaseBlock({org,id,revision}:{org:string;id:string;revision:number}){
 return <CommandForm org={org} action="schedule.release" label="Liberar bloqueo" build={f=>({id,revision,reason:v(f,'reason')})}><label>Justificación<textarea name="reason" required minLength={5} maxLength={500}/></label><label className="confirm"><input required type="checkbox"/>Confirmo que el recurso puede volver a programarse.</label></CommandForm>
}
export function Reschedule({org,id,revision,today,date}:{org:string;id:string;revision:number;today:string;date:string}){
 return <CommandForm org={org} action="schedule.reschedule" label="Reprogramar viaje" build={f=>({id,revision,scheduled_date:v(f,'date'),reason:v(f,'reason')})}><label>Nueva fecha<input name="date" required type="date" min={today} defaultValue={date>=today?date:today}/></label><label>Motivo<textarea name="reason" required minLength={5} maxLength={500}/></label><p>Las mercancías reservadas se mantienen. Se vuelven a comprobar capacidad, vigencia y disponibilidad.</p></CommandForm>
}
