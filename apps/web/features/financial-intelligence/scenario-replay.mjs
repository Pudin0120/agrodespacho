import {ProjectionError,runProjectionLedger} from './projection-ledger.mjs'
import {loadApprovedStatements} from './historical-statements.mjs'
import {verifyOperatingPlanLink} from './operating-source.mjs'

const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const validId=v=>typeof v==='string'&&uuid.test(v)
const check=(ok,code)=>{if(!ok)throw new ProjectionError(code)}
export const SCENARIO_ENGINE_VERSION=1
export async function readScenarioRevision(client,org,scenario,revision=null){
 check(validId(org)&&validId(scenario)&&(revision===null||validId(revision)),'INVALID_SCENARIO_SCOPE')
 const q=await client.rpc('fi_read_scenario_revision',{org,scenario,revision_id:revision})
 if(q?.error){if(q.error.code==='42501')throw new ProjectionError('FORBIDDEN');throw new ProjectionError('SCENARIO_SOURCE_UNAVAILABLE')}
 check(q&&Object.hasOwn(q,'data'),'SCENARIO_SOURCE_UNAVAILABLE')
 if(q.data===null)return null
 const r=q.data
 check(r?.schema_version===1&&r.status==='saved_inputs'&&r.organization_id===org&&r.scenario_id===scenario&&validId(r.revision_id)&&(revision===null||r.revision_id===revision)&&validId(r.classification_version_id)&&validId(r.period_id)&&validId(r.created_by),'SCENARIO_SCOPE_MISMATCH')
 check(Number.isSafeInteger(r.revision)&&r.revision>=1&&r.revision<=10000&&(r.revision===1?r.parent_revision_id===null:validId(r.parent_revision_id)&&r.parent_revision_id!==r.revision_id),'INVALID_SCENARIO_LINEAGE')
 check(typeof r.title==='string'&&r.title.length>=3&&r.title.length<=120&&typeof r.note==='string'&&r.note.length>=5&&r.note.length<=500&&Number.isFinite(Date.parse(r.created_at)),'INVALID_SCENARIO_METADATA')
 check(r.engine_version===SCENARIO_ENGINE_VERSION,'SCENARIO_ENGINE_UNSUPPORTED')
 check(typeof r.input_sha256==='string'&&/^[0-9a-f]{64}$/.test(r.input_sha256)&&Number.isSafeInteger(r.months)&&r.months>=1&&r.months<=36&&Array.isArray(r.events)&&r.events.length<=2000,'INVALID_SCENARIO_INPUT')
 return {...r,operating_source:r.operating_source??null}
}
export async function replayScenarioRevision(client,org,scenario,revision=null){
 const saved=await readScenarioRevision(client,org,scenario,revision)
 if(!saved)return null
 const statement=await loadApprovedStatements(client,org,saved.period_id,saved.classification_version_id)
 check(statement&&statement.classification.id===saved.classification_version_id,'SCENARIO_BASE_UNAVAILABLE')
 const projection=runProjectionLedger(statement,{id:saved.scenario_id,organization_id:org,classification_version_id:saved.classification_version_id,months:saved.months,events:saved.events})
 const operating_source=saved.operating_source===null?null:verifyOperatingPlanLink(statement,saved.operating_source,saved.months,saved.events)
 return {schema_version:1,engine_version:saved.engine_version,revision:saved,projection,operating_source}
}
