import {ProjectionError} from './projection-ledger.mjs'
import {replayScenarioRevision} from './scenario-replay.mjs'
import {loadBudgetComparison} from './budget-comparison.mjs'
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const month=/^(?!0000)\d{4}-(0[1-9]|1[0-2])-01$/
const validId=v=>typeof v==='string'&&uuid.test(v)
const check=(ok,code)=>{if(!ok)throw new ProjectionError(code)}
export const BUDGET_SELECT='id,organization_id,scenario_id,scenario_revision_id,scenario_revision,scenario_created_by,replaces_budget_id,replaced_by_budget_id,start_month,end_month_exclusive,currency_code,scenario_input_sha256,title,note,proposed_by,proposed_at,decision,decided_by,decided_at,decision_note,status'
export function validateBudgetRecord(row,org,id){
 check(row&&validId(id)&&row.id===id&&validId(org)&&row.organization_id===org&&[row.scenario_id,row.scenario_revision_id,row.scenario_created_by,row.proposed_by].every(validId),'BUDGET_SCOPE_MISMATCH')
 check(Number.isSafeInteger(row.scenario_revision)&&row.scenario_revision>0&&month.test(row.start_month)&&month.test(row.end_month_exclusive)&&row.start_month<row.end_month_exclusive&&/^[A-Z]{3}$/.test(row.currency_code)&&/^[0-9a-f]{64}$/.test(row.scenario_input_sha256),'INVALID_BUDGET_RECORD')
 check(typeof row.title==='string'&&row.title.length>=3&&row.title.length<=120&&typeof row.note==='string'&&row.note.length>=5&&row.note.length<=500&&Number.isFinite(Date.parse(row.proposed_at)),'INVALID_BUDGET_RECORD')
 check(row.replaces_budget_id===null||(validId(row.replaces_budget_id)&&row.replaces_budget_id!==id),'INVALID_BUDGET_LINEAGE')
 if(row.status==='pending')check(row.decision===null&&row.decided_by===null&&row.decided_at===null&&row.decision_note===null&&row.replaced_by_budget_id===null,'INVALID_BUDGET_DECISION')
 else{
  check(['approved','superseded','rejected','withdrawn'].includes(row.status)&&row.decision===(row.status==='superseded'?'approved':row.status)&&validId(row.decided_by)&&Number.isFinite(Date.parse(row.decided_at))&&Date.parse(row.decided_at)>=Date.parse(row.proposed_at)&&typeof row.decision_note==='string'&&row.decision_note.length>=5,'INVALID_BUDGET_DECISION')
  check(row.status==='withdrawn'?row.decided_by===row.proposed_by:row.decided_by!==row.proposed_by&&row.decided_by!==row.scenario_created_by,'INVALID_BUDGET_REVIEWER')
  check(row.status==='superseded'?validId(row.replaced_by_budget_id)&&row.replaced_by_budget_id!==id:row.replaced_by_budget_id===null,'INVALID_BUDGET_LINEAGE')
 }
 return row
}
export async function readBudget(client,org,id){
 check(validId(org)&&validId(id),'INVALID_BUDGET_SCOPE')
 const q=await client.from('fi_budget_status').select(BUDGET_SELECT).eq('organization_id',org).eq('id',id).maybeSingle()
 if(q?.error?.code==='42501')throw new ProjectionError('FORBIDDEN')
 check(q&&!q.error&&Object.hasOwn(q,'data'),'BUDGET_REGISTRY_UNAVAILABLE')
 return q.data===null?null:validateBudgetRecord(q.data,org,id)
}
export function verifyBudgetReplay(budget,replay){
 const r=replay?.revision,p=replay?.projection
 check(r&&p&&r.organization_id===budget.organization_id&&r.scenario_id===budget.scenario_id&&r.revision_id===budget.scenario_revision_id&&r.revision===budget.scenario_revision&&r.input_sha256===budget.scenario_input_sha256&&r.created_by===budget.scenario_created_by&&p.start_month===budget.start_month&&p.end_month_exclusive===budget.end_month_exclusive&&p.currency_code===budget.currency_code,'BUDGET_PIN_MISMATCH')
 return replay
}
export async function loadFormalBudgetComparison(client,org,id,pins={}){
 const budget=await readBudget(client,org,id)
 if(!budget)return null
 check(['approved','superseded'].includes(budget.status),'BUDGET_NOT_APPROVED')
 const replay=await replayScenarioRevision(client,org,budget.scenario_id,budget.scenario_revision_id)
 verifyBudgetReplay(budget,replay)
 const comparison=await loadBudgetComparison(client,org,budget.scenario_id,budget.scenario_revision_id,pins)
 check(comparison&&comparison.scenario_revision_id===budget.scenario_revision_id&&comparison.start_month===budget.start_month&&comparison.end_month_exclusive===budget.end_month_exclusive&&comparison.currency_code===budget.currency_code,'BUDGET_PIN_MISMATCH')
 return {schema_version:1,source:'formal_budget_vs_approved_closed_ledger',budget,comparison:{...comparison,policies:{...comparison.policies,budget_status:budget.status==='approved'?'formally_approved':'historical_superseded'}}}
}
