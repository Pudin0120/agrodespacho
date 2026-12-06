'use client'
import {FinanceForm} from '../finance/forms'
export function IdentityEnqueue({org,id}:{org:string;id:string}){
 return <FinanceForm org={org} action="identity.enqueue" label="Solicitar comparación protegida" build={()=>({evidence_id:id,authorized:true})}><p>Solo se conservarán resultados de coincidencia. Verifica que exista una finalidad y autorización aplicables al tratamiento del documento y que el equipo local esté autorizado.</p><label className="confirm"><input required type="checkbox"/>Confirmo que este tratamiento es necesario y está autorizado.</label></FinanceForm>
}
export function IdentityReview({org,id,license,approve}:{org:string;id:string;license:boolean;approve:boolean}){
 return <FinanceForm org={org} action="identity.review" label={approve?'Aprobar comprobación manual':'Rechazar comprobación'} build={f=>({id,decision:approve?'approved':'rejected',original_checked:true,number_confirmed:approve&&f.get('number')==='on',license_confirmed:approve&&license&&f.get('license')==='on'})}><p>Abre el original y compara con el expediente real. Los indicadores OCR no prueban autenticidad, identidad ni validez legal. No ingreses números ni transcribas datos personales en esta pantalla.</p><label className="confirm"><input required type="checkbox"/>Revisé el documento original.</label>{approve&&<><label className="confirm"><input name="number" required type="checkbox"/>Confirmé manualmente la identidad y el número completo contra el catálogo.</label>{license&&<label className="confirm"><input name="license" required type="checkbox"/>Confirmé la categoría y la fecha de vencimiento contra el catálogo.</label>}</>}</FinanceForm>
}
export function IdentityCancel({org,id}:{org:string;id:string}){
 return <FinanceForm org={org} action="identity.cancel" label="Cancelar solicitud pendiente" build={()=>({id})}><label className="confirm"><input type="checkbox" required/>Confirmo la cancelación de esta solicitud.</label></FinanceForm>
}
