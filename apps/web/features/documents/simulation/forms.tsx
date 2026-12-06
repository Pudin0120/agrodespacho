'use client'
import {FinanceForm} from '../../finance/forms'
export const scenarios=[['accept','Aceptación simulada'],['reject','Rechazo simulado'],['retry_then_accept','Fallo temporal, luego aceptación'],['uncertain','Respuesta incierta; conciliación independiente'],['retry_exhausted','Agotamiento de reintentos']] as const
export function SimulationCreate({org,queueId}:{org:string;queueId:string}){
 return <FinanceForm org={org} action="simulation.create" label="Crear ensayo local" build={f=>({queue_id:queueId,scenario:String(f.get('scenario'))})}><label>Escenario de prueba<select name="scenario">{scenarios.map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label><label className="confirm"><input type="checkbox" required/>Confirmo que es una simulación sin transmisión, sin firma y sin validez fiscal.</label></FinanceForm>
}
export function SimulationRun({org,id,disabled}:{org:string;id:string;disabled:boolean}){
 return <FinanceForm org={org} action="simulation.run" label="Ejecutar intento local" disabled={disabled} build={()=>({id})}><p>Se verifica la huella del documento y se ejecuta el escenario seleccionado. No se realiza ninguna solicitud externa.</p></FinanceForm>
}
export function SimulationReview({org,id}:{org:string;id:string}){
 return <FinanceForm org={org} action="simulation.reconcile" label="Conciliar resultado simulado" build={f=>({id,decision:String(f.get('decision')),reason:String(f.get('reason')??'').trim()})}><label>Resultado de la verificación simulada<select name="decision"><option value="accept">Aceptación simulada</option><option value="reject">Rechazo simulado</option></select></label><label>Justificación del ensayo<textarea name="reason" minLength={5} maxLength={500} required/></label><label className="confirm"><input type="checkbox" required/>He comprobado el escenario local. Esta decisión no certifica una respuesta fiscal real.</label></FinanceForm>
}
export function SimulationCancel({org,id}:{org:string;id:string}){
 return <FinanceForm org={org} action="simulation.cancel" label="Cancelar ensayo" build={f=>({id,reason:String(f.get('reason')??'').trim()})}><label>Motivo<textarea name="reason" required minLength={5} maxLength={500}/></label><label className="confirm"><input type="checkbox" required/>Cancelar únicamente la ejecución de prueba.</label></FinanceForm>
}
