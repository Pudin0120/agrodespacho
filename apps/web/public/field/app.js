import {openVault,saveVault,eraseVault,validateSnapshot,validateParts,isUuid,recordFieldReceipt} from './vault.js';
import {listPhotos,normalizePhoto,addPhoto,preparePhoto,removePhoto,erasePhotosUnderLock,guardPhotoScopeUnderLock} from './photos.js';
import {renderCommercial} from './commercial.js';
import {pendingSummary,badge,clearFieldNavigation,updateFieldNavigation,photoQuota,attachFieldFilter,networkAction,refreshNetworkActions,receiptKind,createFieldRenderState,mayEditDraft,validateReconciliation,reconciliationSummary,reconciliationLabels} from './field-ui.js';
const $=id=>document.getElementById(id),status=$('status');
let vault=null,busy=false,lastActivity=Date.now(),photoList=[],photoProblem=false,unlockGeneration=0;
const renderState=createFieldRenderState(),photoRenderState=createFieldRenderState();
let reconciliation=null;
const unitLabels={bag:'bultos',crate:'canastillas',unit:'unidades',kg:'kg',tonne:'toneladas'};
const say=text=>{status.textContent=text;};
function el(tag,text,klass){const node=document.createElement(tag);if(text!=null)node.textContent=text;if(klass)node.className=klass;return node;}
function button(text,fn,klass){const node=el('button',text,klass);node.type='button';node.addEventListener('click',()=>run(fn));return node;}
async function run(fn){
 if(busy)return;
 busy=true;const previous=status.textContent,current=vault;
 document.body.dataset.busy='true';$('workspace').inert=true;$('unlockForm').inert=true;
 say('Comprobando la operación…');
 try{await fn();}catch(e){if(current?vault===current:!document.hidden&&status.textContent==='Comprobando la operación…')say(e instanceof Error?e.message:'Operación no confirmada.');}
 finally{
  if(status.textContent==='Comprobando la operación…')say(previous);
  busy=false;delete document.body.dataset.busy;$('workspace').inert=false;$('unlockForm').inert=false;lastActivity=Date.now();
  refreshNetworkActions();
  if(!current&&vault)$('lock').focus();
 }
}
async function api(path,body){
 const current=vault,generation=unlockGeneration;
 if(!current||!navigator.onLine)throw Error('Necesitas conexión y un espacio local abierto.');
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),20000);
 try{
  const options={credentials:'same-origin',cache:'no-store',redirect:'error',signal:controller.signal};
  if(body){options.method='POST';options.headers={'Content-Type':'application/json'};options.body=JSON.stringify(body);}
  const response=await fetch(path,options),data=await response.json();
  if(vault!==current||generation!==unlockGeneration)throw Error('Espacio local bloqueado.');
  return data;
 }catch{throw Error('No se confirmó la conexión con el servidor. Conserva los borradores.');}
 finally{clearTimeout(timer);}
}
function lock(){
 unlockGeneration++;clearFieldNavigation();vault=null;reconciliation=null;renderState.clear();photoRenderState.clear();photoList=[];photoProblem=false;$('commercial').replaceChildren();$('photoCapture').replaceChildren();$('photos').replaceChildren();$('workspace').hidden=true;$('unlock').hidden=false;$('phrase').value='';$('org').value='';$('snapshotInfo').textContent='';$('items').replaceChildren();$('drafts').replaceChildren();$('syncCenter').replaceChildren();
 say('Espacio local bloqueado.');
}
function renderSyncCenter(){
 const host=$('syncCenter');host.replaceChildren();if(!vault)return;
 const state=vault.state,summary=pendingSummary(state,photoList,photoProblem),pending=state.drafts.length+(state.dispatch_drafts??[]).length+photoList.length;
 updateFieldNavigation(summary);
 const heading=el('h2','Centro de sincronización');host.append(el('p','NEXUS / SYNC CENTER','eyebrow'),heading);
 const metrics=el('div',null,'sync-grid');
 for(const [label,value,tone] of [['Entregas pendientes',summary.deliveries,'neutral'],['Despachos pendientes',summary.dispatches,'neutral'],['Fotografías pendientes',summary.photos,'neutral'],['Requieren revisión',summary.attention,'warning']]){
  const metric=el('div',null,'sync-metric');metric.dataset.tone=tone;metric.append(el('span',label),el('strong',value===null?'—':String(value)));metrics.append(metric);
 }
 if(state.snapshot)host.append(el('p','Empresa vinculada: '+state.snapshot.organization_id,'field-context'));
 host.append(metrics,el('p',summary.receipts+' confirmaciones conservadas. '+(summary.total===null?'No se conoce el total de pendientes: fotografías inaccesibles.':summary.total+' registros pendientes.'),'muted'));
 if(state.snapshot&&Date.now()-Date.parse(state.snapshot.captured_at)>86400000)host.append(el('p','La lista de entregas tiene más de 24 horas. Verifica los datos al recuperar conexión.'));
 if(photoProblem)host.append(el('p','No se pudieron abrir las fotografías. La consulta no eliminará archivos inaccesibles.'));
 if(pending){const reconcile=networkAction(button('Conciliar pendientes con el servidor',reconcilePending,'secondary'));host.append(reconcile);}
 if(reconciliation){const report=el('details'),counts=reconciliationSummary(reconciliation.rows);report.open=true;report.append(el('summary','Última conciliación de esta sesión'),el('p',new Date(reconciliation.started).toLocaleString('es-CO')+' · '+counts.confirmed+' confirmados · '+counts.unresolved+' sin confirmar · '+counts.unchecked+' sin consultar.'));if(counts.cleanup)report.append(el('p',counts.cleanup+' fotografías confirmadas todavía requieren limpieza local. Repite la consulta sin volver a cargar el archivo.'));if(reconciliation.stopped)report.append(el('p','Consulta interrumpida. Se conservan los pendientes que no se confirmaron.'));const list=el('div',null,'field-records'),records=[];for(const r of reconciliation.rows){const row=el('article');row.append(el('strong',receiptKind(r.kind)+' · '+short(r.req)),el('p',reconciliationLabels[r.status]+(r.cleanup?' · limpieza pendiente':'')));if(r.id)row.append(el('p','Registro: '+r.id));list.append(row);records.push({node:row,search:[r.kind,r.req,r.id,reconciliationLabels[r.status]].join(' ')});}attachFieldFilter(list,records,'resultados');report.append(list);host.append(report);}
 if(!navigator.onLine)host.append(el('p','Sin conexión: puedes guardar borradores. Las confirmaciones requieren conexión y la cuenta original.','muted'));
 host.append(button('Solicitar almacenamiento persistente',async()=>{
  if(!navigator.storage?.persist)throw Error('Este navegador no ofrece esta opción.');
  const granted=await navigator.storage.persist();
  say(granted?'El navegador concedió almacenamiento persistente. No sustituye una copia de seguridad.':'El navegador no concedió persistencia; evita limpiar sus datos y sincroniza cuanto antes.');
 },'secondary'));
 const history=el('details'),historyTitle=el('summary','Historial local de confirmaciones (últimas 100)'),historyHost=el('div',null,'field-records'),records=[];history.append(historyTitle,historyHost);
 for(const r of state.receipts??[]){
  const kind=receiptKind(r.kind),article=el('article');article.append(el('h3',kind+' · '+new Date(r.confirmed_at).toLocaleString('es-CO')),el('p','Registro confirmado: '+r.id),el('p','Solicitud: '+r.req));
  if(r.kind==='dispatch'&&state.snapshot){const link=el('a','Consultar expediente en ERP');link.href='/operations?'+new URLSearchParams({org:state.snapshot.organization_id,tab:'dispatch',id:r.id})+'#trip-detail';article.append(link);}
  historyHost.append(article);records.push({node:article,search:[kind,r.id,r.req,r.confirmed_at].join(' ')});
 }
 attachFieldFilter(historyHost,records,'confirmaciones');
 if(!(state.receipts??[]).length)historyHost.append(el('p','Sin confirmaciones registradas.'));
 host.append(history);
}
async function reconcilePending(){
 const current=vault,s=current?.state.snapshot;
 if(!s||!navigator.onLine)throw Error('Necesitas conexión y la cuenta original.');
 const requests=[
  ...current.state.drafts.map(d=>({priority:d.status==='draft'?1:0,kind:'delivery',req:d.req,item_id:d.item_id})),
  ...(current.state.dispatch_drafts??[]).map(d=>({priority:d.status==='draft'?1:0,kind:'dispatch',req:d.req,payload:d.payload})),
  ...photoList.map(m=>({priority:m.status==='draft'?1:0,kind:'photo',req:m.req,dispatch_id:m.dispatch_id,category:m.category,sha256:m.sha256,size:m.size,captured_on:m.captured_on}))
 ].sort((a,b)=>a.priority-b.priority).map(({priority,...request})=>request);
 const report={started:Date.now(),stopped:false,rows:requests.map(r=>({kind:r.kind,req:r.req,status:'unchecked'}))};reconciliation=report;
 try{
  for(let i=0;i<requests.length;i+=10){
   if(vault!==current||!navigator.onLine){report.stopped=true;break;}
   const batch=requests.slice(i,i+10);
   say('Conciliando '+Math.min(i+batch.length,requests.length)+' de '+requests.length+' solicitudes…');
   const result=validateReconciliation(batch,await api('/api/field',{action:'reconcile_batch',org:s.organization_id,actor:s.actor_id,req:crypto.randomUUID(),requests:batch}),isUuid);
   // One encrypted local commit per batch, only after the entire response passes validation.
   let next=current.state;
   for(const r of result)if(r.status==='committed')next=recordFieldReceipt(next,r.kind,r.req,r.id);
   if(next!==current.state)await persist(next);
   if(vault!==current)return;
   for(let j=0;j<result.length;j++){const r=result[j];report.rows[i+j]={...r,cleanup:r.status==='committed'&&r.kind==='photo'};}
   for(let j=0;j<result.length;j++){
    const r=result[j];if(r.status!=='committed'||r.kind!=='photo')continue;
    if(vault!==current)return;
    try{await removePhoto(current,r.req,true);report.rows[i+j].cleanup=false;}catch{if(vault!==current)return;/* Keep the encrypted original for reconciliation. */}
   }
   if(result.some(r=>r.kind==='photo'&&r.status==='committed'))await refreshPhotos(current);
   if(vault===current)renderSyncCenter();
  }
 }catch{report.stopped=true;}
 if(vault!==current)return;
 const counts=reconciliationSummary(report.rows);renderSyncCenter();
 say('Conciliación: '+counts.confirmed+' confirmados, '+counts.unresolved+' sin confirmar, '+counts.unchecked+' sin consultar. '+(report.stopped?'Consulta interrumpida. ':'')+(counts.cleanup?'Hay fotografías pendientes de limpieza local. ':'')+'No se hizo ningún envío nuevo.');
}
function quantityInput(form,label,value,unit){
 const l=el('label',label),input=el('input');input.type='text';input.inputMode=['bag','crate','unit'].includes(unit)?'numeric':'decimal';input.value=value;input.required=true;input.maxLength=13;input.pattern='[0-9]{1,9}(\\.[0-9]{1,3})?';l.append(input);form.append(l);return input;
}
function textInput(form,label,max,required){
 const l=el('label',label),input=el('input');input.type='text';input.maxLength=max;input.required=required;input.autocomplete='off';l.append(input);form.append(l);return input;
}
const short=id=>id.slice(0,8);
async function persist(next,onSaved){const current=vault;if(!current)throw Error('Espacio local bloqueado.');await saveVault(current,next,async state=>{if(vault!==current)throw Error('Espacio local bloqueado.');await guardPhotoScopeUnderLock(current.state.snapshot,state.snapshot);if(vault!==current)throw Error('Espacio local bloqueado.');});if(vault!==current)throw Error('Espacio local bloqueado.');onSaved?.();render();}
function replaceDraft(req,replacement){
 const state=vault.state;
 return {...state,drafts:state.drafts.flatMap(d=>d.req===req?(replacement?[replacement]:[]):[d])};
}
function render(){
 if(!vault)return;
 renderState.remember();
 const {snapshot,drafts}=vault.state;
 $('snapshotInfo').textContent=snapshot?'Lista descargada: '+new Date(snapshot.captured_at).toLocaleString('es-CO')+' · '+snapshot.items.length+' partidas.':'Todavía no hay una lista descargada.';
 if(snapshot)$('org').value=snapshot.organization_id;else {const initial=new URL(location.href).searchParams.get('org');if(isUuid(initial))$('org').value=initial;}
 $('items').replaceChildren();$('drafts').replaceChildren();
 const itemRecords=[],draftRecords=[];
 for(const item of snapshot?.items??[]){
  if(drafts.some(d=>d.item_id===item.item_id))continue;
  const article=el('article'),form=el('form');
  article.append(el('h3','Despacho '+short(item.dispatch_id)+' · parada '+item.stop_number),el('p','Partida '+short(item.item_id)+' · '+item.quantity+' '+unitLabels[item.unit]+' · '+item.scheduled_date));
  const quantities=el('div',null,'field-quantity-grid');form.append(quantities);
  const key='item:'+item.item_id,previous=renderState.take(key),same=previous?.quantity===item.quantity&&previous?.unit===item.unit&&previous?.dispatch===item.dispatch_id;
  const accepted=quantityInput(quantities,'Aceptado',same?previous.values[0]:item.quantity,item.unit),rejected=quantityInput(quantities,'Rechazado',same?previous.values[1]:'0',item.unit),missing=quantityInput(quantities,'Faltante',same?previous.values[2]:'0',item.unit);
  renderState.capture(key,()=>({quantity:item.quantity,unit:item.unit,dispatch:item.dispatch_id,values:[accepted.value,rejected.value,missing.value]}));
  const check=el('p',null,'field-quantity-check');check.setAttribute('role','status');form.append(check);
  const review=()=>{try{validateParts(item,[accepted.value.trim(),rejected.value.trim(),missing.value.trim()]);submit.disabled=false;check.dataset.state='valid';check.textContent='Las cantidades coinciden con la partida descargada. Falta confirmación del servidor.';}catch{submit.disabled=true;check.dataset.state='invalid';check.textContent='Revisa las cantidades y su unidad; deben coincidir con la partida descargada.';}};
  const submit=el('button','Guardar borrador sin conexión');form.append(submit);
  for(const input of [accepted,rejected,missing])input.addEventListener('input',review);review();
  const reset=el('button','Aceptar toda la partida');reset.type='button';reset.className='secondary';reset.addEventListener('click',()=>{accepted.value=item.quantity;rejected.value='0';missing.value='0';review();});form.insertBefore(reset,submit);
  form.addEventListener('submit',e=>{e.preventDefault();run(async()=>{
   const values=[accepted.value.trim(),rejected.value.trim(),missing.value.trim()];validateParts(item,values);
   if(vault.state.drafts.some(d=>d.item_id===item.item_id))throw Error('Ya existe un borrador de esta partida.');
   const draft={req:crypto.randomUUID(),item_id:item.item_id,dispatch_id:item.dispatch_id,quantity:item.quantity,unit:item.unit,accepted_qty:values[0],rejected_qty:values[1],missing_qty:values[2],status:'draft'};
   await persist({...vault.state,drafts:[...vault.state.drafts,draft]});say('Borrador cifrado guardado. Todavía no se registró la entrega en el ERP.');
  });});
  article.append(form);$('items').append(article);itemRecords.push({node:article,search:[item.dispatch_id,item.item_id,item.stop_number,item.scheduled_date,item.quantity,unitLabels[item.unit]].join(' ')});
 }
 if(!$('items').children.length)$('items').append(el('p','No hay partidas disponibles para preparar.','muted'));
 for(const d of drafts){
  const article=el('article');article.append(el('h3','Partida '+short(d.item_id)),el('p','Despacho '+short(d.dispatch_id)+' · '+d.quantity+' '+unitLabels[d.unit]),el('p','Aceptado '+d.accepted_qty+' · rechazado '+d.rejected_qty+' · faltante '+d.missing_qty),el('p',d.status==='draft'?'Pendiente de envío':d.status==='attempted'?'Envío previo sin confirmación; consultar estado antes de reenviar.':'Conflicto: revisa el despacho en el ERP antes de cualquier otra acción.'));
  article.prepend(badge(d.status));
  const actions=el('div',null,'actions');
  actions.append(networkAction(button('Consultar confirmación',async()=>{
   const s=vault.state.snapshot;
   const result=await api('/api/field',{action:'receipt',org:s.organization_id,actor:s.actor_id,req:d.req,item_id:d.item_id});
   if(result.ok&&result.status==='committed'){await confirmCommitted(d,result.id);say('Entrega confirmada por el servidor.');}
   else if(result.ok&&result.status==='unknown'){say('El servidor aún no confirma esta solicitud. Si hubo un intento previo, conserva el mismo identificador.');}
   else say(result.message??'No se confirmó la consulta.');
  },'secondary')));
  if(d.status==='draft')actions.append(button('Descartar borrador',async()=>{if(window.confirm('¿Descartar este borrador que aún no se envió?')){await persist(replaceDraft(d.req,null));say('Borrador descartado.');}},'secondary'));
  if(d.status==='conflict')actions.append(networkAction(button('Descartar conflicto revisado',async()=>{
   if(!navigator.onLine)throw Error('Necesitas conexión para consultar el estado de este conflicto.');
   const s=vault.state.snapshot,result=await api('/api/field',{action:'receipt',org:s.organization_id,actor:s.actor_id,req:d.req,item_id:d.item_id});
   if(result.ok&&result.status==='committed'){await confirmCommitted(d,result.id);say('Entrega confirmada por el servidor.');return;}
   if(!result.ok||result.status!=='unknown')throw Error(result.message??'No se pudo verificar el conflicto.');
   if(window.confirm('¿Ya verificaste el despacho en el ERP? Descartar solo elimina el borrador local; no modifica ninguna entrega registrada.')){await persist(replaceDraft(d.req,null));say('Conflicto descartado localmente. Actualiza la lista antes de preparar otra entrega.');}
  },'secondary')));
  article.append(actions);
  if(mayEditDraft(d.status)){
   const editor=el('details'),title=el('summary','Editar cantidades antes del primer envío'),form=el('form'),key='edit:'+d.req,prior=renderState.take(key);editor.append(title,form);editor.open=prior?.open??false;
   const values=[quantityInput(form,'Aceptado',prior?.values[0]??d.accepted_qty,d.unit),quantityInput(form,'Rechazado',prior?.values[1]??d.rejected_qty,d.unit),quantityInput(form,'Faltante',prior?.values[2]??d.missing_qty,d.unit)];
   renderState.capture(key,()=>({open:editor.open,values:values.map(v=>v.value)}));
   const submit=el('button','Guardar cantidades corregidas');form.append(submit);
   form.addEventListener('submit',e=>{e.preventDefault();run(async()=>{const live=vault?.state.drafts.find(x=>x.req===d.req);if(!live||!mayEditDraft(live.status))throw Error('Esta solicitud ya no se puede editar.');const amounts=values.map(v=>v.value.trim());validateParts(live,amounts);await persist(replaceDraft(d.req,{...live,accepted_qty:amounts[0],rejected_qty:amounts[1],missing_qty:amounts[2]}),()=>renderState.drop(key));say('Cantidades corregidas en el borrador cifrado. Se conserva el identificador de solicitud.');});});article.append(editor);
  }
  if(d.status!=='conflict'){
   const form=el('form');
   const receiver=textInput(form,'Receptor (solo para envío en línea)',150,true),notes=textInput(form,'Observaciones (obligatorias si hay diferencias)',1000,false),key='receiver:'+d.req,prior=renderState.take(key);
   if(prior){receiver.value=prior.receiver;notes.value=prior.notes;}
   renderState.capture(key,()=>({receiver:receiver.value,notes:notes.value}));
   if(d.rejected_qty.replace(/[.0]/g,'')||d.missing_qty.replace(/[.0]/g,''))notes.required=true;
   const consent=el('label','Confirmo que revisé las cantidades y el receptor. '),check=el('input');check.type='checkbox';check.required=true;consent.prepend(check);form.append(consent,networkAction(el('button',d.status==='attempted'?'Reintentar con la misma solicitud':'Enviar entrega al servidor')));
   form.addEventListener('submit',e=>{e.preventDefault();run(async()=>{
    if(!navigator.onLine)throw Error('Necesitas conexión para confirmar la entrega.');
    const current=vault,s=current.state.snapshot,receiverName=receiver.value.trim(),note=notes.value.trim();
    if(!receiverName||(notes.required&&!note))throw Error('Completa el receptor y las observaciones.');
    if(d.status==='attempted'){
     const prior=await api('/api/field',{action:'receipt',org:s.organization_id,actor:s.actor_id,req:d.req,item_id:d.item_id});
     if(prior.ok&&prior.status==='committed'){await confirmCommitted(d,prior.id);say('Entrega ya confirmada.');return;}
     if(!prior.ok||prior.status!=='unknown')throw Error(prior.message??'No se confirmó el intento anterior.');
    }
    // Persist the same request ID before making any write; never persist name or observations.
    await persist(replaceDraft(d.req,{...d,status:'attempted'}));
    if(vault!==current)throw Error('Espacio local bloqueado.');
    const result=await api('/api/field',{action:'submit',org:s.organization_id,actor:s.actor_id,req:d.req,item_id:d.item_id,dispatch_id:d.dispatch_id,quantity:d.quantity,accepted_qty:d.accepted_qty,rejected_qty:d.rejected_qty,missing_qty:d.missing_qty,receiver_name:receiverName,notes:note});
    if(result.ok&&result.status==='committed'){await confirmCommitted(d,result.id);say('Entrega registrada y confirmada.');}
    else if(result.code==='conflict'){await persist(replaceDraft(d.req,{...d,status:'conflict'}));say(result.message);}
    else say(result.message??'No se confirmó el envío. Consulta el estado antes de reintentar.');
   });});
   article.append(form);
  }else article.append(el('p','El borrador se conserva cifrado. No se sobrescribe la entrega existente. Puedes consultar su confirmación o resolver la diferencia desde el ERP.'));
  $('drafts').append(article);draftRecords.push({node:article,status:d.status,search:[d.item_id,d.dispatch_id,d.quantity,unitLabels[d.unit]].join(' ')});
 }
 attachFieldFilter($('items'),itemRecords,'partidas');attachFieldFilter($('drafts'),draftRecords,'entregas pendientes',true);
 if(!drafts.length)$('drafts').append(el('p','No hay borradores pendientes.','muted'));
 renderSyncCenter();renderPhotos();renderCommercial({getVault:()=>vault,persist,api,run,say,renderState,refresh:render});renderState.sweep();
}
async function refreshPhotos(current=vault){
 try{
  if(!current)return;
  const list=await listPhotos(current);
  if(vault!==current)return;
  photoList=list;photoProblem=false;
 }catch{if(vault!==current)return;photoList=[];photoProblem=true;}
 renderSyncCenter();renderPhotos();
}
async function photoReceipt(m){
 const result=await api('/api/field',{action:'photo_receipt',org:m.organization_id,actor:m.actor_id,req:m.req,dispatch_id:m.dispatch_id,category:m.category,sha256:m.sha256,size:m.size,captured_on:m.captured_on});
 if(!result.ok)throw Error(result.message??'No se pudo consultar la fotografía.');
 return result;
}
async function confirmPhotoReceipt(current,m){
 const result=await photoReceipt(m);
 if(vault!==current)throw Error('Espacio bloqueado.');
 if(result.status==='committed'&&isUuid(result.id)){
  await persist(recordFieldReceipt(current.state,'photo',m.req,result.id));
  await removePhoto(current,m.req,true);
  say('Recepción confirmada por el servidor. Estado documental: '+({'submitted':'pendiente de revisión','approved':'aprobado','rejected':'rechazado'}[result.review_status]??'consultar expediente')+'.');
  await refreshPhotos(current);return 'committed';
 }
 if(result.status==='expired')throw Error('La reserva venció o fue abandonada. Conserva la fotografía y revisa el expediente en el ERP.');
 if(result.status==='unknown'||result.status==='reserved')return result.status;
 throw Error('Respuesta de confirmación inválida.');
}
async function sendPhoto(id){
   if(!navigator.onLine)throw Error('Necesitas conexión para enviar fotografías.');
   const current=vault,m=photoList.find(p=>p.req===id);
   if(!m)throw Error('Fotografía no disponible.');
   if(m.status==='attempted'&&await confirmPhotoReceipt(current,m)==='committed')return;
   const {meta,bytes}=await preparePhoto(current,id);
   try{
    if(vault!==current)throw Error('Espacio bloqueado.');
    const form=new FormData();form.set('org',meta.organization_id);form.set('field_actor',meta.actor_id);form.set('request_id',meta.req);form.set('target_id',meta.dispatch_id);form.set('category',meta.category);form.set('captured_on',meta.captured_on);form.set('purpose','Captura de campo');form.set('file',new Blob([bytes],{type:'image/jpeg'}),'campo-'+meta.req+'.jpg');
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),90000);
    let result;
    try{const response=await fetch('/api/evidence',{method:'POST',body:form,credentials:'same-origin',cache:'no-store',redirect:'error',signal:controller.signal});result=await response.json();}catch{throw Error('No se confirmó el envío. Conserva la fotografía y reintenta la misma solicitud.');}finally{clearTimeout(timer);}
    if(!result.ok||!isUuid(result.id))throw Error(result.message??'No se confirmó la carga de la fotografía.');
    if(vault!==current)return;
    await persist(recordFieldReceipt(current.state,'photo',meta.req,result.id));
    await removePhoto(current,meta.req,true);say('Archivo recibido por el servidor. Consulta su revisión en Expedientes privados.');
   }finally{bytes.fill(0);if(vault===current)await refreshPhotos(current);}
}
function renderPhotos(){
 if(!vault)return;
 photoRenderState.remember();const previous=photoRenderState.take('capture');
 const capture=$('photoCapture'),queue=$('photos');capture.replaceChildren();queue.replaceChildren();const records=[];
 const quota=photoQuota(photoList.length,photoProblem);if(quota){const indicator=el('section',null,'field-photo-quota'),meter=el('progress');meter.max=10;meter.value=quota.count;meter.setAttribute('aria-label','Fotografías pendientes de diez permitidas');indicator.append(el('h3','Capacidad local de evidencias'),meter,el('p',quota.count+' de 10 fotografías pendientes · '+quota.remaining+' espacios disponibles. La recepción del archivo no equivale a aprobación documental.'));capture.append(indicator);}
 if(photoProblem){queue.append(el('p','No se pudieron abrir las fotografías cifradas. No se modificaron los archivos. Bloquea y vuelve a abrir o, si necesitas eliminar el espacio, usa el control de borrado.'));return;}
 const s=vault.state.snapshot,dispatches=[...new Set([...(s?.items??[]),...vault.state.drafts].map(i=>i.dispatch_id))];
 if(s&&dispatches.length&&photoList.length<10){
  const form=el('form'),dispatch=el('select'),category=el('select'),file=el('input'),day=el('input');
  for(const id of dispatches){const o=el('option','Despacho '+short(id));o.value=id;dispatch.append(o);}
  for(const [key,label] of [['dispatch_photo','Fotografía de la carga'],['delivery_proof','Evidencia de entrega']]){const o=el('option',label);o.value=key;category.append(o);}
  file.type='file';file.accept='image/jpeg,image/png,image/webp';file.setAttribute('capture','environment');file.required=true;
  day.type='date';day.required=true;const now=new Date();day.value=String(now.getFullYear()).padStart(4,'0')+'-'+String(now.getMonth()+1).padStart(2,'0')+'-'+String(now.getDate()).padStart(2,'0');day.max=day.value;
  if(previous&&dispatches.includes(previous.dispatch)){dispatch.value=previous.dispatch;category.value=previous.category;if(previous.day<=day.max)day.value=previous.day;}
  // Keep only an in-memory File reference while unlocked; never serialize it.
  let pendingFile=previous&&dispatches.includes(previous.dispatch)?previous.file??null:null;
  file.required=!pendingFile;photoRenderState.capture('capture',()=>({dispatch:dispatch.value,category:category.value,day:day.value,file:pendingFile}));
  for(const [label,node] of [['Despacho',dispatch],['Tipo de fotografía',category],['Fecha de captura',day],['Cámara o imagen',file]]){const l=el('label',label);l.append(node);form.append(l);}
  const fileInfo=el('p','Selecciona una imagen de la mercancía o entrega. Se comprimirá antes de guardarse.','field-file-info');fileInfo.setAttribute('role','status');form.append(fileInfo);const clearImage=el('button','Quitar imagen seleccionada','secondary');clearImage.type='button';clearImage.addEventListener('click',()=>{pendingFile=null;file.value='';file.required=true;fileInfo.textContent='No hay imagen seleccionada.';});form.append(clearImage);if(pendingFile)fileInfo.textContent='Imagen conservada en memoria · '+Math.ceil(pendingFile.size/1024)+' KB. Confirma nuevamente antes de guardarla.';file.addEventListener('change',()=>{const selected=file.files?.[0];pendingFile=selected??null;file.required=!pendingFile;fileInfo.textContent=selected?'Imagen seleccionada · '+Math.ceil(selected.size/1024).toLocaleString('es-CO')+' KB originales. El tamaño cifrado se confirma al guardar.':'No hay imagen seleccionada.';});
  const consent=el('label','Confirmo que la imagen muestra la mercancía o entrega y no contiene cédulas, licencias, personas identificables ni información personal innecesaria. '),check=el('input');check.type='checkbox';check.required=true;consent.prepend(check);form.append(consent,el('button','Guardar fotografía cifrada'));
  form.addEventListener('submit',e=>{e.preventDefault();run(async()=>{
   const current=vault,selected=file.files?.[0]??pendingFile;if(!selected)throw Error('Selecciona una fotografía.');
   const bytes=await normalizePhoto(selected);
   try{if(vault!==current)throw Error('Espacio bloqueado.');await addPhoto(current,dispatch.value,category.value,day.value,bytes);file.value='';pendingFile=null;photoRenderState.drop('capture');await refreshPhotos(current);if(vault===current)say('Fotografía cifrada guardada localmente. Aún no ha sido enviada.');}finally{bytes.fill(0);}
  });});capture.append(form);
 }else capture.append(el('p',photoList.length>=10?'Límite de diez fotografías pendientes alcanzado.':'Descarga una lista de despachos para capturar evidencias.','muted'));
 if(photoList.length>1)queue.append(networkAction(button('Enviar fotografías pendientes',async()=>{
  if(!navigator.onLine)throw Error('Necesitas conexión para enviar las fotografías.');
  if(!window.confirm('¿Enviar las '+photoList.length+' fotografías con la cuenta actual? Si alguna no se confirma, el lote se detendrá y conservará los archivos restantes.'))return;
  const current=vault,ids=photoList.map(m=>m.req);let sent=0;
  for(const id of ids){
   if(vault!==current||!navigator.onLine)break;
   try{await sendPhoto(id);if(vault!==current)break;sent++;}
   catch{if(vault===current)say('Se confirmaron '+sent+' de '+ids.length+' fotografías. La siguiente carga no se confirmó; revisa la cuenta, la conexión y el expediente antes de reintentar.');return;}
  }
  if(vault===current)say('Se confirmaron '+sent+' de '+ids.length+' fotografías. Revisa los expedientes privados para su aprobación.');
 })));
 for(const m of photoList){
  const article=el('article');article.append(el('h3',(m.category==='delivery_proof'?'Entrega':'Carga')+' · despacho '+short(m.dispatch_id)),el('p',m.captured_on+' · '+Math.ceil(m.size/1024)+' KB'),el('p',m.status==='draft'?'Pendiente de envío':'Envío previo sin confirmación. Conserva el mismo archivo y solicitud.'));
  article.prepend(badge(m.status));
  const actions=el('div',null,'actions');actions.append(networkAction(button(m.status==='draft'?'Enviar fotografía':'Reintentar misma fotografía',async()=>sendPhoto(m.req))));
  if(m.status==='attempted')actions.append(networkAction(button('Consultar confirmación',async()=>{const current=vault;if(!navigator.onLine)throw Error('Necesitas conexión para consultar la recepción.');const state=await confirmPhotoReceipt(current,m);if(state!=='committed')say(state==='reserved'?'Existe una reserva sin carga verificada. Reintenta la misma fotografía.':'El servidor todavía no registra esta solicitud.');},'secondary')));
  if(m.status==='draft')actions.append(button('Descartar fotografía',async()=>{if(window.confirm('¿Eliminar esta fotografía que aún no se envió?')){await removePhoto(vault,m.req);await refreshPhotos();say('Fotografía descartada.');}},'secondary'));
  article.append(actions);queue.append(article);records.push({node:article,status:m.status,search:[m.dispatch_id,m.captured_on,m.category==='delivery_proof'?'Entrega':'Carga'].join(' ')});
 }
 attachFieldFilter(queue,records,'fotografías',true);
 if(!photoList.length)queue.append(el('p','No hay fotografías pendientes.','muted'));
}
async function confirmCommitted(d,id){await persist(recordFieldReceipt(vault.state,'delivery',d.req,id));}
$('unlockForm').addEventListener('submit',e=>{e.preventDefault();run(async()=>{
 const phrase=$('phrase').value;$('phrase').value='';const generation=++unlockGeneration;
 const opened=await openVault(phrase);if(generation!==unlockGeneration||document.visibilityState==='hidden')return;
 vault=opened;await refreshPhotos(opened);if(vault!==opened||generation!==unlockGeneration)return;
 $('unlock').hidden=true;$('workspace').hidden=false;render();updateSection();say('Espacio local abierto.');$('lock').focus();
});});
$('snapshotForm').addEventListener('submit',e=>{e.preventDefault();run(async()=>{
 const current=vault,org=$('org').value.trim();if(!isUuid(org))throw Error('Identificador de empresa inválido.');
 const result=await api('/api/field?org='+encodeURIComponent(org));
 if(!result.ok)throw Error(result.message??'No se pudo descargar la lista.');
 if(vault!==current)throw Error('Espacio local bloqueado.');
 const next=validateSnapshot(result.snapshot),previous=vault.state.snapshot;
 if(previous&&(vault.state.drafts.length||(vault.state.dispatch_drafts??[]).length)&&(previous.actor_id!==next.actor_id||previous.organization_id!==next.organization_id))throw Error('Los borradores pertenecen a otra cuenta o empresa. Confírmalos con su cuenta original antes de cambiar.');
 const changed=previous&&(previous.actor_id!==next.actor_id||previous.organization_id!==next.organization_id);
 await persist({...vault.state,snapshot:next,receipts:previous&&previous.actor_id===next.actor_id&&previous.organization_id===next.organization_id?vault.state.receipts??[]:[],dispatch_context:previous&&previous.actor_id===next.actor_id&&previous.organization_id===next.organization_id?vault.state.dispatch_context??null:null},()=>{if(changed){renderState.clear();photoRenderState.clear();reconciliation=null;}});say('Lista actualizada desde el servidor. Los borradores anteriores se conservan.');
});});
$('lock').addEventListener('click',()=>{if(!busy&&window.confirm('¿Bloquear el espacio? Los borradores cifrados se conservan; los datos que todavía no guardaste y los nombres de receptores se borrarán de la pantalla.')){lock();$('phrase').focus();}});
$('forget').addEventListener('click',()=>run(async()=>{
 if(!window.confirm('Se eliminarán todos los borradores y fotografías locales, incluso los de envío incierto. Esto NO anula operaciones del servidor. ¿Continuar?'))return;
 await eraseVault(vault,erasePhotosUnderLock);lock();say('Espacio local eliminado de este navegador.');
}));
const updateNetwork=()=>{const node=$('network');node.dataset.state=navigator.onLine?'online':'offline';node.textContent=navigator.onLine?'Red detectada · servidor sin verificar':'Sin conexión';refreshNetworkActions();};
addEventListener('online',updateNetwork);addEventListener('offline',updateNetwork);updateNetwork();
const updateSection=()=>{if(!vault)return;const nav=$('fieldNav'),links=[...nav.querySelectorAll('a')],visible=links.map(a=>({a,section:document.getElementById(a.hash.slice(1))})).filter(r=>r.section);const current=visible.filter(r=>r.section.getBoundingClientRect().top<=Math.max(120,innerHeight*.3)).at(-1)??visible[0];for(const {a} of visible){if(a===current?.a)a.setAttribute('aria-current','location');else a.removeAttribute('aria-current');}};
let sectionQueued=false;addEventListener('scroll',()=>{if(!sectionQueued){sectionQueued=true;requestAnimationFrame(()=>{sectionQueued=false;updateSection();});}},{passive:true});addEventListener('resize',updateSection);
for(const event of ['pointerdown','keydown'])addEventListener(event,()=>{lastActivity=Date.now();},{passive:true});
setInterval(()=>{if(vault&&!busy&&Date.now()-lastActivity>5*60*1000)lock();},15000);
addEventListener('pagehide',()=>{if(vault||busy)lock();});
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden'&&!vault&&busy)unlockGeneration++;});
addEventListener('pageshow',e=>{if(e.persisted)lock();});
addEventListener('storage',e=>{if(e.key==='agro-field-vault-v1'&&vault)lock();});
const offlineReady=$('offlineReady');
if('serviceWorker' in navigator){
 offlineReady.textContent='Preparando recursos sin conexión…';
 navigator.serviceWorker.register('/field/sw.js',{scope:'/field/',updateViaCache:'none'}).then(async reg=>{
  const ready=()=>{offlineReady.textContent=reg.waiting?'Actualización disponible. Guarda tus borradores, bloquea y cierra todas las ventanas de campo antes de volver a abrir.':navigator.serviceWorker.controller?'Recursos de campo instalados. Los datos pendientes siguen siendo locales hasta confirmación.':'Primera instalación: vuelve a abrir esta pantalla para comprobar el modo sin conexión.';};
  reg.addEventListener('updatefound',()=>{reg.installing?.addEventListener('statechange',ready);});
  navigator.serviceWorker.addEventListener('controllerchange',ready);
  ready();await navigator.serviceWorker.ready;ready();
 }).catch(()=>{offlineReady.textContent='No se confirmó la instalación sin conexión. Revisa HTTPS y el navegador.';});
}else offlineReady.textContent='Este navegador no admite la instalación sin conexión.';

