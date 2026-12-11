import {isUuid,validateDispatchContext,validateDispatchAgainstQueue,recordFieldReceipt} from './vault.js';
import {badge,createLoadIndicator,attachFieldFilter,networkAction,mayEditDraft,loadSummary} from './field-ui.js';
const el=(tag,text)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;return n;};
const short=id=>id.slice(0,8);
const select=(rows,label,placeholder='Seleccionar')=>{
 const s=el('select'),o=el('option',placeholder);o.value='';s.append(o);s.required=true;
 for(const row of rows){const o=el('option',label(row));o.value=row.id;s.append(o);}
 return s;
};
function field(form,label,node){const l=el('label',label);l.append(node);form.append(l);return node;}
function input(mode='decimal'){const n=el('input');n.inputMode=mode;n.required=true;n.maxLength=16;n.autocomplete='off';return n;}
const units={bag:'bultos',crate:'canastillas',unit:'unidades',kg:'kg',tonne:'toneladas'};
export function renderCommercial({getVault,persist,api,run,say,renderState,refresh}){
 const vault=getVault(),host=document.getElementById('commercial');
 host.replaceChildren();if(!vault)return;
 const state=vault.state,s=state.snapshot,c=state.dispatch_context,queue=state.dispatch_drafts??[],prior=renderState?.take('commercial'),editing=prior?.editing?queue.find(d=>d.req===prior.editing&&mayEditDraft(d.status)):null;
 const btn=(label,fn)=>{const b=el('button',label);b.type='button';b.addEventListener('click',()=>run(fn));return b;};
 const update=(req,replacement)=>{const current=getVault().state;return {...current,dispatch_drafts:(current.dispatch_drafts??[]).flatMap(x=>x.req===req?(replacement?[replacement]:[]):[x])};};
 const call=async(d,action)=>{
  const current=getVault();if(!current||!navigator.onLine)throw Error('Necesitas conexión y la cuenta original.');
  const snapshot=current.state.snapshot;
  const result=await api('/api/field',{action,org:snapshot.organization_id,actor:snapshot.actor_id,req:d.req,payload:d.payload});
  if(getVault()!==current)throw Error('Espacio local bloqueado.');
  return result;
 };
 const confirm=async(d,result)=>{
  if(result.ok&&result.status==='committed'&&isUuid(result.id)){
   await persist(recordFieldReceipt(getVault().state,'dispatch',d.req,result.id));say('Despacho reservado por el servidor: '+result.id+'. Consulta el ERP antes de confirmar salida.');return true;
  }
  return false;
 };
 host.append(el('h3','Preparar despachos sin conexión'));
 host.append(el('p','Los borradores no reservan existencias ni crean ventas hasta que el servidor los confirma. El catálogo cifrado incluye nombres operativos, placas, destinos frecuentes y saldos, pero no números de identificación, teléfonos ni direcciones de contacto.'));
 if(s)host.append(networkAction(btn('Descargar catálogo comercial',async()=>{
  if(!navigator.onLine)throw Error('Necesitas conexión para actualizar el catálogo.');
  if(!window.confirm('Actualizar el catálogo puede descartar una preparación comercial que todavía no se guardó. Los borradores cifrados se conservan. ¿Continuar?'))return;
  const current=getVault(),snapshot=current.state.snapshot;
  const r=await api('/api/field?context=dispatch&org='+encodeURIComponent(snapshot.organization_id));
  if(!r.ok)throw Error(r.message??'No se confirmó el catálogo.');
  const next=validateDispatchContext(r.snapshot);
  if(current!==getVault()||next.actor_id!==snapshot.actor_id||next.organization_id!==snapshot.organization_id)throw Error('La cuenta o empresa cambió. No se guardó el catálogo.');
  await persist({...current.state,dispatch_context:next},()=>renderState?.drop('commercial'));
  say('Catálogo comercial descargado y cifrado. Los borradores previos se conservan.');
 })));else host.append(el('p','Descarga primero la lista de campo con tu empresa y cuenta.'));
 if(c){
  host.append(el('p','Catálogo descargado: '+new Date(c.captured_at).toLocaleString('es-CO')+' · '+c.lots.length+' lotes · '+c.sales.length+' partidas de pedido.'));if(Date.now()-Date.parse(c.captured_at)>86400000)host.append(el('p','Catálogo con más de 24 horas. Los saldos pueden haber cambiado; actualízalo cuando tengas conexión.'));
  if(queue.some(d=>d.status!=='draft'))host.append(el('p','Concilia los envíos inciertos y conflictos antes de preparar otra carga.'));else if(queue.length<10||editing){
   const form=el('form');form.id='field-commercial-editor';
   if(editing)form.append(el('h3','Editar borrador '+short(editing.req)),el('p','Se conservará su solicitud original. Verifica nuevamente todos los datos antes de guardar.'));
   if(editing){const cancel=el('button','Cancelar edición');cancel.type='button';cancel.className='secondary';cancel.addEventListener('click',()=>{if(window.confirm('¿Descartar los cambios sin guardar? El borrador cifrado original se conserva.')){renderState?.drop('commercial');refresh();}});form.append(cancel);}
   const branch=field(form,'Sucursal',select(c.branches,x=>x.name)),driver=field(form,'Conductor',select(c.drivers,x=>x.label)),vehicle=field(form,'Vehículo',select(c.vehicles,x=>x.label+' · '+x.capacity_kg+' kg')),dest=field(form,'Destino frecuente',select(c.destinations,x=>x.label));
   const day=el('input');day.type='date';day.required=true;day.min=c.today;day.max=new Date(Date.parse(c.today+'T00:00:00Z')+90*86400000).toISOString().slice(0,10);day.value=c.today;field(form,'Fecha programada',day);
   const mode=select([{id:'existing'},...(c.can_trade?[{id:'new'}]:[])],x=>x.id==='new'?'Crear pedido y reservar':'Pedido existente');mode.value='existing';field(form,'Origen comercial',mode);
   const pricing=select([{id:'fixed'},{id:'open'}],x=>x.id==='fixed'?'Precio fijo pactado':'Precio por liquidar');pricing.value='fixed';field(form,'Negociación de pedido nuevo',pricing);
   const loads=el('div');loads.className='field-records';
   const indicator=createLoadIndicator();form.append(indicator.box,loads);
   const rows=[];
   let addButton,remove;
   const updateButtons=()=>{if(addButton)addButton.disabled=rows.length>=10;if(remove)remove.disabled=rows.length<=1;};
   const updateCapacity=()=>indicator.update(rows.map(r=>r.kg.value),c.vehicles.find(v=>v.id===vehicle.value)?.capacity_kg);
   function choices(row){
    const old=row.lot.value,options=select(c.lots.filter(l=>l.branch_id===branch.value&&(!l.review_due_on||l.review_due_on>=day.value)),l=>l.product_name+' · '+l.presentation_name+' · '+l.lot_code+' · '+l.available_qty+' '+units[l.unit]);
    row.lot.replaceChildren(...options.children);row.lot.value=old;
    const l=c.lots.find(l=>l.id===row.lot.value),d=c.destinations.find(x=>x.id===dest.value),previous=row.sale.value;
    const sales=select(c.sales.filter(s=>l&&d&&s.customer_id===d.customer_id&&s.product_id===l.product_id&&s.presentation_id===l.presentation_id),s=>'Pedido '+short(s.id)+' · saldo '+s.available_qty);
    row.sale.replaceChildren(...sales.children);row.sale.value=previous;
    row.sale.disabled=mode.value!=='existing';row.sale.parentNode.hidden=row.sale.disabled;
    row.price.disabled=mode.value!=='new'||pricing.value!=='fixed';row.price.parentNode.hidden=row.price.disabled;
    row.qty.parentNode.firstChild.textContent='Cantidad ('+(l?units[l.unit]:'presentación')+')';
    row.info.textContent=l?'Saldo local: '+l.available_qty+' '+units[l.unit]+' · '+l.available_kg+' kg.':'Selecciona un lote.';
    updateCapacity();
   }
   function add(){
    if(rows.length>=10)return;
    const article=el('article'),heading=el('h3','Carga '+(rows.length+1));article.className='field-load-card';article.append(heading);
    const lot=field(article,'Lote',select([],x=>x.id)),sale=field(article,'Partida de pedido',select([],x=>x.id)),qty=field(article,'Cantidad',input()),kg=field(article,'Peso real (kg)',input()),price=field(article,'Precio por presentación',input()),info=el('p');
    article.append(info);const row={article,lot,sale,qty,kg,price,info};rows.push(row);loads.append(article);
    lot.addEventListener('change',()=>{sale.value='';qty.value='';kg.value='';price.value='';choices(row);});
    qty.addEventListener('input',()=>{const l=c.lots.find(x=>x.id===lot.value);if(l?.unit==='kg')kg.value=qty.value;else if(l?.unit==='tonne'&&/^\d{1,9}(\.\d{1,3})?$/.test(qty.value))kg.value=String(Math.round(Number(qty.value)*1000));updateCapacity();});
    kg.addEventListener('input',updateCapacity);
    choices(row);updateButtons();
   }
   add();vehicle.addEventListener('change',updateCapacity);const actions=el('div');actions.className='actions';
   addButton=el('button','Agregar carga');addButton.type='button';addButton.addEventListener('click',add);
   remove=el('button','Quitar última carga');remove.type='button';remove.className='secondary';remove.addEventListener('click',()=>{if(rows.length>1){const last=rows[rows.length-1];if([last.lot,last.sale,last.qty,last.kg,last.price].some(control=>control.value)&&!window.confirm('¿Quitar la última carga y sus datos sin guardar?'))return;rows.pop().article.remove();updateCapacity();updateButtons();}});actions.append(addButton,remove);form.append(actions);updateButtons();
   for(const control of [branch,dest,day,mode,pricing])control.addEventListener('change',()=>{pricing.disabled=mode.value!=='new';pricing.parentNode.hidden=pricing.disabled;for(const row of rows)choices(row);});
   if(prior&&(!prior.editing||editing)&&prior.captured_at===c.captured_at&&prior.organization_id===c.organization_id&&prior.actor_id===c.actor_id){
    branch.value=prior.branch;driver.value=prior.driver;vehicle.value=prior.vehicle;dest.value=prior.dest;day.value=prior.day;mode.value=prior.mode;pricing.value=prior.pricing;
    while(rows.length<Math.min(10,prior.rows.length))add();
    for(let i=0;i<rows.length;i++){const saved=prior.rows[i],row=rows[i];if(!saved)continue;choices(row);row.lot.value=saved.lot;choices(row);row.sale.value=saved.sale;row.qty.value=saved.qty;row.kg.value=saved.kg;row.price.value=saved.price;}
   }
   pricing.disabled=mode.value!=='new';pricing.parentNode.hidden=pricing.disabled;updateCapacity();
   renderState?.capture('commercial',()=>({editing:editing?.req,captured_at:c.captured_at,organization_id:c.organization_id,actor_id:c.actor_id,branch:branch.value,driver:driver.value,vehicle:vehicle.value,dest:dest.value,day:day.value,mode:mode.value,pricing:pricing.value,rows:rows.map(r=>({lot:r.lot.value,sale:r.sale.value,qty:r.qty.value,kg:r.kg.value,price:r.price.value}))}));
   const check=el('input');check.type='checkbox';check.required=true;const attest=el('label','Confirmo las cargas y los precios pactados, si aplica.');attest.prepend(check);form.append(attest,el('button',editing?'Guardar cambios del borrador':'Guardar borrador cifrado'));
   form.addEventListener('submit',event=>{event.preventDefault();run(async()=>{
    const current=getVault();if(current!==vault)throw Error('Espacio local bloqueado.');
    const d=c.drivers.find(x=>x.id===driver.value),v=c.vehicles.find(x=>x.id===vehicle.value),destination=c.destinations.find(x=>x.id===dest.value);
    if(!d||!v||!destination)throw Error('Selecciona los recursos y destino.');
    const payload=validateDispatchAgainstQueue({branch_id:branch.value,driver_id:d.id,driver_revision:d.revision,party_revision:d.party_revision,vehicle_id:v.id,vehicle_revision:v.revision,destination_id:destination.id,destination_revision:destination.revision,scheduled_date:day.value,mode:mode.value,pricing:mode.value==='new'?pricing.value:null,items:rows.map(r=>({lot_id:r.lot.value,quantity:r.qty.value.trim(),weight_kg:r.kg.value.trim(),...(mode.value==='existing'?{sale_line_id:r.sale.value}:{unit_price:pricing.value==='fixed'?r.price.value.trim():null})}))},c,(current.state.dispatch_drafts??[]).filter(x=>x.req!==editing?.req));
    const drafts=current.state.dispatch_drafts??[];
    if(editing&&!drafts.some(x=>x.req===editing.req&&mayEditDraft(x.status)))throw Error('El borrador ya no se puede editar.');
    if(!editing&&drafts.length>=10)throw Error('Límite de diez borradores.');
    const next=editing?drafts.map(x=>x.req===editing.req?{...x,payload}:x):[...drafts,{req:crypto.randomUUID(),status:'draft',payload}];
    await persist({...current.state,dispatch_drafts:next},()=>renderState?.drop('commercial'));
    say('Borrador comercial cifrado guardado. Aún no existe el despacho en el ERP.');
   });});
   host.append(form);
  }else host.append(el('p','Límite de diez despachos pendientes alcanzado.'));
 }
 host.append(el('h3','Despachos pendientes'));
 const queueHost=el('div');queueHost.className='field-records';host.append(queueHost);const records=[];
 for(const d of queue){
  const article=el('article'),p=d.payload;article.className='field-dispatch-record';
  article.append(badge(d.status),el('h3','Solicitud '+short(d.req)+' · '+p.scheduled_date),el('p',p.mode==='existing'?'Pedido existente':p.pricing==='fixed'?'Pedido nuevo con precio fijo':'Pedido nuevo por liquidar'),el('p','Destino '+short(p.destination_id)+' · conductor '+short(p.driver_id)+' · vehículo '+short(p.vehicle_id)),el('p',p.items.length+' cargas · '+(loadSummary(p.items.map(x=>x.weight_kg),'999999999')?.weight.toLocaleString('es-CO')??'—')+' kg'),el('p',d.status==='draft'?'Pendiente de envío':d.status==='attempted'?'Envío anterior sin confirmación':'Conflicto: revisar los datos en el ERP.'));
  for(const line of p.items)article.append(el('p','Lote '+short(line.lot_id)+' · '+line.quantity+' · '+line.weight_kg+' kg'+(line.unit_price?' · precio unitario '+line.unit_price:'')));
  article.append(networkAction(btn('Consultar confirmación',async()=>{const r=await call(d,'dispatch_receipt');if(await confirm(d,r))return;say(r.ok&&r.status==='unknown'?'El servidor aún no confirma la solicitud.':r.message??'No se pudo verificar.');})));
  if(d.status!=='conflict')article.append(networkAction(btn(d.status==='draft'?'Confirmar reserva en servidor':'Reintentar misma solicitud',async()=>{
   if(!navigator.onLine)throw Error('Necesitas conexión.');
   if(!window.confirm('¿Confirmar esta reserva y, si corresponde, crear el pedido? El servidor verificará existencias, agenda y permisos actuales. Si se confirma, será necesario descargar nuevamente el catálogo y se descartará la preparación comercial aún no guardada.'))return;
   if(d.status==='attempted'){const prior=await call(d,'dispatch_receipt');if(await confirm(d,prior))return;if(!prior.ok||prior.status!=='unknown')throw Error(prior.message??'No se confirmó el estado previo.');}
   await persist(update(d.req,{...d,status:'attempted'}));
   if(getVault()!==vault)throw Error('Espacio local bloqueado.');
   const r=await call(d,'dispatch_submit');
   if(await confirm(d,r))return;
   if(r.code==='conflict')await persist(update(d.req,{...d,status:'conflict'}));
   say(r.message??'Resultado no confirmado. Conserva el borrador.');
  })));
  if(mayEditDraft(d.status)&&c&&queue.every(x=>mayEditDraft(x.status)))article.append(btn('Editar borrador',async()=>{if(!window.confirm('¿Abrir esta solicitud para editarla? Se descartará únicamente la preparación comercial que todavía no hayas guardado.'))return;renderState?.drop('commercial');renderState?.capture('commercial',()=>({editing:d.req,captured_at:c.captured_at,organization_id:c.organization_id,actor_id:c.actor_id,branch:p.branch_id,driver:p.driver_id,vehicle:p.vehicle_id,dest:p.destination_id,day:p.scheduled_date,mode:p.mode,pricing:p.pricing??'fixed',rows:p.items.map(x=>({lot:x.lot_id,sale:x.sale_line_id??'',qty:x.quantity,kg:x.weight_kg,price:x.unit_price??''}))}));refresh();document.getElementById('field-commercial-editor')?.scrollIntoView({block:'start'});}));
  if(d.status==='draft')article.append(btn('Descartar borrador',async()=>{if(window.confirm('¿Eliminar el borrador que todavía no se ha enviado?')){await persist(update(d.req,null));say('Borrador descartado.');}}));
  if(d.status==='conflict')article.append(networkAction(btn('Descartar conflicto revisado',async()=>{const r=await call(d,'dispatch_receipt');if(await confirm(d,r))return;if(!r.ok||r.status!=='unknown')throw Error(r.message??'No se pudo verificar la solicitud.');if(window.confirm('Confirma que revisaste el ERP y no existe el despacho. Solo se descarta el borrador local. Actualiza el catálogo y prepara uno nuevo si corresponde.')){await persist(update(d.req,null));say('Conflicto descartado localmente.');}})));
  queueHost.append(article);records.push({node:article,status:d.status,search:[d.req,p.scheduled_date,p.destination_id,p.driver_id,p.vehicle_id,...p.items.map(item=>item.lot_id)].join(' ')});
 }
 attachFieldFilter(queueHost,records,'despachos pendientes',true);
 if(!queue.length)queueHost.append(el('p','No hay despachos pendientes.'));
}
