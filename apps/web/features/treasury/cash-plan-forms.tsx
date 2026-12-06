'use client'
import {FinanceForm} from '../finance/forms'
export function CashPlanCreate({org,kind,id,today,balance}:{org:string;kind:string;id:string;today:string;balance:number|string}){
 const max=new Date(Date.parse(today+'T00:00:00Z')+365*86400000).toISOString().slice(0,10)
 return <FinanceForm org={org} action="cash_plan.create" label="Proponer programación" build={f=>({source_kind:kind,source_id:id,scheduled_date:String(f.get('date')??''),amount:String(f.get('amount')??''),note:String(f.get('note')??'').trim()})}><label>Fecha prevista<input type="date" name="date" required min={today} max={max} defaultValue={today}/></label><label>Importe previsto<input type="number" name="amount" min="0.01" max={balance} step="0.01" required/></label><label>Motivo o acuerdo<textarea name="note" minLength={5} maxLength={500} required/></label><p>Esta programación no constituye un pago ni cambia el vencimiento de la obligación.</p><label className="confirm"><input type="checkbox" required/>Confirmo el importe y fecha estimados.</label></FinanceForm>
}
export function CashPlanReview({org,id,decision}:{org:string;id:string;decision:'approved'|'rejected'|'cancelled'}){
 return <FinanceForm org={org} action={decision==='cancelled'?'cash_plan.cancel':'cash_plan.review'} label={decision==='approved'?'Aprobar programación':decision==='rejected'?'Rechazar programación':'Cancelar programación'} build={f=>({id,...(decision==='cancelled'?{}:{decision}),note:String(f.get('note')??'').trim()})}><label>Justificación<textarea name="note" minLength={5} maxLength={500} required/></label><label className="confirm"><input type="checkbox" required/>Confirmo la revisión de esta programación; no ejecuta dinero.</label></FinanceForm>
}
