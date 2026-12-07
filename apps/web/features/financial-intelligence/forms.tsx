'use client'
import {MutationForm} from '../../lib/mutation-form'
import {classificationOperation} from './actions'
import {taxonomy} from './foundation.mjs'
import type {ClosedAccount,MappingProposal} from './closed-ledger.mjs'
import {bucketLabels} from './labels'
import {formatFinancialAmount} from '../finance/financial-model.mjs'

export function ClassificationForm({org,period,accounts,suggestions,disabled,currency}:{org:string;period:string;accounts:ClosedAccount[];suggestions:MappingProposal[];disabled:boolean;currency:string}){
 const proposals=new Map(suggestions.map(s=>[s.account_id,s.bucket]))
 return <MutationForm org={org} action="fi.classification.create" label="Guardar versión para revisión" execute={classificationOperation} disabled={disabled||accounts.length>2000} build={f=>({period_id:period,note:String(f.get('note')??'').trim(),mappings:accounts.map(a=>({account_id:a.account_id,bucket:String(f.get('bucket:'+a.account_id)??'')}))})}>
  <p>Clasifica cada cuenta según su naturaleza financiera. Las sugerencias del libro son propuestas, no aprobaciones automáticas.</p>
  <div className="table-wrap"><table><thead><tr><th scope="col">Cuenta</th><th scope="col">Débitos acumulados</th><th scope="col">Créditos acumulados</th><th scope="col">Categoría de gestión</th></tr></thead><tbody>{accounts.map(a=><tr key={a.account_id}><th scope="row">{a.code} · {a.account_name}</th><td>{formatFinancialAmount(a.cumulative_debit,currency)}</td><td>{formatFinancialAmount(a.cumulative_credit,currency)}</td><td><select name={'bucket:'+a.account_id} required aria-label={'Categoría de '+a.code} defaultValue={proposals.get(a.account_id)??''}><option value="">Seleccionar categoría</option>{Object.entries(taxonomy).filter(([,c])=>c===a.account_class).map(([k])=><option key={k} value={k}>{bucketLabels[k]??k}</option>)}</select></td></tr>)}</tbody></table></div>
  <label>Justificación de la versión<textarea name="note" minLength={5} maxLength={500} required/></label><label className="confirm"><input type="checkbox" required/>Confirmo que he revisado todas las clasificaciones. Esta operación no modifica la contabilidad oficial.</label>
 </MutationForm>
}
export function ClassificationReview({org,version,disabled}:{org:string;version:string;disabled:boolean}){
 return <MutationForm org={org} action="fi.classification.review" execute={classificationOperation} label="Registrar decisión independiente" disabled={disabled} build={f=>({id:version,decision:String(f.get('decision')??''),note:String(f.get('note')??'').trim()})}>
  <label>Decisión<select name="decision" required defaultValue=""><option value="">Seleccionar</option><option value="approved">Aprobar</option><option value="rejected">Rechazar</option></select></label>
  <label>Motivo<textarea name="note" minLength={5} maxLength={500} required/></label><label className="confirm"><input type="checkbox" required/>He contrastado las cuentas, saldos y categorías de esta versión.</label>
 </MutationForm>
}
