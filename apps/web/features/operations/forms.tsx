'use client'
import {useRef,useState,type FormEvent,type ReactNode} from 'react'
import {useRouter} from 'next/navigation'
import {runOperation} from './commands'
import type {Branch,Party,Product,Presentation,PendingReceipt,PendingSale,Lot,Driver,Vehicle,Dispatch,DispatchItem} from './types'
const val=(f:FormData,k:string)=>String(f.get(k)??'').trim()
const opt=(f:FormData,k:string)=>val(f,k)||null
const step=(unit:string)=>['bag','crate','unit'].includes(unit)?'1':'0.001'
type Payload=Record<string,unknown>
export function CommandForm({org,action,build,children,label,disabled=false}:{org:string;action:string;build:(f:FormData)=>Payload;children:ReactNode;label:string;disabled?:boolean}){
 const router=useRouter()
 const inFlight=useRef(false)
 const request=useRef<{key:string;payload:Payload}|null>(null)
 const [busy,setBusy]=useState(false),[uncertain,setUncertain]=useState(false),[notice,setNotice]=useState<{ok:boolean;text:string}|null>(null)
 async function send(){
  if(inFlight.current||!request.current)return
  inFlight.current=true;setBusy(true);setNotice(null)
  try{
   const result=await runOperation(org,request.current.key,action,request.current.payload)
   if(result.ok){request.current=null;setUncertain(false);setNotice({ok:true,text:'Operación confirmada. ID: '+result.id});router.refresh()}
   else {setNotice({ok:false,text:result.message});setUncertain(result.retryable);if(!result.retryable)request.current=null}
  }catch{setUncertain(true);setNotice({ok:false,text:'Resultado no confirmado. Reintenta la misma solicitud.'})}
  finally{inFlight.current=false;setBusy(false)}
 }
 function submit(e:FormEvent<HTMLFormElement>){
  e.preventDefault()
  if(inFlight.current||disabled||uncertain)return
  request.current={key:crypto.randomUUID(),payload:build(new FormData(e.currentTarget))}
  void send()
 }
 return <form onSubmit={submit} className="operation-form"><fieldset disabled={busy||uncertain||disabled}>{children}<button disabled={busy||disabled}>{busy?'Procesando…':label}</button></fieldset>{uncertain&&<button type="button" onClick={()=>void send()} disabled={busy}>Reintentar la misma solicitud</button>}{notice&&<p role={notice.ok?'status':'alert'} className={notice.ok?'success':'error'}>{notice.text}</p>}</form>
}
function Select({name,label,options,required=true}:{name:string;label:string;options:{value:string;label:string}[];required?:boolean}){
 return <label>{label}<select name={name} required={required} defaultValue=""><option value="">Seleccionar</option>{options.map(o=><option key={o.value} value={o.value}>{o.label}</option>)}</select></label>
}
function Text({name,label,required=true,type='text',defaultValue,maxLength=300}:{name:string;label:string;required?:boolean;type?:string;defaultValue?:string;maxLength?:number}){
 return <label>{label}<input name={name} type={type} required={required} defaultValue={defaultValue} maxLength={maxLength}/></label>
}
function Qty({name,label,unit='kg',zero=false,max}:{name:string;label:string;unit?:string;zero?:boolean;max?:number}){
 return <label>{label}<input name={name} type="number" required min={zero?0:step(unit)} step={step(unit)} max={max??999999999} defaultValue={zero?'0':undefined}/></label>
}
const parties=(p:Party[])=>p.map(x=>({value:x.id,label:x.display_name}))
const branches=(p:Branch[])=>p.map(x=>({value:x.id,label:x.name+(x.municipality?' · '+x.municipality:'')}))
function Line({i,products,presentations,pricing}:{i:number;products:Product[];presentations:Presentation[];pricing:string}){
 const [selected,setSelected]=useState('')
 const [pres,setPres]=useState('')
 const options=presentations.filter(x=>x.product_id===selected)
 return <div className="op-line"><label>Producto<select name={'product'+i} required value={selected} onChange={e=>{setSelected(e.target.value);setPres('')}}><option value="">Seleccionar</option>{products.map(p=><option key={p.id} value={p.id}>{p.sku} · {p.name}</option>)}</select></label><label>Presentación<select name={'presentation'+i} required value={pres} onChange={e=>setPres(e.target.value)}><option value="">Seleccionar</option>{options.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label><Qty name={'qty'+i} label="Cantidad pactada" unit={options.find(p=>p.id===pres)?.unit??'kg'}/>{pricing==='fixed'&&<label>Precio unitario pactado<input name={'price'+i} type="number" required min="0" max="999999999999" step="0.0001"/></label>}</div>
}
export function OrderForm({org,kind,products,presentations,partyOptions,branchOptions,today}:{org:string;kind:'purchase'|'sale';products:Product[];presentations:Presentation[];partyOptions:Party[];branchOptions:Branch[];today:string}){
 const [pricing,setPricing]=useState('fixed'),[lines,setLines]=useState(1)
 return <CommandForm org={org} action={kind+'.create'} disabled={!partyOptions.length||!presentations.length||(kind==='purchase'&&!branchOptions.length)} label={kind==='purchase'?'Registrar compra':'Registrar venta'} build={f=>({[kind==='purchase'?'supplier_id':'customer_id']:val(f,'party'),...(kind==='purchase'?{branch_id:val(f,'branch'),modality:val(f,'modality')}:{}),pricing,business_date:val(f,'date'),reference:opt(f,'ref'),lines:Array.from({length:lines},(_,i)=>({product_id:val(f,'product'+i),presentation_id:val(f,'presentation'+i),quantity:val(f,'qty'+i),unit_price:pricing==='fixed'?val(f,'price'+i):null}))})}>
 <div className="op-grid"><Select name="party" label={kind==='purchase'?'Proveedor / productor':'Comprador'} options={parties(partyOptions)}/>{kind==='purchase'&&<><Select name="branch" label="Sucursal de recepción" options={branches(branchOptions)}/><Select name="modality" label="Modalidad" options={[{value:'direct',label:'Compra directa'},{value:'consignment',label:'Consignación'},{value:'commission',label:'Comisión'}]}/></>}<label>Negociación<select value={pricing} onChange={e=>setPricing(e.target.value)}><option value="fixed">Precio fijo</option><option value="open">Precio abierto (por liquidar)</option></select></label><Text name="date" label="Fecha de negocio" type="date" defaultValue={today}/><Text name="ref" label="Referencia comercial" required={false}/></div>
 {Array.from({length:lines},(_,i)=><Line key={i} i={i} products={products} presentations={presentations} pricing={pricing}/>)}
 <div className="op-buttons"><button type="button" className="secondary" disabled={lines>=100} onClick={()=>setLines(n=>n+1)}>Agregar línea</button><button type="button" className="secondary" disabled={lines<=1} onClick={()=>setLines(n=>n-1)}>Quitar última línea</button></div>
 </CommandForm>
}
export function ReceiptForm({org,receipt}:{org:string;receipt:PendingReceipt}){
 return <CommandForm org={org} action="stock.receive" label="Registrar recepción y lote" build={f=>({purchase_line_id:receipt.id,quantity:val(f,'qty'),weight_kg:val(f,'weight'),lot_code:val(f,'lot'),origin:opt(f,'origin'),harvested_on:opt(f,'harvest'),quality_notes:opt(f,'quality')})}><div className="op-grid"><Qty name="qty" label="Cantidad recibida" unit={receipt.unit} max={receipt.pending_qty}/><Qty name="weight" label="Peso real (kg)"/><Text name="lot" label="Código de lote" maxLength={100}/><Text name="origin" label="Origen / finca" required={false}/><Text name="harvest" label="Fecha de cosecha" type="date" required={false}/><Text name="quality" label="Observaciones de calidad" required={false}/></div></CommandForm>
}
type StopDraft={customer:string;items:number}
function Allocation({prefix,branch,customer,sales,lots}:{prefix:string;branch:string;customer:string;sales:PendingSale[];lots:Lot[]}){
 const [saleId,setSaleId]=useState('')
 const sale=sales.find(x=>x.id===saleId&&x.customer_id===customer)
 const eligible=lots.filter(l=>sale&&l.branch_id===branch&&l.product_id===sale.product_id&&l.presentation_id===sale.presentation_id&&l.on_hand_qty>l.reserved_qty&&l.on_hand_kg>l.reserved_kg)
 return <div className="op-line"><label>Pedido pendiente<select name={prefix+'sale'} required value={sale?.id??''} onChange={e=>setSaleId(e.target.value)}><option value="">Seleccionar</option>{sales.filter(x=>x.customer_id===customer).map(s=><option key={s.id} value={s.id}>{s.product_name} · {s.presentation_name} · saldo {s.pending_qty}</option>)}</select></label><Select key={saleId+branch} name={prefix+'lot'} label="Lote disponible" options={eligible.map(l=>({value:l.id,label:l.lot_code+' · '+(l.on_hand_qty-l.reserved_qty)+' / '+(l.on_hand_kg-l.reserved_kg)+' kg'}))}/><Qty name={prefix+'qty'} label="Cantidad" unit={sale?.unit??'kg'} max={sale?.pending_qty}/><Qty name={prefix+'weight'} label="Peso real (kg)"/></div>
}
export function DispatchForm({org,branchOptions,drivers,vehicles,customers,sales,lots,today}:{org:string;branchOptions:Branch[];drivers:(Driver&{name:string})[];vehicles:Vehicle[];customers:Party[];sales:PendingSale[];lots:Lot[];today:string}){
 const [branch,setBranch]=useState(''),[stops,setStops]=useState<StopDraft[]>([{customer:'',items:1}])
 function update(i:number,patch:Partial<StopDraft>){setStops(s=>s.map((x,j)=>j===i?{...x,...patch}:x))}
 return <CommandForm org={org} action="dispatch.create" label="Confirmar despacho y reservar mercancía" disabled={!drivers.length||!vehicles.length||!sales.length||!lots.length} build={f=>({branch_id:branch,driver_id:val(f,'driver'),vehicle_id:val(f,'vehicle'),scheduled_date:val(f,'date'),reference:opt(f,'ref'),notes:opt(f,'notes'),stops:stops.map((s,i)=>({customer_id:s.customer,destination:val(f,'dest'+i),contact_name:val(f,'contact'+i),contact_phone:val(f,'phone'+i),unloading_rate:opt(f,'rate'+i),unloading_unit:opt(f,'rate'+i)?opt(f,'rateUnit'+i):null,items:Array.from({length:s.items},(_,j)=>{const k=i+'-'+j+'-';return {sale_line_id:val(f,k+'sale'),lot_id:val(f,k+'lot'),quantity:val(f,k+'qty'),weight_kg:val(f,k+'weight')}})}))})}>
 <div className="op-grid"><label>Sucursal de origen<select required value={branch} onChange={e=>setBranch(e.target.value)}><option value="">Seleccionar</option>{branches(branchOptions).map(b=><option key={b.value} value={b.value}>{b.label}</option>)}</select></label><Select name="driver" label="Conductor" options={drivers.map(d=>({value:d.party_id,label:d.name+' · '+(d.license_category??'Licencia sin categoría')}))}/><Select name="vehicle" label="Vehículo" options={vehicles.filter(v=>v.capacity_kg!==null).map(v=>({value:v.id,label:v.plate+' · '+v.vehicle_type+' · '+v.capacity_kg+' kg'}))}/><Text name="date" label="Fecha programada" type="date" defaultValue={today}/><Text name="ref" label="Referencia" required={false}/><Text name="notes" label="Observaciones" required={false}/></div>
 {stops.map((s,i)=><section className="op-stop" key={i}><h3>Destino {i+1}</h3><div className="op-grid"><label>Comprador<select required value={s.customer} onChange={e=>update(i,{customer:e.target.value})}><option value="">Seleccionar</option>{parties(customers).map(c=><option key={c.value} value={c.value}>{c.label}</option>)}</select></label><Text name={'dest'+i} label="Dirección / destino"/><Text name={'contact'+i} label="Persona que recibe" maxLength={180}/><Text name={'phone'+i} label="Teléfono" type="tel" maxLength={40}/><label>Tarifa de descargue (opcional)<input name={'rate'+i} type="number" min="0" step="0.0001"/></label><Select name={'rateUnit'+i} label="Unidad de descargue" required={false} options={['bag','kg','tonne','crate','unit','trip'].map((u,j)=>({value:u,label:['Bulto','kg','Tonelada','Canastilla','Unidad','Viaje'][j]}))}/></div>{Array.from({length:s.items},(_,j)=><Allocation key={i+'-'+j+'-'+s.customer} prefix={i+'-'+j+'-'} branch={branch} customer={s.customer} sales={sales} lots={lots}/>)}<div className="op-buttons"><button type="button" className="secondary" disabled={s.items>=100||stops.reduce((n,x)=>n+x.items,0)>=500} onClick={()=>update(i,{items:s.items+1})}>Agregar carga</button><button type="button" className="secondary" disabled={s.items<=1} onClick={()=>update(i,{items:s.items-1})}>Quitar última carga</button></div></section>)}
 <div className="op-buttons"><button type="button" className="secondary" disabled={stops.length>=50||stops.reduce((n,x)=>n+x.items,0)>=500} onClick={()=>setStops(s=>[...s,{customer:'',items:1}])}>Agregar destino</button><button type="button" className="secondary" disabled={stops.length<=1} onClick={()=>setStops(s=>s.slice(0,-1))}>Quitar último destino</button></div>
 </CommandForm>
}
export function TransitionForm({org,action,id,label,reason=false}:{org:string;action:string;id:string;label:string;reason?:boolean}){
 return <CommandForm org={org} action={action} label={label} build={f=>({id,...(reason?{reason:val(f,'reason')}:{})})}>{reason&&<Text name="reason" label="Motivo de cancelación"/>}<label className="confirm"><input type="checkbox" required/>Confirmo esta operación</label></CommandForm>
}
export function DeliveryForm({org,dispatch,item,unit}:{org:string;dispatch:Dispatch;item:DispatchItem;unit:string}){
 return <CommandForm org={org} action="dispatch.deliver" label="Confirmar entrega de esta carga" build={f=>({id:dispatch.id,item_id:item.id,accepted_qty:val(f,'accepted'),rejected_qty:val(f,'rejected'),missing_qty:val(f,'missing'),receiver_name:val(f,'receiver'),notes:opt(f,'notes')})}><div className="op-grid"><Qty name="accepted" label="Aceptado" zero unit={unit} max={item.quantity}/><Qty name="rejected" label="Rechazado" zero unit={unit} max={item.quantity}/><Qty name="missing" label="Faltante" zero unit={unit} max={item.quantity}/><Text name="receiver" label="Quién recibió" maxLength={180}/><Text name="notes" label="Novedades (obligatorias si hay diferencias)" required={false}/></div></CommandForm>
}
