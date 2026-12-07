import Link from 'next/link'
import {NexusAreaIcon} from '../navigation/nexus-area-icon'
import {capacityView,tripStages,planningDays} from './logistics-model.mjs'
const nf=new Intl.NumberFormat('es-CO',{maximumFractionDigits:3})
const percent=new Intl.NumberFormat('es-CO',{maximumFractionDigits:1})
const statusLabels:Record<string,string>={reserved:'Reservado',in_transit:'En tránsito',delivered:'Entregado',delivered_with_exceptions:'Entregado con novedades',cancelled:'Cancelado',available:'Disponible',conditional:'Condicionado',blocked:'Bloqueado',inactive:'No habilitado',ready:'Sin bloqueo técnico registrado',maintenance:'Mantenimiento abierto',inspection_failed:'Inspección no conforme',documents_unavailable:'Documentación no disponible',due:'Preventivo pendiente',baseline_required:'Mantenimiento base pendiente',current:'Intervalo no vencido',not_configured:'Sin política preventiva'}
const statusTones:Record<string,string>={reserved:'warning',in_transit:'info',delivered:'success',delivered_with_exceptions:'warning',cancelled:'danger',available:'success',conditional:'warning',blocked:'danger',inactive:'neutral',ready:'success',maintenance:'warning',inspection_failed:'danger',documents_unavailable:'warning',due:'warning',baseline_required:'warning',current:'success',not_configured:'neutral'}
export function LogisticsStatus({status,label}:{status:string;label?:string}){
 return <span className="nx-op-record-status" data-tone={statusTones[status]??'neutral'}><span className="nx-op-status-dot" aria-hidden="true"/>{label??statusLabels[status]??status}</span>
}
export function CapacityGauge({weight,capacity,label='Capacidad de carga'}:{weight:unknown;capacity:unknown;label?:string}){
 const v=capacityView(weight,capacity)
 return <div className="nx-log-capacity" data-state={v?.state??'unknown'}><div className="nx-log-capacity-heading"><span>{label}</span><strong>{v?percent.format(v.ratio)+'%':'—'}</strong></div>{v?<><div className="nx-log-capacity-track" aria-hidden="true"><span style={{width:v.fill+'%'}}/></div><progress className="nx-log-sr" value={v.fill} max={100} aria-label={label+' utilizada: '+percent.format(v.ratio)+'%'}/><div className="nx-log-capacity-values"><span>{nf.format(v.kg)} / {nf.format(v.capacity)} kg</span><span>{v.excess>0?nf.format(v.excess)+' kg de exceso':nf.format(v.remaining)+' kg libres'}</span></div></>:<p className="muted">Capacidad o peso sin confirmar.</p>}</div>
}
export function DispatchProgress({status}:{status:string}){
 const stages=tripStages(status)
 return <section className="nx-log-progress" aria-label="Estado del viaje"><div className="nx-log-section-head"><h3>Estado registrado del despacho</h3><LogisticsStatus status={status}/></div>{stages.length?<ol>{stages.map((s,i)=><li key={s.key} data-state={s.state} aria-current={s.state==='current'?'step':undefined}><span className="nx-log-step-dot" aria-hidden="true">{s.state==='passed'?'✓':i+1}</span><span>{s.label}<small>{s.state==='passed'?'Etapa anterior':s.state==='current'?'Estado actual':'Pendiente'}</small></span></li>)}</ol>:<p className="muted">{status==='cancelled'?'El viaje fue cancelado. No se infieren etapas completadas.':'No hay una secuencia disponible para este estado.'}</p>}{status==='delivered_with_exceptions'&&<p className="muted">La entrega quedó registrada con novedades. Consulta los resultados de carga.</p>}</section>
}
export function DraftOverview({stops,items,weight,capacity,issues,availabilityReady,completed}:{stops:number;items:number;weight:number;capacity:number;issues:string[];availabilityReady:boolean;completed:boolean}){
 return <section className="nx-log-draft" aria-label="Resumen de preparación del despacho"><div className="nx-log-section-head"><div><span className="nx-kicker">NEXUS / DISPATCH STUDIO</span><h3>Preparación del viaje</h3></div><LogisticsStatus status={completed?'delivered':issues.length?'conditional':'available'} label={completed?'Registro confirmado':issues.length?'Datos por revisar':'Validaciones del borrador completas'}/></div><div className="nx-log-draft-grid"><div><span>Destinos</span><strong>{nf.format(stops)}</strong></div><div><span>Cargas</span><strong>{nf.format(items)}</strong></div><div><span>Peso capturado</span><strong>{nf.format(weight)} <small>kg</small></strong></div><div><span>Disponibilidad</span><strong className="nx-log-small-value">{availabilityReady?'Consultada':'Sin confirmar'}</strong></div></div><CapacityGauge weight={weight} capacity={capacity}/><p className="nx-log-draft-note">{issues.length?issues.length+' requisitos de validación por resolver. Revisa la sección final.':'El servidor vuelve a validar recursos y existencias antes de reservar. Completa los campos obligatorios y revisa la confirmación.'}</p></section>
}
export function PlanningStrip({day,today,last,href}:{day:string;today:string;last:string;href:(day:string)=>string}){
 const days=planningDays(day,today,last)
 const dayFormat=new Intl.DateTimeFormat('es-CO',{weekday:'short',timeZone:'UTC'})
 const monthFormat=new Intl.DateTimeFormat('es-CO',{month:'short',timeZone:'UTC'})
 return <nav className="nx-log-calendar" aria-label="Seleccionar fecha de planificación">{days.map(d=>{const date=new Date(d+'T00:00:00Z');return <Link key={d} href={href(d)} aria-current={day===d?'date':undefined}><span>{dayFormat.format(date)}</span><strong>{date.getUTCDate()}</strong><small>{monthFormat.format(date)}{d===today?' · Hoy':''}</small></Link>})}</nav>
}
export function ResourceCard({label,status,capacity,kind}:{label:string;status:string;capacity:number|string|null;kind:string}){
 return <article className="nx-log-resource"><span className="nx-op-record-icon"><NexusAreaIcon area={kind==='vehicle'?'transport':'admin'}/></span><div><strong>{label}</strong><p>{capacity===null?'':nf.format(Number(capacity))+' kg de capacidad registrada'}</p><LogisticsStatus status={status}/>{status==='conditional'&&<p className="muted">Sujeto a finalizar el viaje actual.</p>}</div></article>
}
