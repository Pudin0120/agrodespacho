'use client'
import {useState} from 'react'
import {useRouter} from 'next/navigation'
import {CommandForm} from './forms'
export type TransformLot={lot_id:string;lot_code:string;branch_id:string;product_id:string;presentation_id:string;on_hand_qty:number;on_hand_kg:number;reserved_qty:number;root_lot_id:string;root_lot_code:string;derived:boolean;derived_review_required:boolean;quality_state:string;operable:boolean;capitalized:boolean}
const v=(f:FormData,k:string)=>String(f.get(k)??'').trim()
const valid=(s:string)=>/^[0-9]{1,9}(\.[0-9]{1,3})?$/.test(s)&&Number(s)>0
const eligible=(l:TransformLot)=>l.capitalized&&l.operable&&Number(l.reserved_qty)===0&&Number(l.on_hand_qty)>0&&Number(l.on_hand_kg)>0
export function LotSplit({org,lot,unit}:{org:string;lot:TransformLot;unit:string}){
 const router=useRouter(),[qty,setQty]=useState(''),[kg,setKg]=useState(''),[done,setDone]=useState(false)
 const ok=valid(qty)&&valid(kg)&&Number(qty)<Number(lot.on_hand_qty)&&Number(kg)<Number(lot.on_hand_kg)&&(!['bag','crate','unit'].includes(unit)||Number.isInteger(Number(qty)))&&(unit!=='kg'||Number(qty)===Number(kg))&&(unit!=='tonne'||Math.round(Number(qty)*1e6)===Math.round(Number(kg)*1000))
 return <CommandForm org={org} action="lot.split" label="Confirmar división" disabled={done||!eligible(lot)||!ok} onConfirmed={id=>{setDone(true);router.push('/operations/transformations?'+new URLSearchParams({org,lot:id}))}} build={f=>({lot_code:v(f,'code'),note:v(f,'note'),inputs:[{lot_id:lot.lot_id,quantity:qty,weight_kg:kg}]})}>
 <p>Origen: {lot.lot_code} · {lot.on_hand_qty} unidades / {lot.on_hand_kg} kg.</p><label>Nuevo código único<input name="code" required maxLength={100}/></label><label>Cantidad que se separa<input value={qty} required inputMode="decimal" onChange={e=>{const x=e.target.value;setQty(x);if(unit==='kg')setKg(x);else if(unit==='tonne'&&valid(x))setKg(String(Math.round(Number(x)*1e6)/1000))}}/></label><label>Peso real separado (kg)<input value={kg} required inputMode="decimal" onChange={e=>setKg(e.target.value)}/></label><label>Motivo<textarea name="note" required minLength={5} maxLength={500}/></label>
 {ok&&<p>Remanente estimado: {(Number(lot.on_hand_qty)-Number(qty)).toFixed(3)} unidades · {(Number(lot.on_hand_kg)-Number(kg)).toFixed(3)} kg.</p>}<p>El lote nuevo conserva la procedencia contable. Para trasladarlo, utiliza después el flujo de traslados con recepción independiente. Si el origen tiene inspección vigente, el nuevo lote requiere una inspección propia.</p><label className="confirm"><input type="checkbox" required/>Confirmo la separación física y los pesos.</label></CommandForm>
}
export function LotMerge({org,lot,choices}:{org:string;lot:TransformLot;choices:TransformLot[]}){
 const router=useRouter(),[ids,setIds]=useState<string[]>([]),[done,setDone]=useState(false)
 const options=choices.filter(x=>x.lot_id!==lot.lot_id&&x.root_lot_id===lot.root_lot_id&&x.branch_id===lot.branch_id&&x.quality_state===lot.quality_state&&eligible(x)),selected=[lot,...options.filter(x=>ids.includes(x.lot_id))]
 const totalQty=selected.reduce((n,x)=>n+Math.round(Number(x.on_hand_qty)*1000),0)/1000,totalKg=selected.reduce((n,x)=>n+Math.round(Number(x.on_hand_kg)*1000),0)/1000
 return <CommandForm org={org} action="lot.merge" label="Confirmar consolidación" disabled={done||!eligible(lot)||selected.length<2||selected.length>20||selected.length!==ids.length+1} onConfirmed={id=>{setDone(true);router.push('/operations/transformations?'+new URLSearchParams({org,lot:id}))}} build={f=>({lot_code:v(f,'code'),note:v(f,'note'),inputs:selected.map(x=>({lot_id:x.lot_id,quantity:String(x.on_hand_qty),weight_kg:String(x.on_hand_kg)}))})}>
 <p>Se utiliza todo el saldo de cada lote de entrada. La consolidación exige igual procedencia, presentación, sucursal y clasificación. El servidor vuelve a comprobar estos requisitos.</p><p>Lote principal: {lot.lot_code} · {lot.on_hand_qty} unidades.</p>
 {options.map(x=><label className="confirm" key={x.lot_id}><input type="checkbox" checked={ids.includes(x.lot_id)} disabled={!ids.includes(x.lot_id)&&ids.length>=19} onChange={e=>setIds(old=>e.target.checked?[...old,x.lot_id]:old.filter(id=>id!==x.lot_id))}/>{x.lot_code} · {x.on_hand_qty} unidades / {x.on_hand_kg} kg</label>)}
 {!options.length&&<p>No hay otros lotes compatibles en esta consulta.</p>}<p>Total consolidado: {totalQty} unidades · {totalKg} kg.</p><label>Nuevo código único<input name="code" maxLength={100} required/></label><label>Motivo<textarea name="note" minLength={5} maxLength={500} required/></label><label className="confirm"><input type="checkbox" required/>Confirmo la consolidación física completa.</label></CommandForm>
}
