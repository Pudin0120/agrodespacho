'use client'
import {useMemo,useState} from 'react'
import {useRouter} from 'next/navigation'
import {MutationForm} from '../../lib/mutation-form'
import {NexusButton} from '../design/primitives'
import {scenarioOperation} from './scenario-actions'
import type {OpeningScheduleSource} from './opening-schedule-template.mjs'
import {DirectCostEditor} from './direct-cost-editor'
import {OperatingPlanBuilder} from './operating-plan-builder'
import {allBuckets,eventCatalog,defaultEventPayload,allowedChoices,validateEditorEvents,horizonEnd,mergeGeneratedEvents} from './scenario-editor-model.mjs'
import {ProjectionError,type ProjectionEvent} from './projection-ledger.mjs'
import type {ScenarioRevision} from './scenario-replay.mjs'
import type {MarketReference} from './market-reference-plan.mjs'
import type {OperatingSource} from './operating-source.mjs'
import {bucketLabels} from './labels'

const valueLabels:Record<string,string>={...bucketLabels,operating:'Operación',investing:'Inversión',financing:'Financiación',none:'Sin movimiento de efectivo'}
const errorLabels:Record<string,string>={INVALID_PROJECTED_EVENT:'Revisa fecha, descripción y secuencia.',INVALID_PROJECTED_AMOUNT:'Importe inválido: usa hasta dos decimales, sin separadores de miles.',INVALID_PROJECTED_BUCKET:'Selecciona una categoría compatible.',INVALID_EVENT_PAYLOAD:'Faltan campos o hay datos incompatibles.',PROJECTED_VOUCHER_UNBALANCED:'Los débitos y créditos deben coincidir.',INVALID_PROJECTED_LINE:'Cada línea debe tener un único lado positivo.',DUPLICATE_PROJECTED_BUCKET:'No repitas categorías en un comprobante manual.',CASH_FLOW_CLASSIFICATION_MISMATCH:'La clasificación de efectivo no coincide con el movimiento.',DUPLICATE_PROJECTED_SEQUENCE:'Dos movimientos no pueden tener la misma fecha y secuencia.',DUPLICATE_PROJECTED_EVENT:'Existe una referencia duplicada.',EVENT_OUTSIDE_PROJECTION_HORIZON:'Fecha fuera del horizonte seleccionado.'}
const str=(v:unknown)=>typeof v==='string'?v:''
type ManualLine={bucket:string;debit:string;credit:string}
const readLines=(p:Record<string,unknown>):ManualLine[]=>Array.isArray(p.lines)?p.lines.map(l=>({bucket:str(l?.bucket),debit:str(l?.debit),credit:str(l?.credit)})):[]
function cloneEvents(e:ProjectionEvent[]){return e.map(v=>({...v,payload:JSON.parse(JSON.stringify(v.payload)) as Record<string,unknown>}))}
export function ScenarioEditor({org,period,classificationVersion,openingMonth,revision,generatedEventIds=[],marketReference,currency,openingSchedule}:{org:string;period:string;classificationVersion:string;openingMonth:string;revision?:ScenarioRevision;generatedEventIds?:string[];marketReference?:MarketReference|null;currency?:string;openingSchedule?:OpeningScheduleSource|null}){
 const router=useRouter()
 const [events,setEvents]=useState<ProjectionEvent[]>(()=>cloneEvents(revision?.events??[])),[months,setMonths]=useState(revision?.months??12),[kind,setKind]=useState('sale'),[selected,setSelected]=useState<string|null>(null),[confirmed,setConfirmed]=useState(false)
 const [source,setSource]=useState<OperatingSource|null>(revision?.operating_source??null),[generatedIds,setGeneratedIds]=useState(()=>new Set(generatedEventIds)),[sourceEpoch,setSourceEpoch]=useState(0)
 const errors=useMemo(()=>validateEditorEvents(events,openingMonth,months),[events,openingMonth,months])
 const end=horizonEnd(openingMonth,months),maxDate=new Date(Date.parse(end+'T00:00:00Z')-86400000).toISOString().slice(0,10)
 const current=events.find(e=>e.id===selected)
 const update=(id:string,patch:Partial<ProjectionEvent>)=>{if(!generatedIds.has(id))setEvents(old=>old.map(e=>e.id===id?{...e,...patch}:e))}
 function patchPayload(key:string,v:unknown){
  if(!current)return
  const payload={...current.payload,[key]:v}
  if(current.kind==='expense'&&key==='expense_bucket'&&v!=='finance_expense')payload.cash_flow='operating'
  update(current.id,{payload})
 }
 function add(){
  if(events.length>=2000||!Object.hasOwn(eventCatalog,kind))return
  const id=crypto.randomUUID(),max=events.filter(e=>e.business_date===openingMonth).reduce((n,e)=>Math.max(n,e.sequence),0)
  if(max>=1000000)return
  setEvents(old=>[...old,{id,business_date:openingMonth,sequence:max+1,kind,description:eventCatalog[kind].label,payload:defaultEventPayload(kind)}]);setSelected(id)
 }
 function remove(id:string){if(generatedIds.has(id))return;setEvents(old=>old.filter(e=>e.id!==id));if(selected===id)setSelected(null)}
 const manual=current?.kind==='manual'?readLines(current.payload):[]
 function lineChange(i:number,k:keyof ManualLine,v:string){patchPayload('lines',manual.map((l,j)=>i===j?{...l,[k]:v}:l))}
 return <MutationForm org={org} action={revision?'fi.scenario.revise':'fi.scenario.create'} execute={scenarioOperation} label={revision?'Guardar nueva revisión':'Guardar escenario'} disabled={confirmed} submitDisabled={errors.length>0} onConfirmed={id=>{setConfirmed(true);router.push('/finance/intelligence/scenarios?'+new URLSearchParams({org,revision:id}))}} build={f=>({...(revision?{scenario_id:revision.scenario_id,expected_revision_id:revision.revision_id}:{classification_version_id:classificationVersion}),title:String(f.get('title')??'').trim(),note:String(f.get('note')??'').trim(),months,events,operating_source:source})}>
 <div className="op-grid"><label>Nombre del escenario<input name="title" required minLength={3} maxLength={120} defaultValue={revision?.title??''}/></label><label>Horizonte mensual<select value={months} disabled={source!==null} onChange={e=>setMonths(Number(e.target.value))}>{Array.from({length:36},(_,i)=><option key={i+1} value={i+1}>{i+1} {i===0?'mes':'meses'}</option>)}</select></label></div><p>Desde {openingMonth} hasta {maxDate}. La versión contable permanece fija durante todas las revisiones de este escenario.</p>
 <label>Hipótesis y motivo de la revisión<textarea name="note" required minLength={5} maxLength={500} defaultValue={revision?.note??''}/></label>
 {source&&<section className="panel"><h3>Fuente operativa vinculada</h3><p>Los {generatedIds.size} movimientos generados y el horizonte permanecen protegidos. Para modificar sus hipótesis, recalcula en el generador. Desvincular conserva los movimientos como manuales en la nueva revisión y no altera el historial.</p><NexusButton type="button" variant="secondary" onClick={()=>{setSource(null);setGeneratedIds(new Set());setSourceEpoch(n=>n+1)}}>Desvincular fuente y conservar movimientos</NexusButton></section>}
 <OperatingPlanBuilder key={sourceEpoch} org={org} period={period} version={classificationVersion} openingMonth={openingMonth} months={months} initialSource={source} openingSchedule={openingSchedule} marketReference={marketReference} currency={currency} canApply={source!==null||events.length===0} onApply={(next,generated)=>{if(source===null&&events.length!==0)throw new ProjectionError('OPERATING_SOURCE_MANUAL_EVENTS_PRESENT');const combined=mergeGeneratedEvents(events,generatedIds,cloneEvents(generated),openingMonth,months);setEvents(combined);setGeneratedIds(new Set(generated.map(e=>e.id)));setSource(next);setSelected(generated[0]?.id??null)}}/>
 <DirectCostEditor opening={openingMonth} end={end} currency={currency??'COP'} events={events} onAdd={event=>{setEvents(old=>[...old,event]);setSelected(event.id)}}/>
 <section aria-label="Movimientos prospectivos"><h3>Movimientos ({events.length}/2000)</h3><div className="op-grid"><label>Tipo de nuevo movimiento<select value={kind} onChange={e=>setKind(e.target.value)}>{Object.entries(eventCatalog).map(([k,v])=><option key={k} value={k}>{v.label}</option>)}</select></label><NexusButton type="button" variant="secondary" disabled={events.length>=2000} onClick={add}>Agregar movimiento</NexusButton></div>
 {events.length>0&&<label>Seleccionar movimiento para editar<select value={selected??''} onChange={e=>setSelected(e.target.value||null)}><option value="">Seleccionar</option>{events.map(e=><option key={e.id} value={e.id}>{e.business_date} · {e.sequence} · {eventCatalog[e.kind]?.label??e.kind} · {e.description}</option>)}</select></label>}
 {current&&generatedIds.has(current.id)&&<div className="panel"><h4>Movimiento generado · protegido</h4><p>{current.description} · {current.business_date} · secuencia {current.sequence}</p><p>Modifica las hipótesis en el generador para cambiar este movimiento de forma reproducible.</p></div>}
 {current&&!generatedIds.has(current.id)&&<div className="panel"><h4>{eventCatalog[current.kind]?.label??current.kind}</h4><div className="op-grid"><label>Fecha<input type="date" value={current.business_date} min={openingMonth} max={maxDate} required onChange={e=>update(current.id,{business_date:e.target.value})}/></label><label>Orden en el día<input type="number" min={1} max={1000000} step={1} value={Number.isFinite(current.sequence)?current.sequence:''} required onChange={e=>update(current.id,{sequence:Number(e.target.value)})}/></label><label>Descripción<input minLength={3} maxLength={250} required value={current.description} onChange={e=>update(current.id,{description:e.target.value})}/></label></div>
 <div className="op-grid">{eventCatalog[current.kind]?.fields.map(f=><label key={f.key}>{f.label}{f.type==='select'?<select value={str(current.payload[f.key])} onChange={e=>patchPayload(f.key,e.target.value)} required>{allowedChoices(current.kind,f,current.payload).map(v=><option key={v} value={v}>{valueLabels[v]??v}</option>)}</select>:<input inputMode="decimal" pattern="[0-9]{1,22}([.][0-9]{1,2})?" maxLength={25} value={str(current.payload[f.key])} onChange={e=>patchPayload(f.key,e.target.value)} required/>}</label>)}</div>
 {current.kind==='manual'&&<><div className="table-wrap"><table><thead><tr><th>Categoría</th><th>Débito</th><th>Crédito</th><th>Acción</th></tr></thead><tbody>{manual.map((l,i)=><tr key={i}><td><select aria-label={'Categoría línea '+(i+1)} value={l.bucket} onChange={e=>lineChange(i,'bucket',e.target.value)}>{allBuckets.map(k=><option key={k} value={k}>{bucketLabels[k]??k}</option>)}</select></td><td><input aria-label={'Débito línea '+(i+1)} inputMode="decimal" value={l.debit} onChange={e=>lineChange(i,'debit',e.target.value)} required/></td><td><input aria-label={'Crédito línea '+(i+1)} inputMode="decimal" value={l.credit} onChange={e=>lineChange(i,'credit',e.target.value)} required/></td><td><NexusButton type="button" variant="secondary" disabled={manual.length<=2} onClick={()=>patchPayload('lines',manual.filter((_,j)=>j!==i))}>Quitar</NexusButton></td></tr>)}</tbody></table></div><NexusButton type="button" variant="secondary" disabled={manual.length>=36} onClick={()=>patchPayload('lines',[...manual,{bucket:'cash',debit:'0',credit:'0'}])}>Agregar línea</NexusButton></>}
 <NexusButton type="button" variant="secondary" onClick={()=>remove(current.id)}>Eliminar movimiento de esta revisión</NexusButton></div>}
 {errors.length>0&&<div role="status"><strong>{errors.length} movimientos requieren corrección</strong><ul>{errors.slice(0,20).map((e,i)=><li key={i}>{e.id&&<button type="button" className="secondary" onClick={()=>setSelected(e.id)}>Revisar movimiento</button>} {errorLabels[e.code]??e.code}</li>)}</ul>{errors.length>20&&<p>Se muestran las primeras veinte incidencias.</p>}</div>}
 </section><label className="confirm"><input type="checkbox" required/>Confirmo que estos movimientos son hipótesis y no operaciones reales. Guardar crea una revisión nueva sin contabilizar.</label>
 </MutationForm>
}
