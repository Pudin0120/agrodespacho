'use client'
import {FinanceForm} from '../../finance/forms'
type Common={org:string;id:string;revision:number}
const note=(f:FormData)=>String(f.get('note')??'').trim()
const Note=()=> <label>Justificación o evidencia de seguimiento<textarea name="note" required minLength={10} maxLength={1000}/></label>
export function IncidentOpen({org,simulationId}:{org:string;simulationId:string}){
 return <FinanceForm org={org} action="incident.open" label="Abrir incidencia" build={f=>({simulation_id:simulationId,note:note(f)})}><Note/></FinanceForm>
}
export function IncidentAssign({org,id,revision,user,admin}:Common&{user:string;admin:boolean}){
 return <FinanceForm org={org} action="incident.assign" label="Asignar responsable" build={f=>({id,revision,assignee:admin?String(f.get('assignee')??'').trim():user,note:note(f)})}>{admin?<label>Identificador de usuario responsable<input name="assignee" defaultValue={user} required pattern="[0-9a-fA-F-]{36}" maxLength={36}/></label>:<p>Asumir investigación personalmente.</p>}<Note/></FinanceForm>
}
export function IncidentNote({org,id,revision}:Common){
 return <FinanceForm org={org} action="incident.note" label="Registrar seguimiento" build={f=>({id,revision,note:note(f)})}><Note/></FinanceForm>
}
export function IncidentPropose({org,id,revision}:Common){
 return <FinanceForm org={org} action="incident.propose" label="Proponer resolución" build={f=>({id,revision,note:note(f),resolution_kind:String(f.get('kind')??'')})}><label>Resultado<select name="kind" required><option value="reconciled">Conciliado en el ensayo</option><option value="documented_rejection">Rechazo documentado</option><option value="documented_exhaustion">Agotamiento documentado</option><option value="abandoned">Operación cancelada o invalidada</option></select></label><Note/><label className="confirm"><input type="checkbox" required/>La resolución es interna y coincide con el estado comprobable del ensayo.</label></FinanceForm>
}
export function IncidentReview({org,id,revision}:Common){
 return <FinanceForm org={org} action="incident.review" label="Registrar decisión independiente" build={f=>({id,revision,note:note(f),decision:String(f.get('decision')??'')})}><label>Decisión<select name="decision"><option value="approve">Aprobar cierre</option><option value="reject">Devolver a investigación</option></select></label><Note/><label className="confirm"><input type="checkbox" required/>Confirmo la revisión de la evidencia y el estado de origen.</label></FinanceForm>
}
