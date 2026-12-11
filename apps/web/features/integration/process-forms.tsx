'use client'
import {useState} from 'react'
import {FinanceForm} from '../finance/forms'
export type StepDefinition={title:string;depends_on:number[];requires_review:boolean}
type Choice={user_id:string;label:string}
const emptyStep=():StepDefinition=>({title:'',depends_on:[],requires_review:false})
const val=(f:FormData,k:string)=>String(f.get(k)??'').trim()
export function ProcessTemplateForm({org,kind,version,initial,title}:{org:string;kind:string;version:number;initial?:StepDefinition[];title?:string}){
 const [steps,setSteps]=useState<StepDefinition[]>(initial?.length?initial:[emptyStep()])
 function change(i:number,patch:Partial<StepDefinition>){setSteps(rows=>rows.map((r,j)=>j===i?{...r,...patch}:r))}
 function remove(i:number){setSteps(rows=>rows.filter((_,j)=>j!==i).map(r=>({...r,depends_on:r.depends_on.filter(p=>p!==i+1).map(p=>p>i+1?p-1:p)})))}
 return <FinanceForm org={org} action="process.publish" label="Publicar nueva versión" submitDisabled={steps.some(s=>s.title.trim().length<3)} build={f=>({rule_kind:kind,title:val(f,'title'),expected_version:version,definition:steps.map(s=>({...s,title:s.title.trim()}))})}>
 <label>Nombre del flujo<input name="title" required minLength={3} maxLength={120} defaultValue={title??''}/></label>
 <div className="nx-trip-facts" role="status"><div><small>Pasos definidos</small><strong>{steps.length} / 12</strong></div><div><small>Con revisión independiente</small><strong>{steps.filter(s=>s.requires_review).length}</strong></div><div><small>Sin nombre válido</small><strong>{steps.filter(s=>s.title.trim().length<3).length}</strong></div></div>
 {steps.map((s,i)=><div className="op-record" key={i}><h4>Paso {i+1}</h4><label>Actividad<input required minLength={3} maxLength={120} value={s.title} onChange={e=>change(i,{title:e.target.value})}/></label>
 <label className="confirm"><input type="checkbox" checked={s.requires_review} onChange={e=>change(i,{requires_review:e.target.checked})}/>Exigir revisión independiente</label>
 {i>0&&<fieldset><legend>Dependencias previas</legend>{steps.slice(0,i).map((prev,j)=><label className="confirm" key={j}><input type="checkbox" checked={s.depends_on.includes(j+1)} onChange={e=>change(i,{depends_on:e.target.checked?[...s.depends_on,j+1].sort((a,b)=>a-b):s.depends_on.filter(p=>p!==j+1)})}/>{j+1}. {prev.title||'Actividad sin nombre'}</label>)}</fieldset>}
 {steps.length>1&&<button type="button" onClick={()=>{if(window.confirm('¿Quitar el paso y actualizar sus dependencias?'))remove(i)}}>Quitar paso</button>}</div>)}
 <button type="button" disabled={steps.length>=12} onClick={()=>setSteps(s=>[...s,{...emptyStep(),depends_on:[s.length]}])}>Añadir paso</button>
 <p>Las versiones anteriores y los procesos iniciados se conservan. Los pasos son tareas internas; no ejecutan pagos, cambios de inventario ni emisiones fiscales.</p><label className="confirm"><input type="checkbox" required/>Confirmo la publicación para nuevas tareas.</label></FinanceForm>
}
export function ProcessRetire({org,id}:{org:string;id:string}){return <FinanceForm org={org} action="process.retire" label="Retirar plantilla" build={()=>({id})}><label className="confirm"><input type="checkbox" required/>No iniciar nuevos procesos con esta versión.</label></FinanceForm>}
export function ProcessAttach({org,taskId}:{org:string;taskId:string}){return <FinanceForm org={org} action="process.attach" label="Iniciar flujo vigente" build={()=>({task_id:taskId})}><p>Se utilizará la plantilla activa de esta alerta.</p></FinanceForm>}
type StepProps={org:string;id:string;position:number;revision:number}
export function ProcessAssign({org,id,position,revision,choices,assigned}:StepProps&{choices:Choice[];assigned:string|null}){
 return <FinanceForm org={org} action="process.assign" label="Asignar paso" disabled={!choices.some(c=>c.user_id!==assigned)} build={f=>({id,position,revision,assignee:val(f,'assignee'),note:val(f,'note')})}><label>Responsable<select name="assignee" required defaultValue=""><option value="">Seleccionar</option>{choices.filter(c=>c.user_id!==assigned).map(c=><option key={c.user_id} value={c.user_id}>{c.label}</option>)}</select></label><label>Motivo<textarea name="note" required minLength={5} maxLength={500}/></label></FinanceForm>
}
export function ProcessSubmit({org,id,position,revision,review}:StepProps&{review:boolean}){
 return <FinanceForm org={org} action="process.submit" label={review?'Enviar a revisión':'Completar paso'} build={f=>({id,position,revision,note:val(f,'note')})}><label>Resultado o evidencia<textarea name="note" required minLength={5} maxLength={500}/></label><label className="confirm"><input type="checkbox" required/>Confirmo la actividad realizada.</label></FinanceForm>
}
export function ProcessReview({org,id,position,revision}:StepProps){
 return <FinanceForm org={org} action="process.review" label="Registrar decisión" build={f=>({id,position,revision,note:val(f,'note'),decision:val(f,'decision')})}><label>Decisión<select name="decision"><option value="approve">Aprobar paso</option><option value="reject">Devolver a responsable</option></select></label><label>Justificación<textarea name="note" required minLength={5} maxLength={500}/></label><label className="confirm"><input type="checkbox" required/>Confirmo la revisión independiente.</label></FinanceForm>
}
export function ProcessCancel({org,id,revision}:{org:string;id:string;revision:number}){
 return <FinanceForm org={org} action="process.cancel" label="Cancelar proceso" build={f=>({id,revision,note:val(f,'note')})}><label>Motivo de cancelación<textarea name="note" required minLength={5} maxLength={500}/></label><label className="confirm"><input type="checkbox" required/>Conservar el historial sin completar el proceso ni alterar su origen.</label></FinanceForm>
}
