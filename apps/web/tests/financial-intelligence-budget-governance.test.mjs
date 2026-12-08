import test from 'node:test'
import assert from 'node:assert/strict'
import {validateBudgetRecord,verifyBudgetReplay,readBudget} from '../features/financial-intelligence/budget-governance.mjs'
const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0'),org=id(1),budgetId=id(2)
const b={id:budgetId,organization_id:org,scenario_id:id(3),scenario_revision_id:id(4),scenario_revision:2,scenario_created_by:id(5),replaces_budget_id:null,replaced_by_budget_id:null,start_month:'2026-12-01',end_month_exclusive:'2027-12-01',currency_code:'COP',scenario_input_sha256:'a'.repeat(64),title:'Annual budget',note:'Planning assumptions',proposed_by:id(6),proposed_at:'2026-11-30T10:00:00Z',decision:'approved',decided_by:id(7),decided_at:'2026-11-30T11:00:00Z',decision_note:'Reviewed assumptions',status:'approved'}
const code=c=>e=>e?.code===c
test('approval metadata is scoped, immutable and independently reviewed',()=>{
 assert.equal(validateBudgetRecord(b,org,budgetId),b)
 for(const actor of [b.proposed_by,b.scenario_created_by])assert.throws(()=>validateBudgetRecord({...b,decided_by:actor},org,budgetId),code('INVALID_BUDGET_REVIEWER'))
 assert.throws(()=>validateBudgetRecord(b,id(99),budgetId),code('BUDGET_SCOPE_MISMATCH'))
 assert.throws(()=>validateBudgetRecord({...b,status:'superseded'},org,budgetId),code('INVALID_BUDGET_LINEAGE'))
 assert.equal(validateBudgetRecord({...b,status:'superseded',replaced_by_budget_id:id(90)},org,budgetId).status,'superseded')
})
test('pending and withdrawn states cannot masquerade as approval',()=>{
 const p={...b,status:'pending',decision:null,decided_by:null,decided_at:null,decision_note:null}
 assert.equal(validateBudgetRecord(p,org,budgetId).status,'pending')
 assert.throws(()=>validateBudgetRecord({...p,decision:'approved'},org,budgetId),code('INVALID_BUDGET_DECISION'))
 assert.equal(validateBudgetRecord({...b,status:'withdrawn',decision:'withdrawn',decided_by:b.proposed_by},org,budgetId).status,'withdrawn')
})
test('budget replay cannot substitute revision, digest, currency or horizon',()=>{
 const r={revision:{organization_id:org,scenario_id:b.scenario_id,revision_id:b.scenario_revision_id,revision:2,input_sha256:b.scenario_input_sha256,created_by:b.scenario_created_by},projection:{start_month:b.start_month,end_month_exclusive:b.end_month_exclusive,currency_code:b.currency_code}}
 assert.equal(verifyBudgetReplay(b,r),r)
 for(const patch of [{scenario_revision_id:id(99)},{scenario_input_sha256:'b'.repeat(64)},{currency_code:'USD'},{end_month_exclusive:'2028-01-01'}])assert.throws(()=>verifyBudgetReplay({...b,...patch},r),code('BUDGET_PIN_MISMATCH'))
})
test('registry read filters both tenant and record and validates source',async()=>{
 const filters=[],query={select(){return this},eq(k,v){filters.push([k,v]);return this},maybeSingle(){return Promise.resolve({data:b,error:null})}}
 assert.equal(await readBudget({from:()=>query},org,budgetId),b)
 assert.deepEqual(filters,[['organization_id',org],['id',budgetId]])
})
