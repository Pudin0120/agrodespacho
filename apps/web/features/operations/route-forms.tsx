'use client'
import {useState} from 'react'
import Link from 'next/link'
import {CatalogSelect} from '../catalog/search-select'
import {CommandForm} from './forms'
import type {Branch,Party} from './types'
export type Destination={id:string;customer_id:string;label:string;destination:string;contact_name:string;contact_phone:string;customer_name:string|null;usable:boolean;active:boolean;revision:number;completed_visits_90d?:number;last_completed_on?:string|null}
export type Route={id:string;branch_id:string;name:string;description:string|null;source_dispatch_id:string|null;branch_name:string|null;active:boolean;revision:number;usable:boolean;stop_count:number}
export type RouteStop={route_id:string;sequence_no:number;destination_id:string}
const v=(f:FormData,k:string)=>String(f.get(k)??'').trim()
export function DestinationForm({org,customers,destination}:{org:string;customers:Party[];destination?:Destination}){
 const [confirmed,setConfirmed]=useState('')
 return <><CommandForm org={org} action={destination?'destination.edit':'destination.create'} label={destination?'Actualizar destino':'Guardar destino frecuente'} disabled={!!confirmed||!customers.length&&!destination} onConfirmed={setConfirmed} build={f=>({...(destination?{id:destination.id,revision:destination.revision}:{}),customer_id:destination?.customer_id??v(f,'customer'),label:v(f,'label'),destination:v(f,'address'),contact_name:v(f,'contact'),contact_phone:v(f,'phone')})}><div className="op-grid">
 {destination?<p>Cliente: {destination.customer_name??destination.customer_id}</p>:<CatalogSelect name="customer" label="Cliente" required options={customers.map(c=>({value:c.id,label:c.display_name}))}/>}
 <label>Nombre identificador<input name="label" required minLength={2} maxLength={180} defaultValue={destination?.label}/></label>
 <label>Dirección o destino<input name="address" required minLength={3} maxLength={300} defaultValue={destination?.destination}/></label>
 <label>Contacto<input name="contact" required maxLength={180} defaultValue={destination?.contact_name}/></label>
 <label>Teléfono<input name="phone" type="tel" required maxLength={40} defaultValue={destination?.contact_phone}/></label></div><p>Utiliza únicamente datos de contacto necesarios y autorizados. Las rutas activas utilizarán los datos actualizados; los viajes registrados conservan sus datos originales.</p></CommandForm>{confirmed&&<p role="status">Destino registrado. <Link href={'/operations/routes?'+new URLSearchParams({org,tab:'destinations',id:confirmed})}>Consultar expediente</Link></p>}</>
}
export function RouteForm({org,branches,destinations,route,initial=[]}:{org:string;branches:Branch[];destinations:Destination[];route?:Route;initial?:string[]}){
 const [ids,setIds]=useState(initial.length?initial:['']),[branch,setBranch]=useState(route?.branch_id??''),[query,setQuery]=useState(''),[confirmed,setConfirmed]=useState('')
 const options=destinations.filter(d=>d.usable)
 const normalize=(s:string)=>s.normalize('NFD').replace(/\p{Diacritic}/gu,'').toLocaleLowerCase('es-CO')
 const terms=normalize(query).trim().split(/\s+/).filter(Boolean)
 const filtered=options.filter(d=>ids.includes(d.id)||terms.every(t=>normalize([d.label,d.customer_name,d.destination].join(' ')).includes(t)))
 const invalidStops=ids.filter(id=>!options.some(d=>d.id===id)).length
 const move=(i:number,delta:number)=>setIds(old=>{const next=[...old],j=i+delta;if(j<0||j>=next.length)return old;[next[i],next[j]]=[next[j],next[i]];return next})
 return <><CommandForm org={org} action={route?'route.edit':'route.create'} label={route?'Actualizar ruta':'Guardar ruta frecuente'} disabled={!!confirmed||!options.length||!branches.length} onConfirmed={setConfirmed} submitDisabled={invalidStops>0||!branches.some(b=>b.id===branch)} build={f=>({...(route?{id:route.id,revision:route.revision}:{}),name:v(f,'name'),description:v(f,'description'),branch_id:v(f,'branch'),destinations:ids})}>
 <div className="op-grid"><label>Nombre de ruta<input name="name" required minLength={2} maxLength={180} defaultValue={route?.name}/></label><label>Sucursal de origen<select name="branch" required value={branch} onChange={e=>setBranch(e.target.value)}><option value="">Seleccionar</option>{route&&!branches.some(b=>b.id===route.branch_id)&&<option value={route.branch_id}>Sucursal inactiva</option>}{branches.map(b=><option key={b.id} value={b.id}>{b.name}</option>)}</select></label><label>Descripción<textarea name="description" maxLength={500} defaultValue={route?.description??''}/></label></div>
 <div className="nx-trip-facts" role="status"><div><small>Paradas</small><strong>{ids.length} / 20</strong></div><div><small>Destinos pendientes</small><strong>{invalidStops}</strong></div><div><small>Sucursal</small><strong>{branches.find(b=>b.id===branch)?.name??'Por seleccionar'}</strong></div></div><label>Buscar destino<input type="search" value={query} onChange={e=>setQuery(e.target.value)} maxLength={120} placeholder="Cliente, dirección o nombre"/></label><p className="muted">{filtered.length} de {options.length} destinos utilizables cargados. Las selecciones se conservan al buscar.</p>
 {ids.map((id,i)=><div className="op-record" key={i}><label>Parada {i+1}<select required value={id} onChange={e=>setIds(old=>old.map((x,j)=>i===j?e.target.value:x))}><option value="">Seleccionar</option>{id&&!options.some(d=>d.id===id)&&<option value={id}>Destino no disponible</option>}{filtered.map(d=><option key={d.id} value={d.id}>{d.label} · {d.customer_name} · {d.destination}{d.completed_visits_90d? ' · '+d.completed_visits_90d+' viajes / 90 días':''}</option>)}</select></label><div className="op-buttons"><button type="button" disabled={i===0} onClick={()=>move(i,-1)}>Subir</button><button type="button" disabled={i===ids.length-1} onClick={()=>move(i,1)}>Bajar</button><button type="button" disabled={ids.length===1} onClick={()=>{if(id&&!window.confirm('¿Quitar esta parada del itinerario?'))return;setIds(old=>old.filter((_,j)=>j!==i))}}>Quitar</button></div></div>)}
 <button type="button" disabled={ids.length>=20} onClick={()=>setIds(old=>[...old,''])}>Añadir parada</button><p>El orden es el definido por el operador; no representa una ruta optimizada por distancias o tráfico.</p>
 </CommandForm>{confirmed&&<p role="status">Plantilla guardada. <Link href={'/operations/routes?'+new URLSearchParams({org,tab:'routes',id:confirmed})}>Consultar plantilla</Link></p>}</>
}
export function RouteFromTrip({org,dispatchId}:{org:string;dispatchId:string}){
 const [confirmed,setConfirmed]=useState('')
 return <><CommandForm org={org} action="route.from_dispatch" disabled={!!confirmed} onConfirmed={setConfirmed} label="Guardar itinerario como plantilla" build={f=>({dispatch_id:dispatchId,name:v(f,'name'),description:v(f,'description')})}><label>Nombre de ruta<input name="name" minLength={2} maxLength={180} required/></label><label>Descripción<textarea name="description" maxLength={500}/></label><p>Se recuperan los destinos en el orden del viaje. Si ya existe una dirección activa para el cliente, se usa el contacto actual del catálogo. No se copian mercancías, precios, conductor, vehículo ni tarifas.</p><label className="confirm"><input required type="checkbox"/>Confirmo la reutilización de los datos de destino.</label></CommandForm>{confirmed&&<p role="status">Plantilla creada. <Link href={'/operations/routes?'+new URLSearchParams({org,tab:'routes',id:confirmed})}>Consultar ruta</Link></p>}</>
}
export function ArchiveRouteRecord({org,id,revision,kind}:{org:string;id:string;revision:number;kind:'route'|'destination'}){
 return <CommandForm org={org} action={kind+'.archive'} label="Archivar" build={()=>({id,revision})}><label className="confirm"><input required type="checkbox"/>{kind==='destination'?'El destino dejará de estar disponible, incluidas las rutas que lo utilizan.':'La plantilla ya no podrá reutilizarse.'} Los despachos anteriores no cambian.</label></CommandForm>
}
