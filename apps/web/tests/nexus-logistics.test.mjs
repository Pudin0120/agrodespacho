import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {capacityView,tripStages,planningDays} from '../features/operations/logistics-model.mjs'
test('capacity gauge never hides overload or represents unknown as zero',()=>{
 assert.equal(capacityView(null,100),null)
 assert.equal(capacityView(10,0),null)
 assert.equal(capacityView('',100),null)
 assert.equal(capacityView(0,100).ratio,0)
 assert.deepEqual(capacityView(120,100),{kg:120,capacity:100,ratio:120,fill:100,remaining:0,excess:20,state:'exceeded'})
 assert.equal(capacityView(90,100).state,'near')
 assert.equal(capacityView(100,100).state,'full')
})
test('dispatch stage derives only from registered status',()=>{
 assert.deepEqual(tripStages('cancelled'),[])
 assert.deepEqual(tripStages('unknown'),[])
 assert.deepEqual(tripStages('in_transit').map(s=>s.state),['passed','current','pending'])
 assert.equal(tripStages('delivered_with_exceptions')[2].state,'current')
})
test('calendar remains within allowed dates',()=>{
 const dates=planningDays('2026-12-07','2026-12-07','2027-03-07')
 assert.equal(dates[0],'2026-12-07')
 assert.equal(dates.length,7)
 const end=planningDays('2027-03-07','2026-12-07','2027-03-07')
 assert.equal(end.at(-1),'2027-03-07')
 assert.deepEqual(planningDays('2026-12-06','2026-12-07','2027-03-07'),[])
})
test('visual changes preserve dispatch mutation and availability rules',()=>{
 const form=readFileSync(new URL('../features/operations/quick-dispatch.tsx',import.meta.url),'utf8')
 assert.match(form,/action="dispatch.quick"/)
 assert.match(form,/disabled=\{completed\|\|issues.size>0\|\|totalItems>100\}/)
 assert.match(form,/getAvailability\(org,date\)/)
 assert.match(form,/onConfirmed=\{id=>/)
 assert.match(form,/<DraftOverview/)
 const agenda=readFileSync(new URL('../app/operations/agenda/page.tsx',import.meta.url),'utf8')
 assert.match(agenda,/<PlanningStrip/)
 assert.match(agenda,/<Reschedule org=\{org\}/)
 assert.match(agenda,/<ReleaseBlock org=\{org\}/)
})
