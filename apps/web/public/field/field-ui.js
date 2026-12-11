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
 for(const a of nav.querySelectorAll('a'))a.removeAttribute('aria-current');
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

// Local filtering never serializes labels, changes drafts, or removes mounted forms.
export function fieldMatches(record,query,status='all'){
 const normalize=value=>String(value??'').normalize('NFD').replace(/\p{Diacritic}/gu,'').toLocaleLowerCase('es-CO');
 const terms=normalize(query).trim().split(/\s+/).filter(Boolean).slice(0,12);
 return (status==='all'||record.status===status)&&terms.every(term=>normalize(record.search).includes(term));
}
export function attachFieldFilter(host,records,label,withStatus=false){
 if(records.length<2)return;
 const controls=document.createElement('div');controls.className='field-list-filter';
 const searchLabel=document.createElement('label');searchLabel.textContent='Buscar '+label;
 const search=document.createElement('input');search.type='search';search.maxLength=100;search.autocomplete='off';search.placeholder='Referencia, fecha o estado';searchLabel.append(search);controls.append(searchLabel);
 let status=null;
 if(withStatus){
  const statusLabel=document.createElement('label');statusLabel.textContent='Estado';
  status=document.createElement('select');
  for(const value of ['all',...new Set(records.map(r=>r.status))]){const option=document.createElement('option');option.value=value;option.textContent=value==='all'?'Todos':recordState(value);status.append(option);}
  statusLabel.append(status);controls.append(statusLabel);
 }
 const reset=document.createElement('button');reset.type='button';reset.className='secondary';reset.textContent='Limpiar filtros';controls.append(reset);
 const info=document.createElement('p');info.className='muted';info.setAttribute('role','status');
 const update=()=>{let count=0;for(const record of records){const visible=fieldMatches(record,search.value,status?.value??'all');record.node.hidden=!visible;if(visible)count++;}info.textContent=count+' de '+records.length+' registros locales'+(count===0?' · Sin coincidencias':'');reset.disabled=!search.value&&(!status||status.value==='all');};
 search.addEventListener('input',update);status?.addEventListener('change',update);
 reset.addEventListener('click',()=>{search.value='';if(status)status.value='all';update();search.focus();});
 controls.append(info);host.prepend(controls);update();
}

export function networkAction(node){
 node.dataset.requiresNetwork='true';node.disabled=!navigator.onLine;return node;
}
export function refreshNetworkActions(){
 for(const node of document.querySelectorAll('[data-requires-network=true]'))node.disabled=!navigator.onLine;
}
export function receiptKind(kind){return {delivery:'Entrega',dispatch:'Despacho',photo:'Fotografía'}[kind]??'Operación';}

/** In-memory, explicitly registered render state. Call clear on any lock or scope change. */
export function createFieldRenderState(){
 const entries=new Map();
 return {
  capture(key,read){entries.set(key,{read,value:undefined});},
  remember(){for(const entry of entries.values())if(entry.read){entry.value=entry.read();entry.read=null;}},
  take(key){const entry=entries.get(key);entries.delete(key);return entry?.value;},
  drop(key){entries.delete(key);},
  sweep(){for(const [key,entry] of entries)if(!entry.read)entries.delete(key);},
  clear(){entries.clear();}
 };
}
export function mayEditDraft(status){return status==='draft';}

export const reconciliationLabels={committed:'Confirmado por el servidor',unknown:'Sin registro confirmado',reserved:'Reserva sin confirmar',expired:'Reserva vencida',invalid:'Consulta inválida',conflict:'Conflicto',uncertain:'Resultado incierto',unchecked:'Sin consultar'};
export function validateReconciliation(batch,result,isUuid){
 if(!result?.ok||!Array.isArray(result.results)||result.results.length!==batch.length)throw Error('Respuesta de conciliación incompleta.');
 return result.results.map((r,i)=>{
  const q=batch[i];
  if(!r||r.req!==q.req||r.kind!==q.kind||!Object.hasOwn(reconciliationLabels,r.status)||r.status==='unchecked'||r.status==='committed'&&!isUuid(r.id))throw Error('Respuesta de conciliación inválida.');
  return {kind:r.kind,req:r.req,status:r.status,...(r.status==='committed'?{id:r.id}:{})};
 });
}
export function reconciliationSummary(report){
 const counts={confirmed:0,unresolved:0,unchecked:0,cleanup:0};
 for(const r of report){
  if(r.status==='unchecked')counts.unchecked++;
  else if(r.status==='committed'){counts.confirmed++;if(r.cleanup)counts.cleanup++;}
  else counts.unresolved++;
 }
 return counts;
}
