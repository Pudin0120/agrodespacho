'use client'
import Link from 'next/link'
import {useState,useRef,type FormEvent,type ChangeEvent} from 'react'
import {commercialStressFields,analyzeCommercialStress,validateCommercialStress,type CommercialStressAlternative,type CommercialStressField,type CommercialStressPolicy,type CommercialStressResult,type CommercialStressBridge} from './commercial-volume-stress.mjs'
import type {LogisticsEfficiency} from './logistics-efficiency.mjs'
import {RobustCommercialPricingPanel} from './robust-commercial-pricing-panel'
import {CommercialPriceGridPanel} from './commercial-price-grid-panel'
import {LogisticsPagedTable} from './logistics-paged-table'
import {NexusDataTable} from '../design/nexus-data-table'
const fields=Object.keys(commercialStressFields) as CommercialStressField[]
const base=(label:string):CommercialStressAlternative=>({label,volume_bps:0,sales_price_bps:0,commission_bps:0,goods_cost_bps:0,loss_cost_bps:0,variable_logistics_bps:0,fixed_logistics_bps:0})
const reasons:Record<string,string>={incomplete_read:'Lectura incompleta',other_currency:'Partidas en otras monedas',empty_period:'No hay partidas',incomplete_commercial_equation:'Componentes económicos no conciliados o no revisados en todas las partidas',minimum_contribution:'Contribución inferior a la meta',maximum_logistics_cost:'Costo logístico superior al límite'}
const bridgeLabels:Record<keyof CommercialStressBridge,string>={volume_effect:'Volumen al costo y precio base',sales_price_effect:'Precio de venta propia',commission_effect:'Comisiones unitarias',goods_cost_effect:'Costo de mercancía',loss_cost_effect:'Costo de pérdidas',variable_logistics_effect:'Costo logístico variable',fixed_logistics_effect:'Costo logístico fijo'}
type Draft={id:number;value:CommercialStressAlternative}
export function CommercialStressWorkspace({r,names}:{r:LogisticsEfficiency;names:Record<string,string>}){
 const [fixed,setFixed]=useState(''),[min,setMin]=useState(r.summary?.known_contribution??'0'),[max,setMax]=useState('')
 const [drafts,setDrafts]=useState<Draft[]>([{id:1,value:base('Referencia sin cambios')}]),[nextId,setNextId]=useState(2)
 const [result,setResult]=useState<CommercialStressResult|null>(null),[selected,setSelected]=useState(''),[message,setMessage]=useState(''),[confirmed,setConfirmed]=useState(false),[busy,setBusy]=useState(false)
 const file=useRef<HTMLInputElement>(null),lock=useRef(false)
 const name=(key:string)=>key==='unassigned'?'Sin asignar':names[key]??key
 const fmt=(v:string|null|undefined,suffix=' '+r.currency_code)=>v==null?'—':v+suffix
 const edit=(id:number,patch:Partial<CommercialStressAlternative>)=>{setDrafts(v=>v.map(d=>d.id===id?{...d,value:{...d.value,...patch}}:d));reset()}
 function reset(){setResult(null);setConfirmed(false);setMessage('')}
 function add(){if(drafts.length>=8)return;setDrafts(v=>[...v,{id:nextId,value:base('Alternativa '+nextId)}]);setNextId(n=>n+1);reset()}
 function submit(e:FormEvent<HTMLFormElement>){
  e.preventDefault();setResult(null);setMessage('')
  try{
   if(!confirmed||lock.current||!/^\d{1,5}$/.test(fixed))throw Error('input')
   const p:CommercialStressPolicy={fixed_logistics_share_bps:Number(fixed),minimum_contribution:min,maximum_logistics_cost:max||null,alternatives:drafts.map(d=>d.value)}
   setResult(analyzeCommercialStress(r,p));setSelected('')
  }catch{setMessage('Comprueba los límites, los ajustes enteros y la proporción de costo fijo. No se pudo calcular la simulación.')}
 }
 function save(policyOnly:boolean){
  if(!result)return
  const payload=policyOnly?{schema_version:1,source:result.source,organization_id:result.organization_id,currency_code:result.currency_code,scope:result.scope,policy:result.policy}:result
  const url=URL.createObjectURL(new Blob([JSON.stringify(payload,null,2)],{type:'application/json'})),a=document.createElement('a');a.href=url;a.download='agrodespacho-estres-comercial-'+(policyOnly?'hipotesis':'resultados')+'-'+r.scope.to+'.json';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000)
 }
 async function restore(e:ChangeEvent<HTMLInputElement>){
  const f=e.target.files?.[0];if(!f||lock.current)return
  lock.current=true;setBusy(true);reset()
  try{
   if(f.size>1000000)throw Error('size')
   const data=JSON.parse(await f.text())
   if(data?.schema_version!==1||data.source!=='historical_commercial_volume_price_stress'||data.organization_id!==r.organization_id||data.currency_code!==r.currency_code||data.scope?.from!==r.scope.from||data.scope?.to!==r.scope.to||data.scope?.dimension!==r.scope.dimension)throw Error('scope')
   const p=validateCommercialStress(data.policy)
   setFixed(String(p.fixed_logistics_share_bps));setMin(p.minimum_contribution);setMax(p.maximum_logistics_cost??'');setDrafts(p.alternatives.map((value,i)=>({id:i+1,value})));setNextId(p.alternatives.length+1);setMessage('Hipótesis restauradas; confirma y recalcula con los datos consultados. No se reutilizan las cifras anteriores.')
  }catch{setMessage('Archivo inválido o perteneciente a otro ámbito.')}
  finally{lock.current=false;setBusy(false);if(file.current)file.current.value=''}
 }
 const detail=result?.cases.find(c=>c.key===selected)??result?.cases[0]
 const c=r.summary?.commercial
 return <section className="panel"><h2>Escenarios de volumen, precios y costos comerciales</h2><p>Examina hipótesis sobre el peso, el precio de venta propia, la comisión y los costos unitarios, manteniendo constante la mezcla de operaciones dentro de cada grupo. El peso despachado no equivale al peso aceptado. La mercancía de terceros no se trata como ingreso propio.</p>
 {c&&<p>Partidas con ecuación comercial reconciliada y revisada: <strong>{c.items} / {r.summary?.items??0}</strong>. Venta propia: {fmt(c.direct_sales)} · Comisiones: {fmt(c.commissions)} · Mercancía: {fmt(c.goods_cost)} · Pérdidas: {fmt(c.loss_cost)} · Logística: {fmt(c.logistics_cost)}. Estos importes corresponden exclusivamente a la cobertura indicada. <Link href={'/analytics/logistics-efficiency/evidence?'+new URLSearchParams({org:r.organization_id,...r.scope,reason:'all',eligibility:'excluded_commercial'})}>Consultar partidas excluidas de la simulación</Link>.</p>}
 <label>Restaurar hipótesis JSON<input ref={file} type="file" accept=".json,application/json" disabled={busy} onChange={restore}/></label>
 <form method="post" className="operation-form" onSubmit={submit}>
 <fieldset disabled={busy}><legend>Restricciones e hipótesis comunes</legend><div className="op-grid"><label>Proporción fija del costo logístico (pb)<input required type="number" min={0} max={10000} step={1} placeholder="Define la proporción" value={fixed} onChange={e=>{setFixed(e.target.value);reset()}}/></label><label>Contribución mínima ({r.currency_code})<input required inputMode="decimal" pattern="-?[0-9]{1,22}([.][0-9]{1,8})?" maxLength={32} value={min} onChange={e=>{setMin(e.target.value);reset()}}/></label><label>Costo logístico máximo ({r.currency_code})<input inputMode="decimal" pattern="[0-9]{1,22}([.][0-9]{1,8})?" maxLength={31} placeholder="Sin límite" value={max} onChange={e=>{setMax(e.target.value);reset()}}/></label></div><p>100 pb = 1 %. Define cuánto del costo registrado se mantiene aunque el volumen llegue a cero: 0 significa totalmente variable y 10000 totalmente fijo. No es una clasificación observada de los contratos.</p></fieldset>
 <fieldset disabled={busy}><legend>Alternativas independientes (máximo 8)</legend>{drafts.map(d=><article className="nx-eco-card" key={d.id}><div className="nx-eco-head"><h3>Alternativa</h3><button type="button" className="secondary" disabled={drafts.length===1} onClick={()=>{setDrafts(v=>v.filter(x=>x.id!==d.id));reset()}}>Quitar</button></div><label>Nombre<input minLength={2} maxLength={80} required value={d.value.label} onChange={e=>edit(d.id,{label:e.target.value})}/></label><div className="op-grid">{fields.map(k=><label key={k}>{commercialStressFields[k]} · cambio (pb)<input type="number" required min={-10000} max={30000} step={1} value={Number.isFinite(d.value[k])?d.value[k]:''} onChange={e=>edit(d.id,{[k]:e.target.value===''?NaN:Number(e.target.value)})}/></label>)}</div></article>)}<button type="button" className="secondary" disabled={drafts.length>=8} onClick={add}>Agregar alternativa</button><p>Primero se ajusta el volumen, luego los precios y costos unitarios. −10000 pb elimina el componente afectado; 30000 pb lo multiplica por cuatro. Los resultados no predicen la reacción de clientes ni la disponibilidad de vehículos.</p></fieldset>
 <label className="confirm"><input type="checkbox" required disabled={busy} checked={confirmed} onChange={e=>{setConfirmed(e.target.checked);if(!e.target.checked)setResult(null)}}/>Confirmo que la distribución fija/variable y los cambios introducidos son hipótesis gerenciales, no cotizaciones, liquidaciones ni movimientos reales.</label><button type="submit" disabled={!confirmed||busy}>Calcular escenarios comerciales</button></form>
 {message&&<p role="status">{message}</p>}
 {result&&<><h3>Comparación de escenarios</h3>{result.blockers.length>0&&<p role="alert">{result.blockers.map(k=>reasons[k]??k).join(' · ')}. No se publican escenarios a partir de una base incompleta.</p>}
 {result.baseline&&<><p>Contribución observada: {fmt(result.baseline.contribution)} · Peso: {fmt(result.baseline.weight_kg,' kg')} · Margen operativo de contribución: {fmt(result.baseline.contribution_margin_percent,' %')}.</p>
 <NexusDataTable label="Alternativas de volumen y precio" columns={[{label:'Alternativa'},{label:'Peso',numeric:true},{label:'Venta propia',numeric:true},{label:'Comisiones',numeric:true},{label:'Mercancía y pérdida: ver detalle'},{label:'Logística',numeric:true},{label:'Contribución',numeric:true},{label:'Cambio contribución',numeric:true},{label:'Estado'}]} rows={result.cases.map(c=>({id:c.key,search:c.label,cells:[c.label,fmt(c.totals.weight_kg,' kg'),fmt(c.totals.direct_sales),fmt(c.totals.commissions),fmt(c.totals.goods_cost)+' / '+fmt(c.totals.loss_cost),fmt(c.totals.logistics_cost),fmt(c.totals.contribution),fmt(c.contribution_change),c.feasible?result.frontier.includes(c.key)?'Factible · no dominada':'Factible':c.blockers.map(k=>reasons[k]??k).join(' · ')]}))}/>
 <p>La frontera identifica casos factibles no dominados en contribución y costo logístico. No selecciona contratos, precios ni volúmenes automáticamente.</p>
 {detail&&<><label>Detalle de alternativa<select value={detail.key} onChange={e=>setSelected(e.target.value)}>{result.cases.map(c=><option key={c.key} value={c.key}>{c.label}</option>)}</select></label><h4>{detail.label}</h4><p>Logística fija: {fmt(detail.fixed_logistics_cost)} · Logística variable: {fmt(detail.variable_logistics_cost)} · Contribución/kg: {fmt(detail.totals.contribution_per_kg,' '+r.currency_code+'/kg')} · Margen de contribución: {fmt(detail.totals.contribution_margin_percent,' %')}.</p>
 <NexusDataTable label="Puente exacto de contribución" columns={[{label:'Componente'},{label:'Efecto',numeric:true}]} rows={Object.entries(detail.bridge).map(([k,v])=>({id:k,search:bridgeLabels[k as keyof CommercialStressBridge],cells:[bridgeLabels[k as keyof CommercialStressBridge],fmt(v)]}))}/>
 <p>La suma de los efectos coincide con el cambio total de contribución. El orden de aplicación es explícito y la descomposición no identifica causalidad.</p>
 <LogisticsPagedTable key={detail.key} label="Impacto comercial por grupo" columns={[{label:'Grupo'},{label:'Peso alternativo',numeric:true},{label:'Venta propia',numeric:true},{label:'Comisiones',numeric:true},{label:'Costo mercancía',numeric:true},{label:'Pérdidas',numeric:true},{label:'Costo logístico',numeric:true},{label:'Contribución inicial',numeric:true},{label:'Contribución alternativa',numeric:true},{label:'Variación',numeric:true}]} rows={detail.groups.map(g=>({id:g.key,search:name(g.key)+' '+g.key,cells:[name(g.key),fmt(g.alternative.weight_kg,' kg'),fmt(g.alternative.direct_sales),fmt(g.alternative.commissions),fmt(g.alternative.goods_cost),fmt(g.alternative.loss_cost),fmt(g.alternative.logistics_cost),fmt(g.baseline.contribution),fmt(g.alternative.contribution),fmt(g.contribution_change)]}))}/></>}</>}
 {result.status==='calculated'&&<><CommercialPriceGridPanel key={JSON.stringify(result.policy)} source={r} stress={result}/><RobustCommercialPricingPanel key={'robust:'+JSON.stringify(result.policy)} source={r} stress={result}/></>}
 <button type="button" className="secondary" onClick={()=>save(true)}>Exportar hipótesis JSON</button> <button type="button" className="secondary" onClick={()=>save(false)}>Exportar resultados JSON</button></>}
 </section>
}
