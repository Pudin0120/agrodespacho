'use client'
import {useEffect,useState} from 'react'
import {getAvailability,type Availability} from './availability'
import Link from 'next/link'
import {useRouter} from 'next/navigation'
import {CommandForm} from './forms'
import {DraftOverview,CapacityGauge} from './nexus-logistics'
import type {Branch,Party,Product,Presentation,PendingSale,Lot,Driver,Vehicle} from './types'
import type {Destination} from './route-forms'
type InitialRoute={id:string;name:string;branch_id:string;stops:Destination[]}
type Price={id:string;product_id:string;presentation_id:string|null;market:string;price_date:string;price_type:string;amount:number;currency_code:string;source:string|null}
type Cargo={sale:string;lot:string;qty:string;kg:string;price:string}
type Stop={customer:string;destination:string;contact:string;phone:string;mode:'existing'|'new';pricing:'fixed'|'open';rate:string;unit:string;items:Cargo[]}
type Props={org:string;today:string;initialDate?:string;currency:string;canTrade:boolean;branches:Branch[];customers:Party[];products:Product[];presentations:Presentation[];drivers:(Driver&{name:string})[];vehicles:Vehicle[];sales:PendingSale[];lots:Lot[];prices:Price[];destinations:Destination[];initialRoute?:InitialRoute}
const cargo=():Cargo=>({sale:'',lot:'',qty:'',kg:'',price:''})
const stop=():Stop=>({customer:'',destination:'',contact:'',phone:'',mode:'existing',pricing:'fixed',rate:'',unit:'',items:[cargo()]})
const units:Record<string,string>={bag:'Bulto',kg:'Kilogramo',tonne:'Tonelada',crate:'Canastilla',unit:'Unidad',trip:'Viaje'}
const num=(s:string)=>Number(s)
const scaled=(s:string|number)=>Math.round(Number(s)*1000)
const value=(f:FormData,k:string)=>String(f.get(k)??'').trim()
const validDecimal=(s:string,scale=3)=>new RegExp('^[0-9]{1,9}(\\.[0-9]{1,'+scale+'})?$').test(s)
const amount=(s:string)=>/^[0-9]{1,12}(\.[0-9]{1,4})?$/.test(s)&&num(s)<1e12
export function QuickDispatch({org,today,initialDate,currency,canTrade,branches,customers,products,presentations,drivers,vehicles,sales,lots,prices,destinations,initialRoute}:Props){
 const router=useRouter(),[completed,setCompleted]=useState(false)
 const [branch,setBranch]=useState(initialRoute?.branch_id??(branches.length===1?branches[0].id:'')),[driver,setDriver]=useState(''),[vehicle,setVehicle]=useState(''),[capacity,setCapacity]=useState(''),[date,setDate]=useState(initialDate??today)
 const [availability,setAvailability]=useState<{day:string;ok:boolean;resources:Availability[]}|null>(null)
 useEffect(()=>{let live=true;void getAvailability(org,date).then(r=>{if(live)setAvailability({day:date,ok:r.ok,resources:r.ok?r.resources:[]})}).catch(()=>{if(live)setAvailability({day:date,ok:false,resources:[]})});return()=>{live=false}},[org,date])
 const availabilityReady=availability?.day===date&&availability.ok
 const availabilityMap=new Map((availabilityReady?availability.resources:[]).map(r=>[r.resource_kind+':'+r.resource_id,r.availability]))
 const resourceAvailable=(kind:string,id:string)=>['available','conditional'].includes(availabilityMap.get(kind+':'+id)??'')
 const resourceLabel=(kind:string,id:string)=>({available:'Disponible',conditional:'Condicionado a finalizar viaje',blocked:'Bloqueado',reserved:'Reservado',in_transit:'En tránsito',inactive:'No habilitado'} as Record<string,string>)[availabilityMap.get(kind+':'+id)??'']??'Sin confirmar'
 const [stops,setStops]=useState<Stop[]>(()=>initialRoute?initialRoute.stops.map(d=>({...stop(),customer:d.customer_id,destination:d.destination,contact:d.contact_name,phone:d.contact_phone})): [stop()])
 const update=(i:number,patch:Partial<Stop>)=>setStops(old=>old.map((s,j)=>i===j?{...s,...patch}:s))
 const item=(i:number,j:number,patch:Partial<Cargo>)=>setStops(old=>old.map((s,k)=>k===i?{...s,items:s.items.map((r,l)=>l===j?{...r,...patch}:r)}:s))
 const presentationMap=new Map(presentations.map(p=>[p.id,p])),productMap=new Map(products.map(p=>[p.id,p.name])),lotMap=new Map(lots.map(l=>[l.id,l])),saleMap=new Map(sales.map(s=>[s.id,s]))
 const usable=lots.filter(l=>l.branch_id===branch&&l.operable!==false&&(!l.review_due_on||l.review_due_on>=date)&&Number(l.on_hand_qty)>Number(l.reserved_qty)&&Number(l.on_hand_kg)>Number(l.reserved_kg)&&presentationMap.has(l.presentation_id)&&productMap.has(l.product_id))
 const eligibleDrivers=drivers.filter(d=>!d.license_expires_on||d.license_expires_on>=date)
 const selectedTruck=vehicles.find(v=>v.id===vehicle),cap=vehicle==='new'?num(capacity):Number(selectedTruck?.capacity_kg??0)
 const totalItems=stops.reduce((n,s)=>n+s.items.length,0),totalKg=stops.flatMap(s=>s.items).reduce((n,r)=>n+(validDecimal(r.kg)?scaled(r.kg):0),0)/1000
 const byLot=new Map<string,{qty:number;kg:number}>(),bySale=new Map<string,number>(),issues=new Set<string>()
 if(!availabilityReady)issues.add('Comprueba la disponibilidad de recursos para la fecha seleccionada.')
 if(driver&&driver!=='new'&&availabilityReady&&!resourceAvailable('driver',driver))issues.add('El conductor no está disponible para esa fecha.')
 if(vehicle&&vehicle!=='new'&&availabilityReady&&!resourceAvailable('vehicle',vehicle))issues.add('El vehículo no está disponible para esa fecha.')
 if(!branch||!driver||!vehicle)issues.add('Selecciona sucursal, conductor y vehículo.')
 if(driver&&driver!=='new'&&!eligibleDrivers.some(d=>d.party_id===driver))issues.add('El conductor no tiene vigencia para esa fecha.')
 if(vehicle&&(!Number.isFinite(cap)||cap<=0))issues.add('El vehículo necesita una capacidad válida.')
 if(cap>0&&totalKg>cap)issues.add('El peso total supera la capacidad del vehículo.')
 for(const [i,s] of stops.entries()){
  if(!s.customer||!s.destination.trim()||!s.contact.trim()||!s.phone.trim())issues.add('Completa los datos del destino '+(i+1)+'.')
  if((s.rate==='')!==(s.unit==='')||(s.rate!==''&&!amount(s.rate)))issues.add('Completa una tarifa de descargue válida y su unidad en el destino '+(i+1)+'.')
  if(s.rate&&s.unit&&!['kg','tonne','trip'].includes(s.unit)&&s.items.some(r=>lotMap.has(r.lot)&&presentationMap.get(lotMap.get(r.lot)!.presentation_id)?.unit!==s.unit))issues.add('El descargue del destino '+(i+1)+' requiere unidades homogéneas o una tarifa por peso/viaje.')
  for(const r of s.items){
   const l=lotMap.get(r.lot),sale=saleMap.get(r.sale),pres=l?presentationMap.get(l.presentation_id):undefined
   if(!l||!usable.some(x=>x.id===l.id)||!validDecimal(r.qty)||!validDecimal(r.kg)||num(r.qty)<=0||num(r.kg)<=0){issues.add('Selecciona lotes utilizables para la fecha y cantidades positivas en todas las cargas.');continue}
   if(pres&&['bag','crate','unit'].includes(pres.unit)&&!Number.isInteger(num(r.qty)))issues.add('Los bultos, canastillas y unidades deben ser enteros.')
   if(pres?.unit==='kg'&&scaled(r.qty)!==scaled(r.kg)||pres?.unit==='tonne'&&scaled(r.qty)*1000!==scaled(r.kg))issues.add('Cantidad y peso no coinciden con la presentación.')
   const prev=byLot.get(l.id)??{qty:0,kg:0};byLot.set(l.id,{qty:prev.qty+scaled(r.qty),kg:prev.kg+scaled(r.kg)})
   if(s.mode==='existing'){
    if(!sale||sale.customer_id!==s.customer||sale.product_id!==l.product_id||sale.presentation_id!==l.presentation_id)issues.add('La carga no coincide con el pedido seleccionado.')
    else bySale.set(sale.id,(bySale.get(sale.id)??0)+scaled(r.qty))
   }else if(!canTrade||s.pricing==='fixed'&&!amount(r.price))issues.add('Define un precio pactado válido para cada carga nueva.')
  }
 }
 for(const [id,v] of byLot){const l=lotMap.get(id)!;const q=scaled(l.on_hand_qty)-scaled(l.reserved_qty),kg=scaled(l.on_hand_kg)-scaled(l.reserved_kg);if(v.qty>q||v.kg>kg)issues.add('La suma de las cargas supera el saldo de un lote.');else if((v.qty===q)!==(v.kg===kg))issues.add('Una asignación dejaría cantidad sin peso o peso sin cantidad.')}
 for(const [id,q] of bySale)if(q>scaled(saleMap.get(id)!.pending_qty))issues.add('La suma de cargas supera el saldo de un pedido.')
 const money=(v:number)=>new Intl.NumberFormat('es-CO',{style:'currency',currency,maximumFractionDigits:2}).format(v)
 const unloading=(s:Stop)=>{if(!s.rate||!s.unit||!amount(s.rate))return null;const basis=s.unit==='trip'?1:s.unit==='kg'||s.unit==='tonne'?s.items.reduce((n,r)=>n+(validDecimal(r.kg)?num(r.kg):0),0)/(s.unit==='tonne'?1000:1):s.items.reduce((n,r)=>n+(presentationMap.get(lotMap.get(r.lot)?.presentation_id??'')?.unit===s.unit&&validDecimal(r.qty)?num(r.qty):0),0);return Math.round(basis*num(s.rate)*100)/100}
 return <CommandForm org={org} action="dispatch.quick" label="Confirmar despacho y reservar toda la mercancía" disabled={completed||issues.size>0||totalItems>100} onConfirmed={id=>{setCompleted(true);router.push('/operations/quick?'+new URLSearchParams({org,id}))}} build={f=>({
 branch_id:branch,scheduled_date:date,reference:value(f,'reference')||null,notes:value(f,'notes')||null,
 ...(driver==='new'?{new_driver:{display_name:value(f,'driver_name'),document_type:value(f,'document_type'),document_number:value(f,'document_number'),phone:value(f,'driver_phone'),license_category:value(f,'license'),license_expires_on:value(f,'license_expiry')}}:{driver_id:driver}),
 ...(vehicle==='new'?{new_vehicle:{plate:value(f,'plate'),vehicle_type:value(f,'vehicle_type'),brand:value(f,'brand'),model_year:value(f,'year'),capacity_kg:capacity}}:{vehicle_id:vehicle}),
 stops:stops.map(s=>({customer_id:s.customer,destination:s.destination.trim(),contact_name:s.contact.trim(),contact_phone:s.phone.trim(),mode:s.mode,pricing:s.mode==='new'?s.pricing:null,unloading_rate:s.rate||null,unloading_unit:s.unit||null,items:s.items.map(r=>({lot_id:r.lot,quantity:r.qty,weight_kg:r.kg,...(s.mode==='existing'?{sale_line_id:r.sale}:{unit_price:s.pricing==='fixed'?r.price:null})}))}))
 })}>
 <DraftOverview stops={stops.length} items={totalItems} weight={totalKg} capacity={cap} issues={[...issues]} availabilityReady={availabilityReady} completed={completed}/>
 <section className="nx-log-form-section"><div className="nx-order-section-header"><span>01</span><div><h2>Transporte y origen</h2><p>Define los recursos y comprueba su disponibilidad.</p></div></div><p>{initialRoute?'Plantilla cargada: '+initialRoute.name+'. Revisa sus datos actuales y completa todas las cargas.':'Puedes preparar el viaje desde una ruta frecuente.'} <Link href={'/operations/routes?'+new URLSearchParams({org})}>Consultar rutas frecuentes</Link></p><div className="op-grid">
 <label>Sucursal<select required value={branch} onChange={e=>{setBranch(e.target.value);setStops(old=>old.map(s=>({...s,items:s.items.map(r=>({...r,lot:'',qty:'',kg:'',price:''}))})))}}><option value="">Seleccionar</option>{branches.map(b=><option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
 <label>Fecha programada<input type="date" required min={today} value={date} onChange={e=>setDate(e.target.value)}/></label>
 <label>Conductor<select required value={driver} onChange={e=>setDriver(e.target.value)}><option value="">Seleccionar</option>{eligibleDrivers.map(d=><option key={d.party_id} value={d.party_id} disabled={availabilityReady&&!resourceAvailable('driver',d.party_id)}>{d.name} · {d.license_category??'Licencia sin categoría'} · {resourceLabel('driver',d.party_id)}</option>)}<option value="new">+ Registrar conductor nuevo</option></select></label>
 <label>Vehículo<select required value={vehicle} onChange={e=>setVehicle(e.target.value)}><option value="">Seleccionar</option>{vehicles.filter(v=>Number(v.capacity_kg)>0).map(v=><option key={v.id} value={v.id} disabled={availabilityReady&&!resourceAvailable('vehicle',v.id)}>{v.plate} · {v.vehicle_type} · {v.capacity_kg} kg · {resourceLabel('vehicle',v.id)}</option>)}<option value="new">+ Registrar vehículo nuevo</option></select></label></div>
 <p role="status">{availability?.day!==date?'Consultando disponibilidad…':availabilityReady?'Disponibilidad comprobada para '+date+'. La confirmación vuelve a validar los recursos.':'No se pudo confirmar la disponibilidad. Cambia la fecha o actualiza la página.'} <Link href={'/operations/agenda?'+new URLSearchParams({org,day:date})}>Consultar agenda</Link></p>{driver==='new'&&<div className="op-grid"><label>Nombre completo<input name="driver_name" required maxLength={180}/></label><label>Tipo de identificación<select name="document_type" required><option>CC</option><option>CE</option><option>PP</option><option>PEP</option><option>PPT</option></select></label><label>Número de documento<input name="document_number" required maxLength={40}/></label><label>Teléfono<input name="driver_phone" type="tel" maxLength={40}/></label><label>Licencia<select name="license" required defaultValue=""><option value="">Seleccionar</option>{['A1','A2','B1','B2','B3','C1','C2','C3'].map(c=><option key={c}>{c}</option>)}</select></label><label>Vencimiento<input name="license_expiry" type="date" required min={date}/></label><p>Si el documento ya está registrado, selecciona el conductor existente o actualiza su perfil en catálogos.</p></div>}
 {vehicle==='new'&&<div className="op-grid"><label>Placa<input name="plate" required minLength={3} maxLength={12}/></label><label>Tipo<select name="vehicle_type" required><option>Camión</option><option>Camioneta</option><option>Mula</option><option>Tractocamión</option><option>Otro</option></select></label><label>Marca<input name="brand" maxLength={80}/></label><label>Año modelo<input name="year" type="number" min={1900} max={2100}/></label><label>Capacidad real (kg)<input required value={capacity} onChange={e=>setCapacity(e.target.value)} inputMode="decimal" pattern="[0-9]{1,9}(\\.[0-9]{1,3})?"/></label></div>}
 <div className="op-grid"><label>Referencia del despacho<input name="reference" maxLength={180}/></label><label>Observaciones<textarea name="notes" maxLength={500}/></label></div></section>
 <section className="nx-log-form-section"><div className="nx-order-section-header"><span>02</span><div><h2>Destinos, mercancía y precios</h2><p>Organiza las entregas y asigna mercancía disponible.</p></div></div>
 {stops.map((s,i)=><section className="nx-log-stop" key={i}><div className="nx-order-section-header"><span>{String(i+1).padStart(2,'0')}</span><div><h3>{s.destination.trim()||'Destino '+(i+1)}</h3><p>{s.items.length} cargas · {s.mode==='existing'?'Pedido existente':'Nuevo pedido'}</p></div></div><div className="op-grid"><label>Destino frecuente (opcional)<select value="" onChange={e=>{const d=destinations.find(x=>x.id===e.target.value);if(d)update(i,{customer:d.customer_id,destination:d.destination,contact:d.contact_name,phone:d.contact_phone,items:d.customer_id===s.customer?s.items:[cargo()]})}}><option value="">Copiar datos de un destino</option>{destinations.filter(d=>d.usable&&(!s.customer||d.customer_id===s.customer)).map(d=><option key={d.id} value={d.id}>{d.label} · {d.customer_name}{d.completed_visits_90d?' · '+d.completed_visits_90d+' viajes / 90 días':''}</option>)}</select></label><label>Comprador<select required value={s.customer} onChange={e=>update(i,{customer:e.target.value,items:[cargo()]})}><option value="">Seleccionar</option>{customers.map(c=><option value={c.id} key={c.id}>{c.display_name}</option>)}</select></label>
 <label>Destino / dirección<input required maxLength={300} value={s.destination} onChange={e=>update(i,{destination:e.target.value})}/></label><label>Persona que recibe<input required maxLength={180} value={s.contact} onChange={e=>update(i,{contact:e.target.value})}/></label><label>Teléfono<input type="tel" required maxLength={40} value={s.phone} onChange={e=>update(i,{phone:e.target.value})}/></label>
 {canTrade&&<label>Origen comercial<select value={s.mode} onChange={e=>update(i,{mode:e.target.value as Stop['mode'],items:[cargo()]})}><option value="existing">Pedido existente</option><option value="new">Crear pedido con este despacho</option></select></label>}
 {s.mode==='new'&&<label>Negociación<select value={s.pricing} onChange={e=>update(i,{pricing:e.target.value as Stop['pricing']})}><option value="fixed">Precio fijo pactado</option><option value="open">Precio por liquidar</option></select></label>}
 </div>
 {s.items.map((r,j)=>{const sale=saleMap.get(r.sale),l=lotMap.get(r.lot),pres=l?presentationMap.get(l.presentation_id):undefined,options=usable.filter(x=>s.mode==='new'||(sale&&x.product_id===sale.product_id&&x.presentation_id===sale.presentation_id));return <div className="op-record" key={j}><h4>Carga {j+1}</h4><div className="op-grid">
 {s.mode==='existing'&&<label>Pedido pendiente<select required value={r.sale} onChange={e=>item(i,j,{sale:e.target.value,lot:'',qty:'',kg:''})}><option value="">Seleccionar</option>{sales.filter(x=>x.customer_id===s.customer).map(x=><option key={x.id} value={x.id}>{x.product_name} · {x.presentation_name} · saldo {x.pending_qty} · {x.business_date}</option>)}</select></label>}
 <label>Lote<select required value={r.lot} onChange={e=>item(i,j,{lot:e.target.value,qty:'',kg:'',price:''})}><option value="">Seleccionar</option>{options.map(x=><option value={x.id} key={x.id}>{productMap.get(x.product_id)} · {presentationMap.get(x.presentation_id)?.name} · {x.lot_code} · {Number(x.on_hand_qty)-Number(x.reserved_qty)} disponibles · {x.review_due_on?'Revisión '+x.review_due_on:'Sin inspección'}</option>)}</select></label>
 <label>Cantidad ({pres?units[pres.unit]: 'unidad'})<input required inputMode="decimal" value={r.qty} onChange={e=>{const qty=e.target.value;item(i,j,{qty,...(pres?.unit==='kg'?{kg:qty}:pres?.unit==='tonne'&&validDecimal(qty)?{kg:String(num(qty)*1000)}:{})})}}/></label>
 <label>Peso real (kg)<input required inputMode="decimal" value={r.kg} onChange={e=>item(i,j,{kg:e.target.value})}/></label>
 {s.mode==='new'&&s.pricing==='fixed'&&<><label>Precio pactado por presentación<input required inputMode="decimal" value={r.price} onChange={e=>item(i,j,{price:e.target.value})}/></label>{l&&<label>Referencias del día (opcional)<select value="" onChange={e=>{const p=prices.find(x=>x.id===e.target.value);if(p)item(i,j,{price:String(p.amount)})}}><option value="">Elegir referencia para copiar</option>{prices.filter(p=>p.product_id===l.product_id&&p.presentation_id===l.presentation_id&&p.currency_code===currency).map(p=><option key={p.id} value={p.id}>{p.market} · {p.price_type} · {money(p.amount)}</option>)}</select></label>}</>}
 </div>{l&&<p>Disponible en origen: {Number(l.on_hand_qty)-Number(l.reserved_qty)} · {Number(l.on_hand_kg)-Number(l.reserved_kg)} kg</p>}{s.mode==='new'&&s.pricing==='fixed'&&validDecimal(r.qty)&&amount(r.price)&&<p>Importe estimado de venta: {money(num(r.qty)*num(r.price))}</p>}</div>})}
 <div className="op-buttons"><button type="button" className="secondary" disabled={s.items.length>=50||totalItems>=100} onClick={()=>update(i,{items:[...s.items,cargo()]})}>Agregar carga</button><button type="button" className="secondary" disabled={s.items.length<=1} onClick={()=>update(i,{items:s.items.slice(0,-1)})}>Quitar última carga</button></div>
 <div className="op-grid"><label>Tarifa de descargue<input inputMode="decimal" value={s.rate} onChange={e=>update(i,{rate:e.target.value,...(!e.target.value?{unit:''}:{})})}/></label><label>Unidad de tarifa<select value={s.unit} onChange={e=>update(i,{unit:e.target.value})}><option value="">Sin tarifa</option>{Object.entries(units).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label></div>
 {unloading(s)!==null&&<p>Descargue estimado sobre cantidad despachada: {money(unloading(s)!)}</p>}
 </section>)}
 <div className="op-buttons"><button type="button" className="secondary" disabled={stops.length>=20||totalItems>=100} onClick={()=>setStops(old=>[...old,stop()])}>Agregar destino</button><button type="button" className="secondary" disabled={stops.length<=1} onClick={()=>setStops(old=>old.slice(0,-1))}>Quitar último destino</button></div></section>
 <section className="nx-log-form-section nx-log-review"><div className="nx-order-section-header"><span>03</span><div><h2>Revisión y confirmación</h2><p>Comprueba el borrador antes de reservar mercancía.</p></div></div><CapacityGauge weight={totalKg} capacity={cap} label="Capacidad utilizada"/>
 <p>Descargue estimado: {money(stops.reduce((n,s)=>n+(unloading(s)??0),0))}. No constituye una liquidación ni una autorización de pago.</p>
 {issues.size>0&&<div className="nx-log-issues" role="status"><strong>Requisitos pendientes</strong><ul>{[...issues].map(x=><li key={x}>{x}</li>)}</ul></div>}
 <p>La confirmación reserva existencias y crea los registros seleccionados. No confirma la salida ni emite facturas. La documentación y las fotos se vinculan al viaje después de registrarlo.</p><label className="confirm"><input type="checkbox" required/>He revisado el pedido, los datos del transporte, la mercancía y los destinos.</label>
 <p><Link href={'/operations/catalog?'+new URLSearchParams({org})}>Gestionar catálogos existentes</Link></p></section>
 </CommandForm>
}
