import {openVault,saveVault,eraseVault,validateSnapshot,validateParts,isUuid} from './vault.js';
const $=id=>document.getElementById(id),status=$('status');
let vault=null,busy=false,lastActivity=Date.now();
const unitLabels={bag:'bultos',crate:'canastillas',unit:'unidades',kg:'kg',tonne:'toneladas'};
const say=text=>{status.textContent=text;};
function el(tag,text,klass){const node=document.createElement(tag);if(text!=null)node.textContent=text;if(klass)node.className=klass;return node;}
function button(text,fn,klass){const node=el('button',text,klass);node.type='button';node.addEventListener('click',()=>run(fn));return node;}
async function run(fn){if(busy)return;busy=true;try{await fn();}catch(e){say(e instanceof Error?e.message:'Operación no confirmada.');}finally{busy=false;lastActivity=Date.now();}}
async function api(path,body){
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),20000);
 try{
  const options={credentials:'same-origin',cache:'no-store',redirect:'error',signal:controller.signal};
  if(body){options.method='POST';options.headers={'Content-Type':'application/json'};options.body=JSON.stringify(body);}
  const response=await fetch(path,options),data=await response.json();
  return data;
 }catch{throw Error('No se confirmó la conexión con el servidor. Conserva los borradores.');}
 finally{clearTimeout(timer);}
}
function lock(){
 vault=null;$('workspace').hidden=true;$('unlock').hidden=false;$('phrase').value='';$('org').value='';$('snapshotInfo').textContent='';$('items').replaceChildren();$('drafts').replaceChildren();
 say('Espacio local bloqueado.');
}
function quantityInput(form,label,value,unit){
 const l=el('label',label),input=el('input');input.type='text';input.inputMode=['bag','crate','unit'].includes(unit)?'numeric':'decimal';input.value=value;input.required=true;input.maxLength=13;input.pattern='[0-9]{1,9}(\\.[0-9]{1,3})?';l.append(input);form.append(l);return input;
}
function textInput(form,label,max,required){
 const l=el('label',label),input=el('input');input.type='text';input.maxLength=max;input.required=required;input.autocomplete='off';l.append(input);form.append(l);return input;
}
const short=id=>id.slice(0,8);
async function persist(next){await saveVault(vault,next);render();}
function replaceDraft(req,replacement){
 const state=vault.state;
 return {...state,drafts:state.drafts.flatMap(d=>d.req===req?(replacement?[replacement]:[]):[d])};
}
function render(){
 if(!vault)return;
 const {snapshot,drafts}=vault.state;
 $('snapshotInfo').textContent=snapshot?'Lista descargada: '+new Date(snapshot.captured_at).toLocaleString('es-CO')+' · '+snapshot.items.length+' partidas.':'Todavía no hay una lista descargada.';
 if(snapshot)$('org').value=snapshot.organization_id;else {const initial=new URL(location.href).searchParams.get('org');if(isUuid(initial))$('org').value=initial;}
 $('items').replaceChildren();$('drafts').replaceChildren();
 for(const item of snapshot?.items??[]){
  if(drafts.some(d=>d.item_id===item.item_id))continue;
  const article=el('article'),form=el('form');
  article.append(el('h3','Despacho '+short(item.dispatch_id)+' · parada '+item.stop_number),el('p','Partida '+short(item.item_id)+' · '+item.quantity+' '+unitLabels[item.unit]+' · '+item.scheduled_date));
  const accepted=quantityInput(form,'Aceptado',item.quantity,item.unit),rejected=quantityInput(form,'Rechazado','0',item.unit),missing=quantityInput(form,'Faltante','0',item.unit);
  const submit=el('button','Guardar borrador sin conexión');form.append(submit);
  form.addEventListener('submit',e=>{e.preventDefault();run(async()=>{
   const values=[accepted.value.trim(),rejected.value.trim(),missing.value.trim()];validateParts(item,values);
   if(vault.state.drafts.some(d=>d.item_id===item.item_id))throw Error('Ya existe un borrador de esta partida.');
   const draft={req:crypto.randomUUID(),item_id:item.item_id,dispatch_id:item.dispatch_id,quantity:item.quantity,unit:item.unit,accepted_qty:values[0],rejected_qty:values[1],missing_qty:values[2],status:'draft'};
   await persist({...vault.state,drafts:[...vault.state.drafts,draft]});say('Borrador cifrado guardado. Todavía no se registró la entrega en el ERP.');
  });});
  article.append(form);$('items').append(article);
 }
 if(!$('items').children.length)$('items').append(el('p','No hay partidas disponibles para preparar.','muted'));
 for(const d of drafts){
  const article=el('article');article.append(el('h3','Partida '+short(d.item_id)),el('p','Despacho '+short(d.dispatch_id)+' · '+d.quantity+' '+unitLabels[d.unit]),el('p','Aceptado '+d.accepted_qty+' · rechazado '+d.rejected_qty+' · faltante '+d.missing_qty),el('p',d.status==='draft'?'Pendiente de envío':d.status==='attempted'?'Envío previo sin confirmación; consultar estado antes de reenviar.':'Conflicto: revisa el despacho en el ERP antes de cualquier otra acción.'));
  const actions=el('div',null,'actions');
  actions.append(button('Consultar confirmación',async()=>{
   const s=vault.state.snapshot;
   const result=await api('/api/field',{action:'receipt',org:s.organization_id,actor:s.actor_id,req:d.req,item_id:d.item_id});
   if(result.ok&&result.status==='committed'){await confirmCommitted(d);say('Entrega confirmada por el servidor.');}
   else if(result.ok&&result.status==='unknown'){say('El servidor aún no confirma esta solicitud. Si hubo un intento previo, conserva el mismo identificador.');}
   else say(result.message??'No se confirmó la consulta.');
  },'secondary'));
  if(d.status==='draft')actions.append(button('Descartar borrador',async()=>{if(window.confirm('¿Descartar este borrador que aún no se envió?')){await persist(replaceDraft(d.req,null));say('Borrador descartado.');}},'secondary'));
  if(d.status==='conflict')actions.append(button('Descartar conflicto revisado',async()=>{
   if(!navigator.onLine)throw Error('Necesitas conexión para consultar el estado de este conflicto.');
   const s=vault.state.snapshot,result=await api('/api/field',{action:'receipt',org:s.organization_id,actor:s.actor_id,req:d.req,item_id:d.item_id});
   if(result.ok&&result.status==='committed'){await confirmCommitted(d);say('Entrega confirmada por el servidor.');return;}
   if(!result.ok||result.status!=='unknown')throw Error(result.message??'No se pudo verificar el conflicto.');
   if(window.confirm('¿Ya verificaste el despacho en el ERP? Descartar solo elimina el borrador local; no modifica ninguna entrega registrada.')){await persist(replaceDraft(d.req,null));say('Conflicto descartado localmente. Actualiza la lista antes de preparar otra entrega.');}
  },'secondary'));
  article.append(actions);
  if(d.status!=='conflict'){
   const form=el('form');
   const receiver=textInput(form,'Receptor (solo para envío en línea)',150,true),notes=textInput(form,'Observaciones (obligatorias si hay diferencias)',1000,false);
   if(d.rejected_qty.replace(/[.0]/g,'')||d.missing_qty.replace(/[.0]/g,''))notes.required=true;
   const consent=el('label','Confirmo que revisé las cantidades y el receptor. '),check=el('input');check.type='checkbox';check.required=true;consent.prepend(check);form.append(consent,el('button',d.status==='attempted'?'Reintentar con la misma solicitud':'Enviar entrega al servidor'));
   form.addEventListener('submit',e=>{e.preventDefault();run(async()=>{
    if(!navigator.onLine)throw Error('Necesitas conexión para confirmar la entrega.');
    const s=vault.state.snapshot,receiverName=receiver.value.trim(),note=notes.value.trim();
    if(!receiverName||(notes.required&&!note))throw Error('Completa el receptor y las observaciones.');
    // Persist the same request ID before making any write; never persist name or observations.
    await persist(replaceDraft(d.req,{...d,status:'attempted'}));
    const result=await api('/api/field',{action:'submit',org:s.organization_id,actor:s.actor_id,req:d.req,item_id:d.item_id,dispatch_id:d.dispatch_id,quantity:d.quantity,accepted_qty:d.accepted_qty,rejected_qty:d.rejected_qty,missing_qty:d.missing_qty,receiver_name:receiverName,notes:note});
    if(result.ok&&result.status==='committed'){await confirmCommitted(d);say('Entrega registrada y confirmada.');}
    else if(result.code==='conflict'){await persist(replaceDraft(d.req,{...d,status:'conflict'}));say(result.message);}
    else say(result.message??'No se confirmó el envío. Consulta el estado antes de reintentar.');
   });});
   article.append(form);
  }else article.append(el('p','El borrador se conserva cifrado. No se sobrescribe la entrega existente. Puedes consultar su confirmación o resolver la diferencia desde el ERP.'));
  $('drafts').append(article);
 }
 if(!drafts.length)$('drafts').append(el('p','No hay borradores pendientes.','muted'));
}
async function confirmCommitted(d){
 const state=vault.state;
 await persist({...state,snapshot:{...state.snapshot,items:state.snapshot.items.filter(i=>i.item_id!==d.item_id)},drafts:state.drafts.filter(x=>x.req!==d.req)});
}
$('unlockForm').addEventListener('submit',e=>{e.preventDefault();run(async()=>{
 const phrase=$('phrase').value;$('phrase').value='';
 vault=await openVault(phrase);$('unlock').hidden=true;$('workspace').hidden=false;render();say('Espacio local abierto.');
});});
$('snapshotForm').addEventListener('submit',e=>{e.preventDefault();run(async()=>{
 const org=$('org').value.trim();if(!isUuid(org))throw Error('Identificador de empresa inválido.');
 const result=await api('/api/field?org='+encodeURIComponent(org));
 if(!result.ok)throw Error(result.message??'No se pudo descargar la lista.');
 const next=validateSnapshot(result.snapshot),previous=vault.state.snapshot;
 if(previous&&vault.state.drafts.length&&(previous.actor_id!==next.actor_id||previous.organization_id!==next.organization_id))throw Error('Los borradores pertenecen a otra cuenta o empresa. Confírmalos con su cuenta original antes de cambiar.');
 await persist({...vault.state,snapshot:next});say('Lista actualizada desde el servidor. Los borradores anteriores se conservan.');
});});
$('lock').addEventListener('click',()=>{if(!busy)lock();});
$('forget').addEventListener('click',()=>run(async()=>{
 if(!window.confirm('Se eliminarán todos los borradores locales, incluso los de envío incierto. Esto NO anula operaciones del servidor. ¿Continuar?'))return;
 await eraseVault(vault);lock();say('Espacio local eliminado de este navegador.');
}));
const updateNetwork=()=>{$('network').textContent=navigator.onLine?'Conexión disponible':'Sin conexión';};
addEventListener('online',updateNetwork);addEventListener('offline',updateNetwork);updateNetwork();
for(const event of ['pointerdown','keydown'])addEventListener(event,()=>{lastActivity=Date.now();},{passive:true});
setInterval(()=>{if(vault&&!busy&&Date.now()-lastActivity>5*60*1000)lock();},15000);
addEventListener('pagehide',()=>{if(vault)lock();});
addEventListener('pageshow',e=>{if(e.persisted)lock();});
addEventListener('storage',e=>{if(e.key==='agro-field-vault-v1'&&vault&&!busy)lock();});
if('serviceWorker' in navigator)navigator.serviceWorker.register('/field/sw.js',{scope:'/field/'}).catch(()=>say('No se pudo preparar el modo sin conexión. Revisa HTTPS y el navegador.'));
