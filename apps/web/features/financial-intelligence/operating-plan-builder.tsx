'use client'
import {useEffect,useRef,useState} from 'react'
import {OpeningScheduleTemplate} from './opening-schedule-template'
import type {OpeningScheduleSource} from './opening-schedule-template.mjs'
import {DispatchPlanTemplate} from './dispatch-plan-template'
import {MarketReferenceInput} from './market-reference-input'
import type {MarketReference} from './market-reference-plan.mjs'
import {NexusButton} from '../design/primitives'
import {formatFinancialAmount} from '../finance/financial-model.mjs'
import {driverCatalog,createDriverDraft,buildDraftPlan,repeatMonthlyDates,draftsFromOperatingPlan,type DriverDraft,type DriverKind} from './operating-plan-editor.mjs'
import {horizonEnd} from './scenario-editor-model.mjs'
import type {CompiledOperatingPlan,OperatingPlan} from './operating-plan.mjs'
import type {ProjectionEvent} from './projection-ledger.mjs'
import type {OperatingSource} from './operating-source.mjs'
import {ProjectionError} from './projection-ledger.mjs'
import {bucketLabels} from './labels'

const errorLabels:Record<string,string>={
 INVALID_DRAFT_PERCENT:'Los porcentajes deben estar entre 0 y 100, con máximo dos decimales.',
 INVALID_DRAFT_LAG:'Los días de vencimiento deben estar entre 0 y 730.',
 INCOMPLETE_DRIVER_FIELD:'Completa los importes y cantidades del movimiento.',
 INVALID_PLAN_MONEY:'Revisa los importes monetarios (máximo dos decimales, sin separadores de miles).',
 INVALID_PLAN_QUANTITY:'La cantidad debe ser mayor que cero y tener máximo tres decimales.',
 INVALID_PAYMENT_TERMS:'Revisa los días y porcentajes de los vencimientos.',
 PAYMENT_TERMS_MUST_SUM_TO_100_PERCENT:'Los porcentajes de cada cobro o pago deben sumar 100%.',
 PLAN_ROW_OUTSIDE_HORIZON:'Hay fechas de hipótesis fuera del horizonte.',
 OPENING_SETTLEMENT_EXCEEDS_BALANCE:'El cobro o pago del saldo anterior supera el saldo disponible en la base aprobada.',
 NON_INVENTORY_REVENUE_COST_NOT_SUPPORTED:'Los ingresos por comisiones u otros servicios no pueden descargar inventario. Indica costo unitario cero.',
 INCOME_TAX_CANNOT_HAVE_RECOVERABLE_TAX:'No se permite impuesto recuperable sobre el gasto de impuesto de renta.',
 PLAN_NET_ROUNDS_TO_ZERO:'La cantidad y precio producen un importe neto de cero.',
 PLAN_AMOUNT_OVERFLOW:'El cálculo excede el rango contable permitido.',
 OPERATING_PLAN_EVENT_LIMIT:'El plan genera demasiados movimientos. Reduce filas o vencimientos.',
 OPERATING_PLAN_ROW_LIMIT:'El plan admite como máximo 240 hipótesis.',
 OPERATING_PLAN_BASE_REQUIRED:'La base contable no está habilitada.',
 INVALID_OPERATING_PLAN_ROW:'Revisa la descripción, fecha e identidad de la hipótesis.',
 INVALID_SCENARIO:'La combinación supera el límite de 2000 movimientos o no es válida.',
 DUPLICATE_PROJECTED_EVENT:'Un movimiento generado coincide con la identidad de un movimiento manual. La incorporación se canceló.',
 DUPLICATE_PROJECTED_SEQUENCE:'Un movimiento generado coincide con el orden de un movimiento manual. Cambia su secuencia antes de incorporar.',
 OPERATING_SOURCE_MANUAL_EVENTS_PRESENT:'No se puede incorporar la fuente a un escenario con movimientos independientes sin una fuente vinculada.',
 EVENT_OUTSIDE_PROJECTION_HORIZON:'Un movimiento independiente está fuera del horizonte.',
 INVALID_REPEAT_RANGE:'Selecciona una fecha válida dentro del horizonte.'
}
type Preview={key:string;data:CompiledOperatingPlan;source:OperatingSource}
const parseError=(e:unknown)=>e instanceof ProjectionError?{code:e.code,detail:e.detail}:{code:'OPERATING_PLAN_UNAVAILABLE',detail:null}
export function OperatingPlanBuilder({org,period,version,openingMonth,months,canApply,initialSource,onApply,marketReference,currency,openingSchedule}:{org:string;period:string;version:string;openingMonth:string;months:number;canApply:boolean;initialSource:OperatingSource|null;marketReference?:MarketReference|null;currency?:string;openingSchedule?:OpeningScheduleSource|null;onApply:(source:OperatingSource,events:ProjectionEvent[])=>void}){
 const [namespace,setNamespace]=useState<string|null>(initialSource?.plan.id??null),[drafts,setDrafts]=useState<DriverDraft[]>(()=>initialSource?draftsFromOperatingPlan(initialSource.plan):[]),[kind,setKind]=useState<DriverKind>('sales'),[selected,setSelected]=useState<string|null>(null)
 const [preview,setPreview]=useState<Preview|null>(null),[busy,setBusy]=useState(false),[notice,setNotice]=useState<{code:string;detail:unknown}|null>(null),[applied,setApplied]=useState(false)
 const pending=useRef<AbortController|null>(null)
 useEffect(()=>()=>{pending.current?.abort()},[])
 const end=horizonEnd(openingMonth,months),current=drafts.find(d=>d.id===selected)
 const key=JSON.stringify({org,period,version,openingMonth,months,namespace,drafts})
 const currentPreview=preview?.key===key?preview.data:null
 const money=(v:string)=>formatFinancialAmount(v,currentPreview?.projection.currency_code??currency??'COP')
 const update=(patch:Partial<DriverDraft>)=>{if(!current)return;setDrafts(old=>old.map(d=>d.id===current.id?{...d,...patch}:d))}
 function add(){
  if(drafts.length>=240)return
  const id=crypto.randomUUID()
  if(!namespace)setNamespace(crypto.randomUUID())
  setDrafts(old=>[...old,createDriverDraft(kind,id,openingMonth)]);setSelected(id);setNotice(null)
 }
 function repeat(){
  if(!current||current.kind==='opening_settlements')return
  try{
   const dates=repeatMonthlyDates(current.date,end)
   if(drafts.length+dates.length>240)throw new ProjectionError('OPERATING_PLAN_ROW_LIMIT')
   const additions=dates.map(date=>({...current,id:crypto.randomUUID(),date,values:{...current.values},terms:current.terms.map(t=>({...t}))}))
   setDrafts(old=>[...old,...additions]);setNotice(null)
  }catch(e){setNotice(parseError(e))}
 }
 function remove(){
  if(!current)return
  setDrafts(old=>old.filter(d=>d.id!==current.id));setSelected(null);setNotice(null)
 }
 async function calculate(){
  if(pending.current||!namespace||!drafts.length)return
  let plan:OperatingPlan
  try{plan=buildDraftPlan(org,version,namespace,months,drafts)}catch(e){setNotice(parseError(e));return}
  const request=new AbortController()
  pending.current=request;setBusy(true);setNotice(null);setPreview(null)
  try{
   const response=await fetch('/api/financial-intelligence/projection/operating-plan',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({period,plan}),signal:request.signal,cache:'no-store'})
   const data=await response.json()
   if(!response.ok){setNotice({code:typeof data.error==='string'?data.error:'OPERATING_PLAN_UNAVAILABLE',detail:data.detail??null});return}
   if(data?.schema_version!==1||data.plan_id!==namespace||data.scenario?.organization_id!==org||data.scenario?.classification_version_id!==version||data.scenario?.months!==months||!Array.isArray(data.scenario?.events)||!Array.isArray(data.maturity_control)||!Array.isArray(data.scheduled_after_horizon)||data.projection?.summary?.official_ledger_writes!==0)throw Error('invalid plan response')
   setPreview({key,data:data as CompiledOperatingPlan,source:{compiler_version:1,plan}});setApplied(false)
  }catch(e){if(!request.signal.aborted)setNotice({code:'OPERATING_PLAN_UNAVAILABLE',detail:null})}
  finally{if(pending.current===request){pending.current=null;setBusy(false)}}
 }
 return <section className="panel" aria-label="Generador de hipótesis operativas">
 <h3>Generar movimientos desde cantidades, precios y vencimientos</h3><p>Define las hipótesis comerciales antes de construir el diario prospectivo. Los impuestos son tasas introducidas por ti. Las compras y ventas se valoran con costos unitarios explícitos, no con un inventario FIFO simulado.</p>
 {marketReference&&<MarketReferenceInput reference={marketReference} currency={currency??''} opening={openingMonth} end={end} disabled={busy||drafts.length>=240} onAdd={draft=>{if(drafts.length>=240)return;if(!namespace)setNamespace(crypto.randomUUID());setDrafts(old=>[...old,draft]);setSelected(draft.id);setNotice(null)}}/>}
 {openingSchedule&&<OpeningScheduleTemplate source={openingSchedule} end={end} drafts={drafts} disabled={busy} onAdd={rows=>{if(drafts.length+rows.length>240)return;if(!namespace)setNamespace(crypto.randomUUID());setDrafts(old=>[...old,...rows]);setSelected(rows[0]?.id??null);setNotice(null)}}/>}
 <DispatchPlanTemplate opening={openingMonth} end={end} currency={currency??'COP'} disabled={busy} remaining={240-drafts.length} onAdd={rows=>{if(drafts.length+rows.length>240)return;if(!namespace)setNamespace(crypto.randomUUID());setDrafts(old=>[...old,...rows]);setSelected(rows[0]?.id??null);setNotice(null)}}/>
 <div className="op-grid"><label>Tipo de hipótesis<select value={kind} onChange={e=>setKind(e.target.value as DriverKind)}>{Object.entries(driverCatalog).map(([k,v])=><option value={k} key={k}>{v.label}</option>)}</select></label><NexusButton type="button" variant="secondary" disabled={busy||drafts.length>=240} onClick={add}>Agregar hipótesis</NexusButton></div>
 {drafts.length>0&&<label>Hipótesis ({drafts.length}/240)<select value={selected??''} onChange={e=>setSelected(e.target.value||null)}><option value="">Seleccionar para editar</option>{drafts.map(d=><option key={d.id} value={d.id}>{d.date} · {driverCatalog[d.kind].label} · {d.label||'Sin nombre'}</option>)}</select></label>}
 {current&&<div className="op-grid"><label>Concepto<input maxLength={100} value={current.label} onChange={e=>update({label:e.target.value})}/></label><label>Fecha prevista<input type="date" value={current.date} onChange={e=>update({date:e.target.value})}/></label>
 {driverCatalog[current.kind].fields.map(f=><label key={f.key}>{f.label}{f.type==='choice'?<select value={current.values[f.key]} onChange={e=>update({values:{...current.values,[f.key]:e.target.value}})}>{f.choices.map(v=><option key={v} value={v}>{bucketLabels[v]??v}</option>)}</select>:<input inputMode="decimal" maxLength={f.type==='percent'?6:25} value={current.values[f.key]} onChange={e=>update({values:{...current.values,[f.key]:e.target.value}})}/>}</label>)}
 </div>}
 {current&&driverCatalog[current.kind].terms&&<div><h4>{current.kind==='sales'?'Plazos de cobro':'Plazos de pago'}</h4><p>El plazo se calcula en días calendario desde la fecha prevista. Los porcentajes deben sumar exactamente 100%.</p>{current.terms.map((t,i)=><div className="op-grid" key={i}><label>Días desde el movimiento<input inputMode="numeric" maxLength={3} value={t.days} onChange={e=>update({terms:current.terms.map((x,j)=>i===j?{...x,days:e.target.value}:x)})}/></label><label>Porcentaje (%)<input inputMode="decimal" maxLength={6} value={t.percent} onChange={e=>update({terms:current.terms.map((x,j)=>i===j?{...x,percent:e.target.value}:x)})}/></label><NexusButton type="button" variant="secondary" disabled={current.terms.length<=1} onClick={()=>update({terms:current.terms.filter((_,j)=>j!==i)})}>Quitar plazo</NexusButton></div>)}<NexusButton type="button" variant="secondary" disabled={current.terms.length>=12} onClick={()=>update({terms:[...current.terms,{days:'30',percent:''}]})}>Añadir plazo</NexusButton></div>}
 {current&&<div className="op-buttons">{current.kind!=='opening_settlements'&&<NexusButton type="button" variant="secondary" onClick={repeat}>Duplicar cada mes restante</NexusButton>}<NexusButton type="button" variant="secondary" onClick={remove}>Eliminar hipótesis</NexusButton></div>}
 <div className="op-buttons"><NexusButton type="button" variant="secondary" busy={busy} disabled={busy||!drafts.length} onClick={()=>void calculate()}>{busy?'Calculando…':'Calcular proyección operativa'}</NexusButton></div>
 {notice&&<p role="alert">{errorLabels[notice.code]??'No se pudo calcular la proyección. Verifica los datos y la disponibilidad de la base.'}{typeof notice.detail==='string'&&drafts.some(d=>d.id===notice.detail)&&<button type="button" onClick={()=>setSelected(String(notice.detail))}>Revisar hipótesis</button>}</p>}
 {preview&&!currentPreview&&<p role="status">Las hipótesis cambiaron. Recalcula antes de importar movimientos.</p>}
 {currentPreview&&<div><h4>Resultado de la generación</h4><p>{currentPreview.scenario.events.length} movimientos contables previstos · resultado neto {money(currentPreview.projection.summary.total_net_profit)} · efectivo final {money(currentPreview.projection.summary.cash_flow.closing_cash)}.</p><p>Déficit máximo de efectivo: {money(currentPreview.projection.summary.cash_flow.maximum_funding_gap)}. Se supone que los pagos de un día ocurren antes que los recaudos del mismo día.</p>
 <div className="table-wrap"><table><thead><tr><th>Cuenta</th><th>Saldo inicial sin programar</th><th>Saldo final</th><th>Vencimientos posteriores</th></tr></thead><tbody>{currentPreview.maturity_control.map(m=><tr key={m.bucket}><th scope="row">{bucketLabels[m.bucket]??m.bucket}</th><td>{money(m.opening_unscheduled)}</td><td>{money(m.closing_balance)}</td><td>{money(m.scheduled_after_horizon)}</td></tr>)}</tbody></table></div>
 {currentPreview.scheduled_after_horizon.length>0&&<details><summary>{currentPreview.scheduled_after_horizon.length} vencimientos después del horizonte</summary><div className="table-wrap"><table><thead><tr><th>Concepto</th><th>Fecha</th><th>Cuenta</th><th>Importe</th></tr></thead><tbody>{currentPreview.scheduled_after_horizon.map((m,i)=><tr key={m.source_id+':'+i}><td>{m.source_label}</td><td>{m.due_date}</td><td>{bucketLabels[m.bucket]??m.bucket}</td><td>{money(m.amount)}</td></tr>)}</tbody></table></div></details>}
 <p>Al incorporar, se conserva la fuente de hipótesis y se reemplazan únicamente los movimientos generados por ella. Los ajustes manuales permanecen; revisa posibles conflictos de secuencia antes de guardar.</p><NexusButton type="button" disabled={!canApply||busy||applied||!preview} onClick={()=>{if(preview){setNotice(null);try{onApply(preview.source,currentPreview.scenario.events);setApplied(true)}catch(e){setApplied(false);setNotice(parseError(e))}}}}>Incorporar hipótesis y movimientos</NexusButton>
 {applied&&<p role="status">Hipótesis incorporadas. Guarda el escenario para conservarlas.</p>}{!canApply&&<p role="status">No se reemplazan movimientos manuales preexistentes sin una fuente vinculada. Utiliza un escenario vacío.</p>}</div>}
 </section>
}
