// UI-only data transformations. Never store or change vault data here.
export function pendingSummary(state,photos,photoProblem=false){
 const deliveries=Array.isArray(state?.drafts)?state.drafts:[]
 const dispatches=Array.isArray(state?.dispatch_drafts)?state.dispatch_drafts:[]
 const images=Array.isArray(photos)?photos:[]
 const receipts=Array.isArray(state?.receipts)?state.receipts:[]
 return {deliveries:deliveries.length,dispatches:dispatches.length,photos:photoProblem?null:images.length,total:photoProblem?null:deliveries.length+dispatches.length+images.length,receipts:receipts.length,attention:deliveries.concat(dispatches,images).filter(d=>d.status==='attempted'||d.status==='conflict').length}
}
export function recordState(status){
 return {draft:'Pendiente de envío',attempted:'Envío sin confirmar',conflict:'Conflicto por revisar'}[status]??'Estado no identificado'
}
export function badge(status){
 const node=document.createElement('span');node.className='record-badge';node.dataset.state=status;node.textContent=recordState(status);return node
}
export function clearFieldNavigation(){
 const nav=document.getElementById('fieldNav');nav.hidden=true
 for(const id of ['navSync','navDeliveries','navDispatches','navPhotos']){const node=document.getElementById(id);node.textContent='';node.hidden=true}
}
export function updateFieldNavigation(summary){
 const nav=document.getElementById('fieldNav');nav.hidden=false
 for(const [id,value] of [['navSync',summary.total],['navDeliveries',summary.deliveries],['navDispatches',summary.dispatches],['navPhotos',summary.photos]]){
  const node=document.getElementById(id);node.textContent=value===null?'?':String(value);node.hidden=value===0
 }
}
