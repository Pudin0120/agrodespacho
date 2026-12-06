'use client'
import {FinanceForm} from '../finance/forms'
export type Rule={id:string;kind:string;enabled:boolean;interval_minutes:number;threshold_days:number;revision:number;next_run_at:string;last_run_at:string|null;last_result:string|null}
export function RuleConfiguration({org,kind,rule}:{org:string;kind:string;rule?:Rule}){
 const hasDays=['receivable_overdue','fiscal_due','dispatch_overdue'].includes(kind)
 return <FinanceForm org={org} action="automation.configure" label="Guardar regla" build={f=>({kind,revision:rule?.revision??0,enabled:f.get('enabled')==='on',interval_minutes:Number(f.get('interval')),threshold_days:hasDays?Number(f.get('threshold')):0})}>
 <label className="confirm"><input name="enabled" type="checkbox" defaultChecked={rule?.enabled??false}/>Habilitar ejecución automática</label>
 <label>Frecuencia<select name="interval" defaultValue={rule?.interval_minutes??60}><option value="15">15 minutos</option><option value="60">1 hora</option><option value="360">6 horas</option><option value="1440">24 horas</option></select></label>
 {hasDays&&<label>{kind==='fiscal_due'?'Anticipación en días':'Días de tolerancia'}<input name="threshold" type="number" min={0} max={30} step={1} defaultValue={rule?.threshold_days??(kind==='fiscal_due'?7:0)} required/></label>}
 <p>La regla solo registra alertas. No efectúa cobros, pagos, despachos ni emisiones.</p></FinanceForm>
}
export function RuleRun({org,rule}:{org:string;rule:Rule}){
 return <FinanceForm org={org} action="automation.run" label="Solicitar evaluación ahora" disabled={!rule.enabled} build={()=>({id:rule.id,revision:rule.revision})}><p>Consulta el resultado real en el historial de ejecuciones.</p></FinanceForm>
}
export function AlertAcknowledge({org,id,revision}:{org:string;id:string;revision:number}){
 return <FinanceForm org={org} action="automation.acknowledge" label="Registrar seguimiento" build={f=>({id,revision,note:String(f.get('note')??'').trim()})}><label>Seguimiento<textarea name="note" required minLength={5} maxLength={500}/></label><label className="confirm"><input type="checkbox" required/>Confirmo que revisé la alerta. Esto no resuelve la condición de origen.</label></FinanceForm>
}
