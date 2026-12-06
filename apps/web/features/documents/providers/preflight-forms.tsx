'use client'
import {FinanceForm} from '../../finance/forms'
type Candidate={id:string;display_name:string;provider_code:string;revision:number}
export function PreflightCreate({org,queueId,providers}:{org:string;queueId:string;providers:Candidate[]}){
 return <FinanceForm org={org} action="preflight.create" label="Preparar manifiesto interno" disabled={!providers.length} build={f=>({queue_id:queueId,provider_id:String(f.get('provider')??'')})}><label>Proveedor revisado de pruebas<select name="provider" required defaultValue=""><option value="">Seleccionar</option>{providers.map(p=><option key={p.id} value={p.id}>{p.display_name} · {p.provider_code} · v{p.revision}</option>)}</select></label><label className="confirm"><input type="checkbox" required/>Confirmo que la preparación es interna y no autoriza ninguna transmisión.</label></FinanceForm>
}
export function PreflightDecision({org,id,revision,cancel=false}:{org:string;id:string;revision:number;cancel?:boolean}){
 return <FinanceForm org={org} action={cancel?'preflight.cancel':'preflight.decide'} label={cancel?'Cancelar manifiesto':'Registrar revisión'} build={f=>({id,revision,reason:String(f.get('reason')??'').trim(),...(cancel?{}:{decision:String(f.get('decision'))})})}>{!cancel&&<label>Decisión<select name="decision"><option value="reviewed">Revisión interna favorable</option><option value="rejected">Rechazar</option></select></label>}<label>Justificación<textarea name="reason" required minLength={10} maxLength={500}/></label><label className="confirm"><input type="checkbox" required/>Confirmo la operación sin emisión fiscal ni validación externa.</label></FinanceForm>
}

export function PreflightRoute({org,id,revision}:{org:string;id:string;revision:number}){
 return <FinanceForm org={org} action="adapter.route" label="Vincular y preparar ejecución local" build={f=>({id,revision,scenario:String(f.get('scenario')??'')})}><label>Escenario del adaptador instalado<select name="scenario" required><option value="accept">Aceptación simulada</option><option value="reject">Rechazo simulado</option><option value="retry_then_accept">Fallo temporal y reintento</option><option value="uncertain">Resultado incierto y conciliación</option><option value="retry_exhausted">Agotamiento de intentos</option></select></label><label className="confirm"><input type="checkbox" required/>Confirmo que se vinculará el manifiesto revisado al adaptador local y no se transmitirán datos al proveedor.</label></FinanceForm>
}
