import {compileOperatingPlan} from './operating-plan.mjs'
import {ProjectionError,compileProjectedEvent} from './projection-ledger.mjs'

const check=(ok,code,detail=null)=>{if(!ok)throw new ProjectionError(code,detail)}
const plain=v=>v!==null&&typeof v==='object'&&!Array.isArray(v)
export const OPERATING_COMPILER_VERSION=1
// Stable structural equality of JSON, not textual property order. Exact amounts,
// descriptions, dates, IDs, sequence and payload are part of the provenance.
function canonical(v){
 if(Array.isArray(v))return '['+v.map(canonical).join(',')+']'
 if(plain(v))return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}'
 return JSON.stringify(v)
}
export function verifyOperatingPlanLink(statement,source,months,events){
 check(plain(source)&&Object.keys(source).length===2&&Object.hasOwn(source,'compiler_version')&&Object.hasOwn(source,'plan'),'INVALID_OPERATING_SOURCE')
 check(source.compiler_version===OPERATING_COMPILER_VERSION,'UNSUPPORTED_OPERATING_COMPILER')
 const plan=source.plan
 check(plain(plan)&&plan.organization_id===statement?.organization_id&&plan.classification_version_id===statement?.classification?.id&&plan.months===months,'OPERATING_SOURCE_SCOPE_MISMATCH')
 check(Array.isArray(events)&&events.length<=2000,'INVALID_SCENARIO')
 const result=compileOperatingPlan(statement,plan)
 check(result.accruals.length+plan.opening_settlements.length>0,'EMPTY_OPERATING_SOURCE')
 const saved=new Map()
 for(const event of events){
  const compiled=compileProjectedEvent(event)
  check(!saved.has(compiled.id),'DUPLICATE_PROJECTED_EVENT',compiled.id)
  saved.set(compiled.id,event)
 }
 const generatedIds=[]
 for(const event of result.scenario.events){
  const actual=saved.get(event.id)
  check(actual&&canonical(actual)===canonical(event),'OPERATING_SOURCE_EVENT_MISMATCH',event.id)
  generatedIds.push(event.id)
 }
 const ids=new Set(generatedIds)
 return {compiler_version:OPERATING_COMPILER_VERSION,generated_event_ids:generatedIds,manual_event_ids:[...saved.keys()].filter(id=>!ids.has(id)).sort(),accruals:result.accruals,trace:result.trace,scheduled_after_horizon:result.scheduled_after_horizon,maturity_control:result.maturity_control,scope:'generated_events_only'}
}
