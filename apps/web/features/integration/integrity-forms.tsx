'use client'
import {FinanceForm} from '../finance/forms'
const note=(f:FormData)=>String(f.get('note')??'').trim()
export function IntegrityOpen({org,kind,source}:{org:string;kind:string;source:string}){
 return <FinanceForm org={org} action="integrity.open" label="Abrir revisión" build={f=>({check_kind:kind,source_id:source,note:note(f)})}><label>Motivo y contexto<textarea name="note" required minLength={5} maxLength={1000}/></label></FinanceForm>
}
export function IntegrityFollowup({org,id,revision,resolve=false}:{org:string;id:string;revision:number;resolve?:boolean}){
 return <FinanceForm org={org} action={resolve?'integrity.resolve':'integrity.note'} label={resolve?'Confirmar resolución':'Registrar seguimiento'} build={f=>({id,revision,note:note(f)})}><label>{resolve?'Evidencia de resolución':'Observación'}<textarea name="note" required minLength={5} maxLength={1000}/></label>{resolve&&<label className="confirm"><input type="checkbox" required/>Confirmo que revisé la corrección realizada por los mecanismos autorizados del módulo original.</label>}</FinanceForm>
}
