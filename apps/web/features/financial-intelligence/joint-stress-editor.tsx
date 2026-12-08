'use client'
import {useState} from 'react'
import type {StressInput} from './operating-sensitivity.mjs'
import type {RiskDefinition} from './risk-policy.mjs'
type Draft={label:string;weight:string;stress:Record<keyof StressInput,string>}
export function JointStressEditor({org,scenario,revision,initial,rules,currency,stressDefinitions,riskDefinitions}:{org:string;scenario:string;revision:string;initial:Draft[];rules:Record<string,string>;currency:string;stressDefinitions:Record<keyof StressInput,string>;riskDefinitions:Record<string,RiskDefinition>}){
 const keys=Object.keys(stressDefinitions) as (keyof StressInput)[]
 const blank=(i:number):Draft=>({label:i===0?'Base':'Estado '+(i+1),weight:'',stress:Object.fromEntries(keys.map(k=>[k,'0'])) as Draft['stress']})
 const [rows,setRows]=useState<Draft[]>(()=>initial.length>=2&&initial.length<=9?initial:[blank(0),blank(1)])
 const total=rows.reduce((n,r)=>n+(/^\d{1,5}$/.test(r.weight)?Number(r.weight):0),0)
 const update=(i:number,patch:Partial<Draft>)=>setRows(old=>old.map((r,j)=>j===i?{...r,...patch}:r))
 const validWeights=rows.every(r=>/^\d{1,5}$/.test(r.weight)&&Number(r.weight)>0&&Number(r.weight)<=10000)&&total===10000
 return <form method="get"><input type="hidden" name="org" value={org}/><input type="hidden" name="scenario" value={scenario}/><input type="hidden" name="revision" value={revision}/><input type="hidden" name="mode" value="joint-stress"/>
 {rows.map((r,i)=><fieldset key={i}><legend>Estado conjunto {i+1}</legend><div className="op-grid"><label>Nombre<input name="state_label" maxLength={80} required value={r.label} onChange={e=>update(i,{label:e.target.value})}/></label><label>Probabilidad (puntos básicos)<input name="state_weight" type="number" min={1} max={10000} step={1} required value={r.weight} onChange={e=>update(i,{weight:e.target.value})}/></label>{keys.map(k=><label key={k}>{stressDefinitions[k]} ({k==='collection_delay_days'?'días':'puntos básicos'})<input name={'state_'+k} type="number" min={k==='collection_delay_days'?0:-9000} max={k==='collection_delay_days'?365:20000} step={1} required value={r.stress[k]} onChange={e=>setRows(old=>old.map((row,j)=>j===i?{...row,stress:{...row.stress,[k]:e.target.value}}:row))}/></label>)}</div></fieldset>)}
 <p aria-live="polite">Masa asignada: {(total/100).toFixed(2)} %. Debe ser 100 % y cada estado debe tener peso positivo.</p>
 <div className="op-grid"><button type="button" disabled={rows.length>=9} onClick={()=>setRows(old=>[...old,blank(old.length)])}>Añadir estado</button><button type="button" disabled={rows.length<=2} onClick={()=>setRows(old=>old.slice(0,-1))}>Quitar último estado</button></div>
 <fieldset><legend>Define al menos un límite financiero</legend><div className="op-grid">{Object.entries(riskDefinitions).map(([k,d])=><label key={k}>{d.label} · {d.direction==='min'?'mínimo':'máximo'} ({d.unit==='money'?currency:d.unit==='percent'?'%':d.unit==='multiple'?'veces':'días'})<input name={k} inputMode="decimal" maxLength={d.unit==='money'?26:14} defaultValue={rules[k]??''} placeholder="Sin límite"/></label>)}</div></fieldset><button type="submit" disabled={!validWeights}>Evaluar estados conjuntos</button></form>
}
