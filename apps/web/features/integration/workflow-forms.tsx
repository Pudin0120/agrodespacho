'use client'
import {FinanceForm} from '../finance/forms'
type Member={user_id:string;label:string}
export function WorkflowAssign({org,id,revision,assignee,choices}:{org:string;id:string;revision:number;assignee:string|null;choices:Member[]}){
 return <FinanceForm org={org} action="workflow.assign" label="Asignar responsable" disabled={!choices.some(m=>m.user_id!==assignee)} build={f=>({id,revision,assignee:String(f.get('assignee')??''),note:String(f.get('note')??'').trim()})}><label>Responsable<select name="assignee" required defaultValue=""><option value="">Seleccionar</option>{choices.filter(m=>m.user_id!==assignee).map(m=><option key={m.user_id} value={m.user_id}>{m.label}</option>)}</select></label><label>Motivo<textarea name="note" required minLength={5} maxLength={500}/></label></FinanceForm>
}
export function WorkflowProgress({org,id,revision,start=false}:{org:string;id:string;revision:number;start?:boolean}){
 return <FinanceForm org={org} action={start?'workflow.start':'workflow.note'} label={start?'Iniciar seguimiento':'Registrar avance'} build={f=>({id,revision,note:String(f.get('note')??'').trim()})}><label>Registro de seguimiento<textarea name="note" required minLength={5} maxLength={500}/></label></FinanceForm>
}
export function WorkflowRead({org,id}:{org:string;id:string}){
 return <FinanceForm org={org} action="workflow.read" label="Marcar como leída" build={()=>({id})}><span>Confirma la lectura de este aviso.</span></FinanceForm>
}
