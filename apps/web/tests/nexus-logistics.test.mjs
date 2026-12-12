import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {capacityView,tripStages,planningDays,weighingView,deliveryBalance,physicalDifference,allocationReview,freeBalance,countQuantityValid,countSnapshotState,transformationTotals,splitPreview} from '../features/operations/logistics-model.mjs'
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
 assert.match(form,/disabled=\{completed\} submitDisabled=\{issues.size>0\|\|totalItems>100\}/)
 assert.match(form,/getAvailability\(org,date\)/)
 assert.match(form,/onConfirmed=\{id=>/)
 assert.match(form,/<DraftOverview/)
 const agenda=readFileSync(new URL('../app/operations/agenda/page.tsx',import.meta.url),'utf8')
 assert.match(agenda,/<PlanningStrip/)
 assert.match(agenda,/<Reschedule org=\{org\}/)
 assert.match(agenda,/<ReleaseBlock org=\{org\}/)
})

test('weighing discrepancy remains signed, bounded and does not invent missing measurements',()=>{
 assert.equal(weighingView(null,10),null)
 assert.equal(weighingView(2,-1),null)
 assert.deepEqual(weighingView(-20,10),{difference:-20,tolerance:10,marker:0,band:25})
 assert.equal(weighingView(0,0).marker,50)
 assert.equal(weighingView(20,10).marker,100)
})
test('routes and weighing retain original commands and reviewer separation',()=>{
 const routes=readFileSync(new URL('../app/operations/routes/page.tsx',import.meta.url),'utf8')
 const weighing=readFileSync(new URL('../app/operations/weighing/page.tsx',import.meta.url),'utf8')
 const source=readFileSync(new URL('../features/operations/route-source-dossier.tsx',import.meta.url),'utf8')
 assert.match(routes,/<RouteSourceDossier org=\{org\} dispatchId=\{id\}/)
 assert.match(routes,/\.in\('role',\['owner','admin','logistics'\]\)/)
 assert.match(source,/valid\?<RouteFromTrip org=\{org\}/)
 assert.match(source,/stops\.count===rows\.length/)
 assert.match(source,/authorized\.has\(s\.customer_id\)/)
 assert.match(routes,/<ArchiveRouteRecord org=\{org\}/)
 assert.match(weighing,/<WeighingVisual/)
 assert.match(weighing,/admin&&t.created_by!==user.id&&<WeighingReview/)
})

test('delivery quantities reconcile exactly without rounding fractional units',()=>{
 assert.equal(deliveryBalance('0.3','0.1','0.2','0','kg').valid,true)
 assert.equal(deliveryBalance('10','9.5','0.5','0','bag'),null)
 assert.equal(deliveryBalance('10','8','1','0','bag').remaining,1)
 assert.equal(deliveryBalance('10','10','1','0','bag').remaining,-1)
 assert.equal(deliveryBalance('10','9','1','0','bag').hasDifference,true)
 assert.equal(deliveryBalance('10','','0','0','bag'),null)
 assert.equal(physicalDifference('0.3','0.1'),-0.2)
 assert.equal(physicalDifference('3',''),null)
})

test('interactive prerequisites disable submission, not draft fields',()=>{
 const load=name=>readFileSync(new URL('../features/operations/'+name,import.meta.url),'utf8')
 assert.match(load('weighing-forms.tsx'),/submitDisabled=\{!ok\}/)
 assert.match(load('transform-forms.tsx'),/disabled=\{done\|\|!eligible\(lot\)\} submitDisabled=\{!ok\}/)
 assert.match(load('transform-forms.tsx'),/submitDisabled=\{selected.length<2/)
 assert.match(load('quality-forms.tsx'),/submitDisabled=\{!valid\}/)
})

test('allocations share exact balances across multiple stops',()=>{
 const lots=[{id:'l',product_id:'p',presentation_id:'u',on_hand_qty:'0.3',reserved_qty:'0',on_hand_kg:'0.3',reserved_kg:'0'}],sales=[{id:'s',customer_id:'c',product_id:'p',presentation_id:'u',pending_qty:'0.3'}]
 const row={lot:'l',sale:'s',customer:'c',requiresSale:true,unit:'kg',qty:'0.1',kg:'0.1'}
 const good=allocationReview([row,{...row,qty:'0.2',kg:'0.2'}],lots,sales)
 assert.deepEqual(good.issues,[])
 assert.equal(good.weight,300)
 assert.equal(good.lotBalances[0].remainingQty,0)
 assert.equal(good.saleBalances[0].remaining,0)
 assert.ok(allocationReview([row,{...row,qty:'0.3',kg:'0.3'}],lots,sales).issues.length>=2)
 assert.equal(freeBalance('0.3','0.1'),200)
 assert.equal(freeBalance(null,0),null)
 assert.equal(allocationReview([{...row,customer:'other'}],lots,sales).validRows,0)
})

test('warehouse count validation respects presentation and stale snapshots',()=>{
 assert.equal(countQuantityValid('1.5','2','bag'),false)
 assert.equal(countQuantityValid('1.005','1005','tonne'),true)
 assert.equal(countQuantityValid('1','1.001','kg'),false)
 assert.equal(countQuantityValid('0','0','kg'),true)
 assert.equal(countQuantityValid('0','1','unit'),false)
 const snapshot={movement_count:3,branch_id:'a',expected_qty:'0.3',expected_kg:'0.3'},current={branch_id:'a',on_hand_qty:0.3,on_hand_kg:0.3}
 assert.equal(countSnapshotState(snapshot,current,3),'current')
 assert.equal(countSnapshotState(snapshot,current,4),'changed')
 assert.equal(countSnapshotState(snapshot,{...current,branch_id:'b'},3),'changed')
 assert.equal(countSnapshotState({...snapshot,movement_count:null},current,3),'unknown')
 assert.equal(countSnapshotState(snapshot,current,null),'unknown')
})

test('transformation quantities remain exact and bounded',()=>{
 assert.deepEqual(splitPreview('0.3','0.3','0.1','0.1','kg'),{quantity:100,weight:100,remainingQty:200,remainingKg:200})
 assert.equal(splitPreview('2','2','2','1','bag'),null)
 assert.deepEqual(transformationTotals([{quantity:'0.1',weight_kg:'0.1'},{quantity:'0.2',weight_kg:'0.2'}],'kg'),{quantity:300,weight:300,withinLimit:true})
 assert.equal(transformationTotals([{quantity:'999999999',weight_kg:'999999999'},{quantity:'1',weight_kg:'1'}],'kg').withinLimit,false)
 assert.equal(transformationTotals([{quantity:'1.1',weight_kg:'2'}],'bag'),null)
})

test('allocation refuses unrecognized units and duplicated same-stop assignments',()=>{
 const lots=[{id:'l',product_id:'p',presentation_id:'u',on_hand_qty:10,reserved_qty:0,on_hand_kg:10,reserved_kg:0}],sales=[{id:'s',customer_id:'c',product_id:'p',presentation_id:'u',pending_qty:10,unit:'kg'}],row={lot:'l',sale:'s',stop:'0',customer:'c',requiresSale:true,unit:'kg',qty:'1',kg:'1'}
 assert.equal(allocationReview([{...row,unit:'unknown'}],lots,sales).validRows,0)
 assert.equal(allocationReview([{...row,unit:'bag'}],lots,sales).validRows,0)
 assert.ok(allocationReview([row,row],lots,sales).issues.some(s=>s.includes('repiten')))
 assert.deepEqual(allocationReview([row,{...row,stop:'1'}],lots,sales).issues,[])
})
