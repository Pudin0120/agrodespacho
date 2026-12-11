// Presentation-only helpers; operational validation remains in the command and database.
export function capacityView(weight,capacity){
 const parse=v=>typeof v==='number'||typeof v==='string'&&v.trim()?Number(v):NaN
 const kg=parse(weight),max=parse(capacity)
 if(!Number.isFinite(kg)||kg<0||!Number.isFinite(max)||max<=0)return null
 const ratio=kg/max*100
 if(!Number.isFinite(ratio))return null
 return {kg,capacity:max,ratio,fill:Math.min(100,ratio),remaining:Math.max(0,max-kg),excess:Math.max(0,kg-max),state:kg>max?'exceeded':kg===max?'full':kg/max>=.9?'near':'normal'}
}
export function tripStages(status){
 const stages=[['reserved','Reserva'],['in_transit','En tránsito'],['delivered','Entrega registrada']]
 const index=status==='delivered_with_exceptions'?2:stages.findIndex(([key])=>key===status)
 if(status==='cancelled'||index<0)return []
 return stages.map(([key,label],i)=>({key,label,state:i===index?'current':i<index?'passed':'pending'}))
}
export function planningDays(day,today,last){
 const parse=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)?Date.parse(v+'T00:00:00Z'):NaN
 const d=parse(day),min=parse(today),max=parse(last),step=86400000
 if(![d,min,max].every(Number.isFinite)||d<min||d>max)return []
 const start=Math.max(min,Math.min(d-3*step,max-6*step))
 return Array.from({length:7},(_,i)=>start+i*step).filter(v=>v<=max).map(v=>new Date(v).toISOString().slice(0,10))
}

// Use the stored discrepancy and tolerance; no new reconciliation decision is made.
export function weighingView(difference,tolerance){
 const numeric=v=>typeof v==='number'||typeof v==='string'&&v.trim()?Number(v):NaN
 const delta=numeric(difference),limit=numeric(tolerance)
 if(!Number.isFinite(delta)||!Number.isFinite(limit)||limit<0)return null
 const scale=Math.max(Math.abs(delta),limit,1)
 return {difference:delta,tolerance:limit,marker:50+50*delta/scale,band:50*limit/scale}
}

export function quantityMilli(value,whole=false){
 if(typeof value!=='number'&&typeof value!=='string')return null
 const s=String(value).trim()
 if(!/^\d{1,9}(\.\d{1,3})?$/.test(s))return null
 const [integer,fraction='']=s.split('.'),n=Number(integer)*1000+Number(fraction.padEnd(3,'0'))
 return whole&&n%1000!==0?null:n
}
export function deliveryBalance(quantity,accepted,rejected,missing,unit){
 const whole=['bag','crate','unit'].includes(unit),expected=quantityMilli(quantity,whole),parts=[accepted,rejected,missing].map(v=>quantityMilli(v,whole))
 if(expected===null||expected<=0||parts.some(v=>v===null))return null
 const total=parts.reduce((n,v)=>n+v,0)
 return {expected:expected/1000,total:total/1000,remaining:(expected-total)/1000,valid:expected===total,hasDifference:parts[1]>0||parts[2]>0}
}
export function physicalDifference(reference,counted){
 const a=quantityMilli(reference),b=quantityMilli(counted)
 return a===null||b===null?null:(b-a)/1000
}

