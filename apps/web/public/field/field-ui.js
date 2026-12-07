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

/* Parse the same bounded decimal weight format used by field capture.
   This indicator is advisory; the vault and server still validate reservations. */
function weightMilli(value){
 const raw=String(value??'').trim();
 if(!/^\d{1,9}(\.\d{1,3})?$/.test(raw))return null;
 const [whole,fraction='']=raw.split('.');
 return Number(whole)*1000+Number(fraction.padEnd(3,'0'));
}
export function loadSummary(weights,capacity){
 const values=weights.map(weightMilli),max=weightMilli(capacity);
 if(max===null||max<=0||values.some(v=>v===null))return null;
 const weight=values.reduce((a,b)=>a+b,0);
 if(!Number.isSafeInteger(weight))return null;
 return {weight:weight/1000,capacity:max/1000,remaining:Math.max(0,max-weight)/1000,excess:Math.max(0,weight-max)/1000,percent:weight/max*100,fill:Math.min(100,weight/max*100),state:weight>max?'excess':weight===max?'full':weight/max>=.9?'near':'normal'};
}
export function photoQuota(count,problem){
 if(problem||!Number.isSafeInteger(count)||count<0||count>10)return null;
 return {count,remaining:10-count};
}
export function createLoadIndicator(){
 const box=document.createElement('section');box.className='field-load-indicator';box.setAttribute('aria-label','Capacidad estimada del borrador');
 const heading=document.createElement('h3');heading.textContent='Capacidad de carga';
 const progress=document.createElement('progress');progress.max=100;progress.hidden=true;progress.setAttribute('aria-label','Porcentaje de capacidad utilizada');
 const info=document.createElement('p');info.className='field-load-info';info.setAttribute('role','status');
 box.append(heading,progress,info);
 const nf=new Intl.NumberFormat('es-CO',{maximumFractionDigits:3}),pf=new Intl.NumberFormat('es-CO',{maximumFractionDigits:1});
 return {box,update(weights,capacity){
  const result=loadSummary(weights,capacity);box.dataset.state=result?.state??'unknown';progress.hidden=!result;
  if(!result){progress.removeAttribute('value');info.textContent='Selecciona un vehículo y completa los pesos de todas las cargas.';return;}
  progress.value=result.fill;
  info.textContent=nf.format(result.weight)+' de '+nf.format(result.capacity)+' kg · '+pf.format(result.percent)+'% · '+(result.excess>0?nf.format(result.excess)+' kg de exceso':nf.format(result.remaining)+' kg libres')+'. Estimación local; la reserva requiere validación del servidor.';
 }};
}
