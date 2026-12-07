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