/** Read-only draft validation. All amounts are integer thousandths, never rounded. */
export function freeBalance(onHand,reserved){
 const a=quantityMilli(onHand),b=quantityMilli(reserved)
 return a===null||b===null||b>a?null:a-b
}
export function allocationReview(rows,lots,sales){
 const lotIndex=new Map(lots.map(l=>[l.id,l])),saleIndex=new Map(sales.map(s=>[s.id,s]))
 const lotTotals=new Map(),saleTotals=new Map(),issues=new Set()
 let weight=0,validRows=0
 const assignments=new Set()
 for(const r of rows){
  const l=lotIndex.get(r.lot),s=r.sale?saleIndex.get(r.sale):null
  const q=quantityMilli(r.qty,['bag','crate','unit'].includes(r.unit)),kg=quantityMilli(r.kg)
  if(!l||!['kg','tonne','bag','crate','unit'].includes(r.unit)||q===null||q<=0||kg===null||kg<=0){issues.add('Completa el lote, unidad, cantidad y peso de cada carga.');continue}
  if(r.unit==='kg'&&q!==kg||r.unit==='tonne'&&q*1000!==kg){issues.add('Cantidad y peso no coinciden con la presentación.');continue}
  if(r.requiresSale&&r.stop!==undefined&&s){const key=JSON.stringify([r.stop,s.id,l.id]);if(assignments.has(key))issues.add('Una partida y lote se repiten en el mismo destino. Consolida esas cargas.');assignments.add(key)}
  if(r.requiresSale&&(!s||s.customer_id!==r.customer||s.product_id!==l.product_id||s.presentation_id!==l.presentation_id||s.unit!==undefined&&s.unit!==r.unit)){issues.add('La carga no coincide con el pedido y comprador seleccionados.');continue}
  const old=lotTotals.get(l.id)??{qty:0,kg:0}
  if(!Number.isSafeInteger(old.qty+q)||!Number.isSafeInteger(old.kg+kg)||!Number.isSafeInteger(weight+kg)||s&&!Number.isSafeInteger((saleTotals.get(s.id)??0)+q)){issues.add('Las cantidades acumuladas exceden el límite de precisión.');continue}
  lotTotals.set(l.id,{qty:old.qty+q,kg:old.kg+kg})
  if(r.requiresSale&&s)saleTotals.set(s.id,(saleTotals.get(s.id)??0)+q)
  weight+=kg;validRows++
 }
 const lotBalances=[...lotTotals].map(([id,used])=>{
  const l=lotIndex.get(id),q=freeBalance(l.on_hand_qty,l.reserved_qty),kg=freeBalance(l.on_hand_kg,l.reserved_kg)
  const remainingQty=q===null?null:q-used.qty,remainingKg=kg===null?null:kg-used.kg
  if(q===null||kg===null)issues.add('No se pudo verificar el saldo de un lote.')
  else if(used.qty>q||used.kg>kg)issues.add('La suma de las cargas supera el saldo de un lote.')
  else if((used.qty===q)!==(used.kg===kg))issues.add('Una asignación dejaría cantidad sin peso o peso sin cantidad.')
  return {id,usedQty:used.qty,usedKg:used.kg,remainingQty,remainingKg}
 })
 const saleBalances=[...saleTotals].map(([id,used])=>{
  const q=quantityMilli(saleIndex.get(id).pending_qty),remaining=q===null?null:q-used
  if(remaining===null)issues.add('No se pudo verificar el saldo de un pedido.')
  else if(remaining<0)issues.add('La suma de las cargas supera el saldo de un pedido.')
  return {id,used,remaining}
 })
 return {issues:[...issues],weight,validRows,lotBalances,saleBalances}
}

export function countQuantityValid(quantity,weight,unit){
 if(!['kg','tonne','bag','crate','unit'].includes(unit))return false
 const q=quantityMilli(quantity,['bag','crate','unit'].includes(unit)),w=quantityMilli(weight)
 return q!==null&&w!==null&&(q===0)===(w===0)&&(unit!=='kg'||q===w)&&(unit!=='tonne'||q*1000===w)
}
export function countSnapshotState(snapshot,current,movementCount){
 if(!snapshot||!current||!Number.isSafeInteger(movementCount)||movementCount<0||snapshot.movement_count===null||snapshot.movement_count===undefined)return 'unknown'
 const before=typeof snapshot.movement_count==='number'||typeof snapshot.movement_count==='string'&&/^\d+$/.test(snapshot.movement_count)?Number(snapshot.movement_count):NaN
 const quantities=[snapshot.expected_qty,snapshot.expected_kg,current.on_hand_qty,current.on_hand_kg].map(v=>quantityMilli(v))
 if(!Number.isSafeInteger(before)||before<0||quantities.some(v=>v===null)||!snapshot.branch_id||!current.branch_id)return 'unknown'
 return before===movementCount&&snapshot.branch_id===current.branch_id&&quantities[0]===quantities[2]&&quantities[1]===quantities[3]?'current':'changed'
}

/** Exact physical quantities; no valuation or movement mutation. */
export function transformationTotals(rows,unit){
 let quantity=0,weight=0
 for(const row of rows){
  const q=quantityMilli(row.quantity),w=quantityMilli(row.weight_kg)
  if(q===null||w===null||q<=0||w<=0||!countQuantityValid(row.quantity,row.weight_kg,unit))return null
  quantity+=q;weight+=w
  if(!Number.isSafeInteger(quantity)||!Number.isSafeInteger(weight))return null
 }
 return rows.length?{quantity,weight,withinLimit:quantity<1e12&&weight<1e12}:null
}
export function splitPreview(sourceQty,sourceKg,qty,kg,unit){
 const beforeQty=quantityMilli(sourceQty),beforeKg=quantityMilli(sourceKg),q=quantityMilli(qty),w=quantityMilli(kg)
 if(beforeQty===null||beforeKg===null||q===null||w===null||q<=0||w<=0||q>=beforeQty||w>=beforeKg||!countQuantityValid(qty,kg,unit))return null
 return {quantity:q,weight:w,remainingQty:beforeQty-q,remainingKg:beforeKg-w}
}
