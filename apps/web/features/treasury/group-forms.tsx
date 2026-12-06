'use client'
import {useState} from 'react'
import {FinanceForm} from '../finance/forms'
import type {Journal,Statement} from './forms'
const money=(value:number|string)=>new Intl.NumberFormat('es-CO',{minimumFractionDigits:2,maximumFractionDigits:2}).format(Number(value))
function cents(v:number|string){
 const s=String(v),m=/^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(s)
 if(!m)return null
 const x=BigInt(m[2])*100n+BigInt((m[3]??'').padEnd(2,'0'))
 return m[1]?-x:x
}
export function GroupReconciliation({org,account,lines,movements}:{org:string;account:string;lines:Statement[];movements:Journal[]}){
 const [selectedLines,setLines]=useState<string[]>([]),[selectedMovements,setMovements]=useState<string[]>([])
 const ls=lines.filter(l=>selectedLines.includes(l.statement_id)),ms=movements.filter(m=>selectedMovements.includes(m.movement_id))
 const valuesL=ls.map(l=>cents(l.signed_amount)),valuesM=ms.map(m=>{const n=cents(m.amount);return n===null?null:m.direction==='in'?n:-n})
 const sum=(v:(bigint|null)[])=>v.reduce<bigint>((a,b)=>a+(b??0n),0n),left=sum(valuesL),right=sum(valuesM)
 const valid=ls.length>0&&ms.length>0&&ls.length===selectedLines.length&&ms.length===selectedMovements.length&&valuesL.every(x=>x!==null&&x!==0n&&(x>0n)===(left>0n))&&valuesM.every(x=>x!==null&&x!==0n&&(x>0n)===(right>0n))&&left===right
 const toggle=(xs:string[],id:string)=>xs.includes(id)?xs.filter(x=>x!==id):xs.length<50?[...xs,id]:xs
 return <FinanceForm org={org} action="bank.group_create" label="Proponer conciliación" disabled={!valid} build={f=>({account_id:account,statement_ids:selectedLines,movement_ids:selectedMovements,note:String(f.get('note')??'').trim()})} onConfirmed={()=>{setLines([]);setMovements([])}}>
 <p>Selecciona movimientos del mismo sentido, de esta cuenta y con fechas compatibles. El servidor valida el importe exacto y el intervalo de siete días entre todos los registros.</p>
 <div className="op-grid"><div><h3>Extracto bancario</h3>{lines.map(l=><label className="confirm" key={l.statement_id}><input type="checkbox" checked={selectedLines.includes(l.statement_id)} onChange={()=>setLines(xs=>toggle(xs,l.statement_id))}/>{l.business_date} · {l.external_id} · {money(l.signed_amount)}</label>)}{!lines.length&&<p>No hay líneas disponibles.</p>}</div>
 <div><h3>Diario de tesorería</h3>{movements.map(m=><label className="confirm" key={m.movement_id}><input type="checkbox" checked={selectedMovements.includes(m.movement_id)} onChange={()=>setMovements(xs=>toggle(xs,m.movement_id))}/>{m.business_date} · {m.external_reference} · {m.direction==='in'?'+':'−'}{money(m.amount)}</label>)}{!movements.length&&<p>No hay movimientos disponibles.</p>}</div></div>
 <p>Extracto: {left.toString()} centavos · Diario: {right.toString()} centavos · {valid?'Coincidencia de importes':'Selección pendiente o incompatible'}</p>
 <label>Justificación<textarea required minLength={5} maxLength={500} name="note"/></label><label className="confirm"><input type="checkbox" required/>Confirmo que estos registros corresponden al mismo conjunto de pagos o cobros.</label>
 </FinanceForm>
}
export function ReviewGroup({org,id,decision}:{org:string;id:string;decision:'approved'|'rejected'}){
 return <FinanceForm org={org} action="bank.group_review" label={decision==='approved'?'Aprobar conciliación':'Rechazar y liberar registros'} build={f=>({id,decision,note:String(f.get('note')??'').trim()})}><label>Justificación<textarea required minLength={5} maxLength={500} name="note"/></label><label className="confirm"><input required type="checkbox"/>Revisé los soportes y los importes.</label></FinanceForm>
}
