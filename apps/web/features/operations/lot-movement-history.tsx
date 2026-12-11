import Link from 'next/link'
import {supabase} from '../../lib/supabase'
import {OperationalPagination} from './operational-pagination'
import {NexusDataTable} from '../design/nexus-data-table'
import {quantityMilli} from './logistics-model.mjs'
const labels:Record<string,string>={receipt:'Recepción',reserve:'Reserva',release:'Liberación',ship:'Salida',loss:'Merma',return:'Devolución',transform_in:'Entrada por transformación',transform_out:'Salida por transformación'}
const nf=new Intl.NumberFormat('es-CO',{maximumFractionDigits:3})
const fmt=(v:unknown)=>{const m=quantityMilli(v);return m===null?'—':nf.format(m/1000)}
const delta=(v:unknown,sign:number)=>{const m=quantityMilli(v);return m===null?'—':(sign>0?'+':sign<0?'−':'')+nf.format(sign===0?0:m/1000)}
const effects:Record<string,[number,number]>={receipt:[1,0],reserve:[0,1],release:[0,-1],ship:[-1,-1],loss:[-1,0],return:[1,0],transform_in:[1,0],transform_out:[-1,0]}
export async function LotMovementHistory({org,lotId,page,kind,returnUrl,canGenealogy}:{org:string;lotId:string;page:number;kind:string;returnUrl:string;canGenealogy:boolean}){
 const client=await supabase(),size=25,offset=(page-1)*size
 let query=client.from('stock_movements').select('id,kind,quantity,weight_kg,reference_id,occurred_at',{count:'exact'}).eq('organization_id',org).eq('lot_id',lotId)
 if(kind)query=query.eq('kind',kind)
 const result=await query.order('occurred_at',{ascending:false}).order('id').range(offset,offset+size-1),rows=result.data??[]
 const refs=[...new Set(rows.filter(r=>['reserve','release','ship'].includes(r.kind)).map(r=>r.reference_id))]
 const linked=refs.length?await client.from('dispatch_items').select('id,dispatch_id,lot_id').eq('organization_id',org).eq('lot_id',lotId).in('id',refs):{data:[],error:null}
 const trips=new Map((linked.data??[]).map(r=>[r.id,r.dispatch_id]))
 const url=(p:number,k=kind)=>returnUrl.split('#')[0]+'&'+new URLSearchParams({movementPage:String(p),...(k?{movementKind:k}:{})})+'#lot-movements'
 const link=(path:string,extra:Record<string,string>)=>path+'?'+new URLSearchParams({org,...extra})
 return <section id="lot-movements" className="nx-commercial-trace"><h3>Movimientos registrados de este lote</h3><p>Los movimientos son registros individuales, no saldos acumulados. Los traslados conservan las existencias y se consultan en su historial propio.</p><nav className="op-buttons"><Link href={url(1,'')} aria-current={!kind?'page':undefined}>Todos</Link>{Object.entries(labels).map(([k,l])=><Link key={k} href={url(1,k)} aria-current={kind===k?'page':undefined}>{l}</Link>)}</nav>{result.error?<p role="alert">No se pudo consultar el historial de movimientos.</p>:<>{linked.error&&<p role="status">No se pudieron verificar los vínculos a despachos.</p>}<NexusDataTable key={[lotId,page,kind].join(':')} label="Historial de movimientos" scope="Efectos físicos y reservas según el tipo registrado. No es una valoración contable." columns={[{label:'Fecha'},{label:'Movimiento'},{label:'Cantidad'},{label:'Peso kg',numeric:true},{label:'Efecto físico'},{label:'Efecto en reserva'},{label:'Origen'}]} rows={rows.map(r=>{const effect=effects[r.kind],trip=trips.get(r.reference_id);return {id:r.id,search:[r.occurred_at,labels[r.kind],r.reference_id].join(' '),cells:[r.occurred_at,labels[r.kind]??r.kind,fmt(r.quantity),fmt(r.weight_kg),effect?delta(r.quantity,effect[0])+' · '+delta(r.weight_kg,effect[0])+' kg':'—',effect?delta(r.quantity,effect[1])+' · '+delta(r.weight_kg,effect[1])+' kg':'—',trip?<Link href={link('/operations',{tab:'dispatch',id:trip})+'#trip-detail'}>Despacho</Link>:['loss','return'].includes(r.kind)?<Link href={link('/operations/costing',{tab:'corrections',lot:lotId})}>Correcciones</Link>:r.kind.startsWith('transform_')&&canGenealogy?<Link href={link('/operations/transformations',{lot:lotId})}>Genealogía</Link>:<code>{r.reference_id}</code>]}})}/><OperationalPagination page={page} size={size} count={result.count} loaded={rows.length} href={p=>url(p)}/></>}</section>
}
export async function LotOrigin({org,lotId,canGenealogy}:{org:string;lotId:string;canGenealogy:boolean}){
 const client=await supabase()
 const source=await client.from('stock_lots').select('id,capital_root_id,purchase_line_id,opening_batch_id,received_qty,received_kg,received_at').eq('organization_id',org).eq('id',lotId).maybeSingle()
 const s=source.data,root=s?.capital_root_id?await client.from('stock_lots').select('id,lot_code,purchase_line_id,opening_batch_id').eq('organization_id',org).eq('id',s.capital_root_id).maybeSingle():null
 const origin=root?.data??s
 return <section className="nx-commercial-trace"><h3>Origen de existencias</h3>{source.error||!s||root&&(root.error||!root.data)?<p role="alert">No se pudo verificar el origen del lote.</p>:<><div className="nx-trip-facts"><div><small>Origen registrado</small><strong>{s.capital_root_id?'Transformación':origin?.purchase_line_id?'Compra':origin?.opening_batch_id?'Inventario inicial':'No identificado'}</strong></div><div><small>Cantidad inicial del lote</small><strong>{fmt(s.received_qty)}</strong></div><div><small>Peso inicial</small><strong>{fmt(s.received_kg)} kg</strong></div></div><p>Registro: {s.received_at}</p><nav className="op-buttons">{root?.data&&<Link href={'/operations/warehouse?'+new URLSearchParams({org,id:root.data.id})}>Lote raíz · {root.data.lot_code}</Link>}{canGenealogy&&<Link href={'/operations/transformations?'+new URLSearchParams({org,lot:lotId})}>Consultar genealogía</Link>}{origin?.opening_batch_id&&<Link href={'/operations/opening?'+new URLSearchParams({org,batch:origin.opening_batch_id})}>Inventario de apertura</Link>}</nav>{origin?.purchase_line_id&&<p>Partida de compra: <code>{origin.purchase_line_id}</code></p>}</>}</section>
}
