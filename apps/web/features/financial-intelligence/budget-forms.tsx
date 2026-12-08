'use client'
import {MutationForm} from '../../lib/mutation-form'
import {budgetOperation} from './budget-actions'
import {useRouter} from 'next/navigation'
export function BudgetProposalForm({org,scenario,revision,title,predecessor}:{org:string;scenario:string;revision:string;title:string;predecessor:string|null}){
 const router=useRouter()
 return <MutationForm org={org} action="fi.budget.propose" execute={budgetOperation} label="Presentar para aprobación" onConfirmed={id=>router.push('/finance/intelligence/budgets?'+new URLSearchParams({org,budget:id}))} build={f=>({scenario_id:scenario,scenario_revision_id:revision,replaces_budget_id:predecessor,title:String(f.get('title')??'').trim(),note:String(f.get('note')??'').trim()})}>
 <label>Nombre del presupuesto<input name="title" defaultValue={title} minLength={3} maxLength={120} required/></label><label>Justificación<textarea name="note" minLength={5} maxLength={500} required/></label><label className="confirm"><input type="checkbox" required/>Confirmo que se fija esta revisión exacta y su horizonte. Presentar no significa aprobar ni contabilizar.</label>
 </MutationForm>
}
export function BudgetDecisionForm({org,id,canReview,canApprove,canWithdraw}:{org:string;id:string;canReview:boolean;canApprove:boolean;canWithdraw:boolean}){
 return <MutationForm org={org} action="fi.budget.decide" execute={budgetOperation} label="Registrar decisión" disabled={!canReview&&!canWithdraw} build={f=>({id,decision:String(f.get('decision')??''),note:String(f.get('note')??'').trim()})}>
 <label>Decisión<select name="decision" required defaultValue=""><option value="">Seleccionar</option>{canReview&&canApprove&&<option value="approved">Aprobar presupuesto</option>}{canReview&&<option value="rejected">Rechazar propuesta</option>}{canWithdraw&&<option value="withdrawn">Retirar mi propuesta</option>}</select></label><label>Motivo de la decisión<textarea name="note" minLength={5} maxLength={500} required/></label><label className="confirm"><input type="checkbox" required/>He revisado los datos, riesgos y alcance. La decisión es permanente y no registra operaciones contables.</label>
 </MutationForm>
}
