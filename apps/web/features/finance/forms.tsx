'use client'
import {useRef,useState,type ReactNode,type FormEvent} from 'react'
import {useRouter} from 'next/navigation'
import {financeOperation} from './actions'
import type {Contract,Trip,Stop,Beneficiary,VehicleOwner} from './types'
const field=(f:FormData,k:string)=>String(f.get(k)??'').trim()
type Payload=Record<string,unknown>
export function FinanceForm({org,action,build,children,label,disabled=false}:{org:string;action:string;build:(f:FormData)=>Payload;children:ReactNode;label:string;disabled?:boolean}){
 const router=useRouter(),pending=useRef<{key:string;payload:Payload}|null>(null),locked=useRef(false)
 const [busy,setBusy]=useState(false),[uncertain,setUncertain]=useState(false),[message,setMessage]=useState<{ok:boolean;text:string}|null>(null)
 async function send(){if(locked.current||!pending.current)return;locked.current=true;setBusy(true);setMessage(null)
 try{const r=await financeOperation(org,pending.current.key,action,pending.current.payload)
 if(r.ok){pending.current=null;setUncertain(false);setMessage({ok:true,text:'Movimiento registrado y confirmado.'});router.refresh()}
 else{setMessage({ok:false,text:r.message});setUncertain(r.retryable);if(!r.retryable)pending.current=null}}
 catch{setUncertain(true);setMessage({ok:false,text:'Resultado incierto. Reintenta esta misma solicitud.'})}
 finally{locked.current=false;setBusy(false)}}
 function submit(e:FormEvent<HTMLFormElement>){e.preventDefault();if(locked.current||disabled||uncertain)return;pending.current={key:crypto.randomUUID(),payload:build(new FormData(e.currentTarget))};void send()}
 return <form className="operation-form" onSubmit={submit}><fieldset disabled={busy||uncertain||disabled}>{children}<button disabled={busy||disabled}>{busy?'Procesando…':label}</button></fieldset>{uncertain&&<button type="button" disabled={busy} onClick={()=>void send()}>Reintentar misma solicitud</button>}{message&&<p role={message.ok?'status':'alert'} className={message.ok?'success':'error'}>{message.text}</p>}</form>
}
const units=[['trip','Viaje'],['bag','Bulto'],['crate','Canastilla'],['unit','Unidad'],['kg','Kilogramo'],['tonne','Tonelada']]
export function AgreementForm({org,trips,stops,parties,owners}:{org:string;trips:Trip[];stops:Stop[];parties:Beneficiary[];owners:VehicleOwner[]}){
 const [tripId,setTrip]=useState(''),[kind,setKind]=useState('freight'),[stopId,setStop]=useState('')
 const trip=trips.find(t=>t.id===tripId),stop=stops.find(s=>s.id===stopId&&s.dispatch_id===tripId)
 const people=parties.filter(p=>kind==='unloading'?p.roles.includes('unloader'):p.id===trip?.driver_id||p.roles.includes('carrier')||p.id===owners.find(v=>v.id===trip?.vehicle_id)?.owner_party_id)
 return <FinanceForm org={org} action="transport.create" label="Registrar acuerdo de transporte" disabled={!trip||!people.length||(kind==='unloading'&&!stop)} build={f=>({dispatch_id:tripId,stop_id:kind==='unloading'?stopId:null,beneficiary_id:field(f,'beneficiary'),kind,rate_unit:kind==='freight'?field(f,'unit'):null,unit_rate:kind==='freight'?field(f,'rate'):null,quantity_basis:kind==='freight'?'shipped':field(f,'basis')})}>
 <div className="op-grid"><label>Despacho<select required value={tripId} onChange={e=>{setTrip(e.target.value);setStop('')}}><option value="">Seleccionar</option>{trips.filter(t=>t.status!=='cancelled').map(t=><option key={t.id} value={t.id}>{t.reference||t.id.slice(0,8)} · {t.vehicle_plate_snapshot} · {t.scheduled_date}</option>)}</select></label><label>Concepto<select value={kind} onChange={e=>{setKind(e.target.value);setStop('')}}><option value="freight">Flete</option><option value="unloading">Descargue</option></select></label>{kind==='unloading'&&<label>Destino y tarifa pactada<select required value={stopId} onChange={e=>setStop(e.target.value)}><option value="">Seleccionar</option>{stops.filter(s=>s.dispatch_id===tripId&&s.unloading_rate!==null).map(s=><option key={s.id} value={s.id}>{s.destination} · {s.unloading_rate} / {s.unloading_unit}</option>)}</select></label>}<label>Beneficiario<select key={tripId+kind} required name="beneficiary" defaultValue=""><option value="">Seleccionar</option>{people.map(p=><option key={p.id} value={p.id}>{p.display_name}</option>)}</select></label>{kind==='freight'?<><label>Unidad de cobro<select name="unit" required>{units.map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label><label>Tarifa pactada<input name="rate" type="number" min="0" max="999999999999" step="0.0001" required/></label></>:<label>Base del descargue<select name="basis" key={stopId} defaultValue="shipped"><option value="shipped">Cantidad despachada</option>{stop&&!['kg','tonne','trip'].includes(stop.unloading_unit??'')&&<><option value="accepted">Cantidad aceptada</option><option value="presented">Aceptada + rechazada</option></>}</select></label>}</div><p className="muted">El acuerdo se registra como borrador. Requiere autorización independiente.</p>
 </FinanceForm>
}
export function FinanceTransition({org,id,action,label,reason=false,disabled=false}:{org:string;id:string;action:string;label:string;reason?:boolean;disabled?:boolean}){
 return <FinanceForm org={org} action={action} label={label} disabled={disabled} build={f=>({id,...(reason?{reason:field(f,'reason')}:{})})}>{reason&&<label>Motivo<input name="reason" required minLength={3} maxLength={500}/></label>}<label className="confirm"><input type="checkbox" required/>Confirmo la operación financiera</label></FinanceForm>
}
export function CalculateForm({org,id}:{org:string;id:string}){
 const [count,setCount]=useState(0)
 return <FinanceForm org={org} action="transport.calculate" label="Calcular liquidación" build={f=>({id,adjustments:Array.from({length:count},(_,i)=>({concept:field(f,'concept'+i),amount:field(f,'amount'+i),reason:field(f,'reason'+i)}))})}>
 {Array.from({length:count},(_,i)=><div key={i} className="op-line"><label>Concepto<select name={'concept'+i}>{[['loading','Cargue (+)'],['toll','Peaje (+)'],['waiting','Espera (+)'],['extra_service','Servicio adicional (+)'],['discount','Descuento (−)'],['damage','Daño (−)'],['other','Otro']].map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label><label>Valor con signo<input type="number" name={'amount'+i} step="0.01" required/></label><label>Justificación<input name={'reason'+i} required minLength={3} maxLength={500}/></label></div>)}
 <div className="op-buttons"><button type="button" className="secondary" disabled={count>=50} onClick={()=>setCount(c=>c+1)}>Agregar ajuste</button><button type="button" className="secondary" disabled={!count} onClick={()=>setCount(c=>c-1)}>Quitar último ajuste</button></div><p className="muted">La base se calcula desde la carga y las entregas. No se modifica el precio pactado.</p>
 </FinanceForm>
}
export function CashForm({org,contract,kind,today,max}:{org:string;contract:Contract;kind:'advance'|'pay'|'refund';today:string;max:number}){
 const labels={advance:'Registrar anticipo',pay:'Registrar pago',refund:'Registrar reintegro'}
 return <FinanceForm org={org} action={'transport.'+kind} label={labels[kind]} disabled={max<=0} build={f=>({id:contract.id,amount:field(f,'amount'),method:field(f,'method'),external_reference:field(f,'reference'),business_date:field(f,'date'),notes:field(f,'notes')||null})}>
 <div className="op-grid"><label>Valor ({contract.currency_code})<input name="amount" type="number" required min="0.01" step="0.01" max={max}/></label><label>Medio<select name="method"><option value="transfer">Transferencia</option><option value="cash">Efectivo</option><option value="other">Otro</option></select></label><label>Referencia única del soporte<input name="reference" required minLength={3} maxLength={150}/></label><label>Fecha real del movimiento<input name="date" type="date" defaultValue={today} max={today} required/></label><label>Observaciones<input name="notes" maxLength={500}/></label></div><label className="confirm"><input type="checkbox" required/>Confirmo que el movimiento ya ocurrió. El sistema no transfiere dinero.</label>
 </FinanceForm>
}
