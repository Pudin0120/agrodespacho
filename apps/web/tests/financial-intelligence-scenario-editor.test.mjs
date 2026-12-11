import test from 'node:test'
import assert from 'node:assert/strict'
import {eventCatalog,defaultEventPayload,allowedChoices,validateEditorEvents,horizonEnd,mergeGeneratedEvents} from '../features/financial-intelligence/scenario-editor-model.mjs'
import {buildDirectCostEvent} from '../features/financial-intelligence/direct-cost-event.mjs'
import {readFileSync} from 'node:fs'
const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0')
const event=(n,kind,payload,date='2026-12-01',seq=n)=>({id:id(n),kind,payload,business_date:date,sequence:seq,description:'Valid test movement'})
test('event catalog covers all prospective compiler cases exactly',()=>{const src=readFileSync(new URL('../features/financial-intelligence/projection-ledger.mjs',import.meta.url),'utf8');const kinds=[...src.matchAll(/case "([a-z_]+)":/g)].map(m=>m[1]).sort();assert.deepEqual(Object.keys(eventCatalog).sort(),kinds);for(const [k,v] of Object.entries(eventCatalog)){const p=defaultEventPayload(k);for(const f of v.fields)assert.ok(Object.hasOwn(p,f.key));if(k==='manual')assert.equal(p.lines.length,2)}})
test('expense cash classification changes with account nature',()=>{const f=eventCatalog.expense.fields.find(x=>x.key==='cash_flow');assert.deepEqual(allowedChoices('expense',f,{expense_bucket:'finance_expense'}),['operating','financing']);assert.deepEqual(allowedChoices('expense',f,{expense_bucket:'personnel_expense'}),['operating'])})
test('editor validation retains missing fields and duplicate sequence errors',()=>{const a=event(1,'sale',defaultEventPayload('sale'));assert.equal(validateEditorEvents([a],'2026-12-01',12)[0].code,'INVALID_PROJECTED_AMOUNT');const b=event(2,'capital_contribution',{amount:'5'}),c=event(3,'collection',{amount:'10'},'2026-12-01',2);assert.equal(validateEditorEvents([b,c],'2026-12-01',12)[0].code,'DUPLICATE_PROJECTED_SEQUENCE');assert.equal(validateEditorEvents([b],'2026-12-01',1).length,0)})
test('editor checks horizon and permits calendar rollover',()=>{assert.equal(horizonEnd('2026-12-01',2),'2027-02-01');const e=event(1,'collection',{amount:'5'},'2027-02-01');assert.equal(validateEditorEvents([e],'2026-12-01',2)[0].code,'EVENT_OUTSIDE_PROJECTION_HORIZON')})
test('invalid draft prevents submission without disabling editing',()=>{const src=readFileSync(new URL('../features/financial-intelligence/scenario-editor.tsx',import.meta.url),'utf8'),form=readFileSync(new URL('../lib/mutation-form.tsx',import.meta.url),'utf8');assert.match(src,/disabled=\{confirmed\} submitDisabled=\{errors.length>0\}/);assert.match(form,/disabled=\{busy\|\|uncertain\|\|disabled\}/);assert.match(form,/if\(locked.current\|\|disabled\|\|uncertain\|\|submitDisabled\)return/)})

test('regeneration atomically rejects a sequence collision and preserves independent events',()=>{
 const generated=event(1,'capital_contribution',{amount:'1'}),manual=event(2,'capital_contribution',{amount:'5'}),replacement=event(3,'capital_contribution',{amount:'7'},'2026-12-01',2),old=[generated,manual]
 assert.throws(()=>mergeGeneratedEvents(old,new Set([generated.id]),[replacement],'2026-12-01',1),e=>e?.code==='DUPLICATE_PROJECTED_SEQUENCE')
 assert.deepEqual(old,[generated,manual])
 const valid={...replacement,sequence:1}
 assert.deepEqual(mergeGeneratedEvents(old,new Set([generated.id]),[valid],'2026-12-01',1),[manual,valid])
})
test('regeneration rejects case-insensitive IDs and total event overflow',()=>{
 const manual={...event(1,'capital_contribution',{amount:'1'}),id:'abcdef00-0000-4000-8000-000000000001'},generated={...event(2,'capital_contribution',{amount:'2'}),id:manual.id.toUpperCase()}
 assert.throws(()=>mergeGeneratedEvents([manual],new Set(),[generated],'2026-12-01',1),e=>e?.code==='DUPLICATE_PROJECTED_EVENT')
 const old=Array.from({length:2000},(_,i)=>event(i+1,'capital_contribution',{amount:'1'}))
 assert.throws(()=>mergeGeneratedEvents(old,new Set(),[event(2001,'capital_contribution',{amount:'1'})],'2026-12-01',1),e=>e?.code==='INVALID_SCENARIO')
})
test('direct cost builder rejects alternate casing of an existing event ID',()=>{
 const id='abcdef00-0000-4000-8000-000000000001',input={label:'Flete previsto',date:'2026-12-01',bucket:'direct_logistics_cost',counterpart:'cash',net:'1.10',tax:'0.19'}
 assert.throws(()=>buildDirectCostEvent(input,'2026-12-01','2027-01-01',[{...event(1,'capital_contribution',{amount:'1'}),id:id.toUpperCase()}],id),e=>e?.message==='DIRECT_COST_EVENT_LIMIT')
 const result=buildDirectCostEvent(input,'2026-12-01','2027-01-01',[],id)
 assert.equal(result.payload.lines.at(-1).credit,'1.29')
 assert.equal(result.payload.cash_flow,'operating')
})
