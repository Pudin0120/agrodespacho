'use client'
import {useRef,useState,type ReactNode,type FormEvent} from 'react'
import {useRouter} from 'next/navigation'
import Link from 'next/link'
import type {MutationResult} from './command-execution'
type Payload=Record<string,unknown>
export type MutationFormProps={org:string;action:string;build:(f:FormData)=>Payload;children:ReactNode;label:string;disabled?:boolean;onConfirmed?:(id:string)=>void}
type Execute=(org:string,req:string,act:string,payload:Payload)=>Promise<MutationResult>
export function MutationForm({org,action,build,children,label,disabled=false,execute,onConfirmed}:{execute:Execute}&MutationFormProps){
 const router=useRouter(),pending=useRef<{key:string;payload:Payload;org:string;action:string}|null>(null),locked=useRef(false)
 const [busy,setBusy]=useState(false),[uncertain,setUncertain]=useState(false),[notice,setNotice]=useState<{ok:boolean;text:string;key?:string}|null>(null),[requestKey,setRequestKey]=useState('')
 async function send(){
  if(locked.current||!pending.current)return
  const current=pending.current
  locked.current=true;setBusy(true);setNotice(null)
  try{
   const result=await execute(current.org,current.key,current.action,current.payload)
   if(result.ok){pending.current=null;setUncertain(false);setNotice({ok:true,text:'Solicitud registrada y confirmada. Registro: '+result.id,key:current.key});router.refresh();try{onConfirmed?.(result.id)}catch{}}
   else{setNotice({ok:false,text:result.message,key:current.key});setUncertain(result.retryable);if(!result.retryable)pending.current=null}
  }catch{setUncertain(true);setNotice({ok:false,text:'Resultado incierto. Reintenta la misma solicitud.',key:current.key})}
  finally{locked.current=false;setBusy(false)}
 }
 function submit(e:FormEvent<HTMLFormElement>){
  e.preventDefault();if(locked.current||disabled||uncertain)return
  try{const payload=JSON.parse(JSON.stringify(build(new FormData(e.currentTarget)))) as Payload,key=crypto.randomUUID();pending.current={key,payload,org,action};setRequestKey(key);void send()}
  catch{setNotice({ok:false,text:'No se pudo preparar la solicitud. Revisa los datos.'});setRequestKey('')}
 }
 const receiptKey=notice?.key??requestKey
 return <form className="operation-form" aria-busy={busy} onSubmit={submit}><fieldset disabled={busy||uncertain||disabled}>{children}<button disabled={busy||disabled}>{busy?'Procesando…':label}</button></fieldset>
 {uncertain&&<button type="button" disabled={busy} onClick={()=>void send()}>Reintentar la misma solicitud</button>}
 {notice&&<p aria-atomic="true" role={notice.ok?'status':'alert'} className={notice.ok?'success':'error'}>{notice.text}</p>}
 {receiptKey&&<p className="muted">Referencia de solicitud: <code>{receiptKey}</code> · <Link href={'/integration/receipts?'+new URLSearchParams({org,req:receiptKey})}>Consultar confirmación</Link>{uncertain?' · No crees otra solicitud hasta aclarar esta.':''}</p>}
 </form>
}
