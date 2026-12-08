'use client'
import {useId,useRef,useState,type ReactNode,type FormEvent} from 'react'
import {useRouter} from 'next/navigation'
import Link from 'next/link'
import {NexusButton} from '../features/design/primitives'
import type {MutationResult} from './command-execution'
type Payload=Record<string,unknown>
export type MutationFormProps={org:string;action:string;build:(f:FormData)=>Payload;children:ReactNode;label:string;disabled?:boolean;submitDisabled?:boolean;onConfirmed?:(id:string)=>void}
type Execute=(org:string,req:string,act:string,payload:Payload)=>Promise<MutationResult>
type Receipt={key:string;org:string}
export function MutationForm({org,action,build,children,label,disabled=false,submitDisabled=false,execute,onConfirmed}:{execute:Execute}&MutationFormProps){
 const router=useRouter(),pending=useRef<{key:string;payload:Payload;org:string;action:string}|null>(null),locked=useRef(false)
 const [busy,setBusy]=useState(false),[uncertain,setUncertain]=useState(false),[notice,setNotice]=useState<{ok:boolean;text:string;key?:string}|null>(null),[receipt,setReceipt]=useState<Receipt|null>(null)
 const [invalid,setInvalid]=useState(0),[copyStatus,setCopyStatus]=useState(''),[refreshWarning,setRefreshWarning]=useState(false),statusId=useId(),receiptId=useId()
 async function send(){
  if(locked.current||!pending.current)return
  const current=pending.current
  locked.current=true;setBusy(true);setNotice(null);setCopyStatus('');setRefreshWarning(false)
  try{
   const result=await execute(current.org,current.key,current.action,current.payload)
   if(result.ok){
    pending.current=null;setUncertain(false);setNotice({ok:true,text:'Solicitud registrada y confirmada. Registro: '+result.id,key:current.key})
    // A refresh or optional view callback cannot change the committed server result.
    try{router.refresh()}catch{setRefreshWarning(true)}
    try{onConfirmed?.(result.id)}catch{setRefreshWarning(true)}
   }
   else{setNotice({ok:false,text:result.message,key:current.key});setUncertain(result.retryable);if(!result.retryable)pending.current=null}
  }catch{setUncertain(true);setNotice({ok:false,text:'Resultado incierto. Reintenta la misma solicitud.',key:current.key})}
  finally{locked.current=false;setBusy(false)}
 }
 function invalidCount(form:HTMLFormElement){return form.querySelectorAll('input:invalid,select:invalid,textarea:invalid').length}
 function submit(e:FormEvent<HTMLFormElement>){
  e.preventDefault();if(locked.current||disabled||uncertain||submitDisabled)return
  setInvalid(0);setCopyStatus('')
  try{const payload=JSON.parse(JSON.stringify(build(new FormData(e.currentTarget)))) as Payload,key=crypto.randomUUID();pending.current={key,payload,org,action};setReceipt({key,org});void send()}
  catch{setNotice({ok:false,text:'No se pudo preparar la solicitud. Revisa los datos.'});setReceipt(null)}
 }
 async function copyReceipt(){
  if(!receipt)return
  try{await navigator.clipboard.writeText(receipt.key);setCopyStatus('Referencia copiada.')}catch{setCopyStatus('No se pudo copiar automáticamente. Selecciona la referencia para copiarla.')}
 }
 return <form className="operation-form nx-command-form" aria-busy={busy} onSubmit={submit} onInvalidCapture={e=>setInvalid(invalidCount(e.currentTarget))} onInput={e=>{if(invalid)setInvalid(invalidCount(e.currentTarget))}} onChange={e=>{if(invalid)setInvalid(invalidCount(e.currentTarget))}}>
 <fieldset disabled={busy||uncertain||disabled}>{children}<div className="nx-command-actions"><NexusButton type="submit" busy={busy} disabled={disabled||submitDisabled||uncertain} aria-describedby={invalid?statusId:undefined}>{busy?'Procesando…':label}</NexusButton>{(disabled||submitDisabled)&&!busy&&!uncertain&&<span className="nx-command-hint">Revisa los requisitos de esta operación para habilitarla.</span>}</div></fieldset>
 {invalid>0&&!busy&&!uncertain&&<div id={statusId} className="nx-command-feedback" data-state="invalid" role="alert"><strong>Revisa los campos del formulario</strong><p>{invalid} {invalid===1?'campo necesita':'campos necesitan'} atención. El navegador indica el primer campo inválido.</p></div>}
 {busy&&<div className="nx-command-feedback" data-state="busy" role="status"><strong>Comprobando la solicitud</strong><p>La confirmación depende del servidor. No envíes otra operación mientras se procesa.</p><span className="nx-command-progress" aria-hidden="true"><span/></span></div>}
 {notice&&<div className="nx-command-feedback" data-state={notice.ok?'confirmed':uncertain?'uncertain':'failed'} role={notice.ok?'status':'alert'} aria-atomic="true"><strong>{notice.ok?'Operación confirmada':uncertain?'Resultado sin confirmar':'No se completó la solicitud'}</strong><p>{notice.text}</p></div>}
 {refreshWarning&&notice?.ok&&<div className="nx-command-view-warning" role="status"><p>La operación está confirmada. No se pudo actualizar esta vista; consulta los registros o actualiza la página antes de continuar.</p><NexusButton type="button" variant="secondary" disabled={busy} onClick={()=>{try{router.refresh();setRefreshWarning(false)}catch{setRefreshWarning(true)}}}>Actualizar vista</NexusButton></div>}
 {uncertain&&<div className="nx-command-retry"><p>No crees otra solicitud hasta aclarar esta. El reintento conserva la referencia y los datos enviados originalmente.</p><NexusButton type="button" variant="secondary" busy={busy} onClick={()=>void send()}>{busy?'Comprobando…':'Reintentar la misma solicitud'}</NexusButton></div>}
 {receipt&&<section className="nx-command-receipt" aria-labelledby={receiptId}><div><strong id={receiptId}>Referencia de solicitud</strong><code>{receipt.key}</code></div><div className="nx-command-receipt-actions"><NexusButton type="button" variant="secondary" onClick={()=>void copyReceipt()}>Copiar referencia</NexusButton><Link href={'/integration/receipts?'+new URLSearchParams({org:receipt.org,req:receipt.key})}>Consultar confirmación</Link></div>{copyStatus&&<p role="status">{copyStatus}</p>}</section>}
 </form>
}
