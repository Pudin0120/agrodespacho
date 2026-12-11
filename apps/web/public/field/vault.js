// Encrypted local-only data. No auth tokens or receiver names are persisted.
const KEY='agro-field-vault-v1';
const encoder=new TextEncoder(),decoder=new TextDecoder();
const AAD=encoder.encode('agrodespacho-field-v1');
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid=v=>typeof v==='string'&&uuid.test(v);
const b64=bytes=>btoa(Array.from(new Uint8Array(bytes),b=>String.fromCharCode(b)).join(''));
const un64=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
export function milli(v){
 if(typeof v!=='string'||!/^[0-9]{1,9}(\.[0-9]{1,3})?$/.test(v))throw Error('Cantidad inválida.');
 const [a,b='']=v.split('.');
 return Number(a)*1000+Number(b.padEnd(3,'0'));
}
export function validateParts(item,parts){
 const values=parts.map(milli);
 if(['bag','crate','unit'].includes(item.unit)&&values.some(v=>v%1000!==0))throw Error('Esta presentación requiere unidades enteras.');
 if(values.reduce((a,b)=>a+b,0)!==milli(item.quantity))throw Error('Aceptado + rechazado + faltante debe coincidir con la cantidad despachada.');
}
export function validateSnapshot(s){
 if(!s||s.version!==1||!isUuid(s.organization_id)||!isUuid(s.actor_id)||!Number.isFinite(Date.parse(s.captured_at))||!Array.isArray(s.items)||s.items.length>200)throw Error('Lista del servidor inválida.');
 const seen=new Set();
 for(const i of s.items){
  if(!isUuid(i.item_id)||!isUuid(i.dispatch_id)||seen.has(i.item_id)||!['bag','crate','unit','kg','tonne'].includes(i.unit)||milli(i.quantity)<=0||!Number.isInteger(i.stop_number)||i.stop_number<1||!/^\d{4}-\d{2}-\d{2}$/.test(i.scheduled_date))throw Error('Registro del servidor inválido.');
  seen.add(i.item_id);
 }
 // Rebuild an allowlisted projection; never persist additional server fields.
 return {version:1,organization_id:s.organization_id,actor_id:s.actor_id,captured_at:s.captured_at,items:s.items.map(i=>({item_id:i.item_id,dispatch_id:i.dispatch_id,quantity:i.quantity,unit:i.unit,scheduled_date:i.scheduled_date,stop_number:i.stop_number}))};
}

const dateString=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T00:00:00Z'))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v;
const revision=v=>typeof v==='string'&&/^[1-9][0-9]{0,18}$/.test(v);
const label=v=>typeof v==='string'&&v.length>0&&v.length<=300&&!/[\x00-\x1f\x7f]/.test(v);
const units=new Set(['bag','crate','unit','kg','tonne']);
const must=(condition)=>{if(!condition)throw Error('Datos comerciales locales inválidos.');};
export function validateDispatchContext(c){
 must(c&&c.version===1&&isUuid(c.organization_id)&&isUuid(c.actor_id)&&Number.isFinite(Date.parse(c.captured_at))&&dateString(c.today)&&typeof c.can_trade==='boolean');
 const project=(rows,max,fn)=>{
  must(Array.isArray(rows)&&rows.length<=max);const ids=new Set();
  return rows.map(x=>{must(x&&isUuid(x.id)&&!ids.has(x.id));ids.add(x.id);return fn(x);});
 };
 const branches=project(c.branches,100,x=>{must(label(x.name));return {id:x.id,name:x.name};});
 const drivers=project(c.drivers,200,x=>{must(label(x.label)&&revision(x.revision)&&revision(x.party_revision)&&dateString(x.license_expires_on));return {id:x.id,label:x.label,revision:x.revision,party_revision:x.party_revision,license_expires_on:x.license_expires_on};});
 const vehicles=project(c.vehicles,200,x=>{must(label(x.label)&&revision(x.revision)&&milli(x.capacity_kg)>0);return {id:x.id,label:x.label,revision:x.revision,capacity_kg:x.capacity_kg};});
 const destinations=project(c.destinations,200,x=>{must(label(x.label)&&revision(x.revision)&&isUuid(x.customer_id));return {id:x.id,label:x.label,revision:x.revision,customer_id:x.customer_id};});
 const lots=project(c.lots,300,x=>{must(isUuid(x.branch_id)&&isUuid(x.product_id)&&isUuid(x.presentation_id)&&label(x.lot_code)&&label(x.product_name)&&label(x.presentation_name)&&units.has(x.unit)&&milli(x.available_qty)>0&&milli(x.available_kg)>0&&(x.review_due_on===null||dateString(x.review_due_on)));return {id:x.id,branch_id:x.branch_id,product_id:x.product_id,presentation_id:x.presentation_id,lot_code:x.lot_code,product_name:x.product_name,presentation_name:x.presentation_name,unit:x.unit,available_qty:x.available_qty,available_kg:x.available_kg,review_due_on:x.review_due_on};});
 const sales=project(c.sales,200,x=>{must(isUuid(x.customer_id)&&isUuid(x.product_id)&&isUuid(x.presentation_id)&&milli(x.available_qty)>0);return {id:x.id,customer_id:x.customer_id,product_id:x.product_id,presentation_id:x.presentation_id,available_qty:x.available_qty};});
 return {version:1,organization_id:c.organization_id,actor_id:c.actor_id,captured_at:c.captured_at,today:c.today,can_trade:c.can_trade,branches,drivers,vehicles,destinations,lots,sales};
}
export function validateDispatchPayload(p){
 must(p&&['branch_id','driver_id','vehicle_id','destination_id'].every(k=>isUuid(p[k]))&&['driver_revision','party_revision','vehicle_revision','destination_revision'].every(k=>revision(p[k]))&&dateString(p.scheduled_date)&&['existing','new'].includes(p.mode)&&Array.isArray(p.items)&&p.items.length>=1&&p.items.length<=10);
 must(p.mode==='new'?['fixed','open'].includes(p.pricing):p.pricing===null);
 const items=p.items.map(x=>{
  must(x&&isUuid(x.lot_id)&&milli(x.quantity)>0&&milli(x.weight_kg)>0);
  const base={lot_id:x.lot_id,quantity:x.quantity,weight_kg:x.weight_kg};
  if(p.mode==='existing'){must(isUuid(x.sale_line_id));return {...base,sale_line_id:x.sale_line_id};}
  must(p.pricing==='open'?x.unit_price===null:typeof x.unit_price==='string'&&/^[0-9]{1,12}(\.[0-9]{1,2})?$/.test(x.unit_price)&&Number(x.unit_price)>0);
  return {...base,unit_price:x.unit_price};
 });
 return {branch_id:p.branch_id,driver_id:p.driver_id,driver_revision:p.driver_revision,party_revision:p.party_revision,vehicle_id:p.vehicle_id,vehicle_revision:p.vehicle_revision,destination_id:p.destination_id,destination_revision:p.destination_revision,scheduled_date:p.scheduled_date,mode:p.mode,pricing:p.pricing,items};
}
export function validateDispatchAgainstContext(raw,c){
 const p=validateDispatchPayload(raw);
 const d=c.drivers.find(x=>x.id===p.driver_id),v=c.vehicles.find(x=>x.id===p.vehicle_id),dest=c.destinations.find(x=>x.id===p.destination_id);
 if(!c.branches.some(x=>x.id===p.branch_id)||!d||!v||!dest||d.revision!==p.driver_revision||d.party_revision!==p.party_revision||v.revision!==p.vehicle_revision||dest.revision!==p.destination_revision)throw Error('Actualiza los catálogos del despacho.');
 if(p.scheduled_date<c.today||Date.parse(p.scheduled_date+'T00:00:00Z')>Date.parse(c.today+'T00:00:00Z')+90*86400000||d.license_expires_on<p.scheduled_date)throw Error('Fecha o vigencia del conductor no válida.');
 if(p.mode==='new'&&!c.can_trade)throw Error('La cuenta solo puede utilizar pedidos existentes.');
 const totals=new Map(),sales=new Map(),assignments=new Set();let kg=0;
 for(const x of p.items){
  const l=c.lots.find(l=>l.id===x.lot_id),q=milli(x.quantity),w=milli(x.weight_kg);
  if(!l||l.branch_id!==p.branch_id||l.review_due_on&&l.review_due_on<p.scheduled_date)throw Error('Lote no disponible para la fecha y sucursal.');
  if((['bag','crate','unit'].includes(l.unit)&&q%1000!==0)||(l.unit==='kg'&&q!==w)||(l.unit==='tonne'&&q*1000!==w))throw Error('Cantidad y peso incompatibles.');
  const old=totals.get(l.id)??[0,0],next=[old[0]+q,old[1]+w];totals.set(l.id,next);kg+=w;
  if(next[0]>milli(l.available_qty)||next[1]>milli(l.available_kg)||(next[0]===milli(l.available_qty))!==(next[1]===milli(l.available_kg)))throw Error('La carga supera el saldo local o deja un remanente incompatible.');
  if(p.mode==='existing'){
   const s=c.sales.find(s=>s.id===x.sale_line_id);
   if(!s||s.customer_id!==dest.customer_id||s.product_id!==l.product_id||s.presentation_id!==l.presentation_id)throw Error('Pedido incompatible con el destino o lote.');
   const key=JSON.stringify([s.id,l.id]);if(assignments.has(key))throw Error('La misma partida y lote se repiten. Consolida las cargas antes de guardar.');assignments.add(key);
   const total=(sales.get(s.id)??0)+q;sales.set(s.id,total);
   if(total>milli(s.available_qty))throw Error('La cantidad supera el saldo del pedido.');
  }
 }
 if(kg>milli(v.capacity_kg))throw Error('La carga supera la capacidad local del vehículo.');
 return p;
}

// Local pending cargo is a planning hold, not a server reservation.
export function validateDispatchAgainstQueue(raw,c,queue){
 const p=validateDispatchAgainstContext(raw,c),lots=new Map(),sales=new Map();
 for(const d of [...queue,{payload:p}]){
  for(const x of d.payload.items){
   const q=milli(x.quantity),w=milli(x.weight_kg),old=lots.get(x.lot_id)??[0,0];
   lots.set(x.lot_id,[old[0]+q,old[1]+w]);
   if(x.sale_line_id)sales.set(x.sale_line_id,(sales.get(x.sale_line_id)??0)+q);
  }
 }
 for(const x of p.items){
  const l=c.lots.find(z=>z.id===x.lot_id),[q,w]=lots.get(x.lot_id);
  if(q>milli(l.available_qty)||w>milli(l.available_kg)||(q===milli(l.available_qty))!==(w===milli(l.available_kg)))throw Error('La carga y los borradores pendientes superan el saldo local o dejan un remanente incompatible.');
  if(x.sale_line_id&&sales.get(x.sale_line_id)>milli(c.sales.find(z=>z.id===x.sale_line_id).available_qty))throw Error('Los borradores pendientes superan el saldo del pedido.');
 }
 return p;
}
export function recordFieldReceipt(state,kind,req,id,confirmedAt=new Date().toISOString()){
 if(!state.snapshot||!['delivery','dispatch','photo'].includes(kind)||!isUuid(req)||!isUuid(id)||!Number.isFinite(Date.parse(confirmedAt)))throw Error('Confirmación inválida.');
 const history=state.receipts??[],previous=history.find(x=>x.req===req);
 if(previous&&(previous.id!==id||previous.kind!==kind))throw Error('La confirmación no coincide con el historial local.');
 const next=previous?history:[{req,id,kind,confirmed_at:confirmedAt},...history].slice(0,100);
 if(kind==='delivery'){
  const draft=state.drafts.find(d=>d.req===req);
  return {...state,receipts:next,drafts:state.drafts.filter(d=>d.req!==req),snapshot:{...state.snapshot,items:state.snapshot.items.filter(i=>i.item_id!==draft?.item_id)}};
 }
 if(kind==='dispatch')return {...state,receipts:next,dispatch_drafts:(state.dispatch_drafts??[]).filter(d=>d.req!==req),dispatch_context:null};
 return {...state,receipts:next};
}

function validateState(s){
 if(!s||s.version!==1||!Array.isArray(s.drafts)||s.drafts.length>200)throw Error('Espacio local incompatible.');
 const snapshot=s.snapshot===null?null:validateSnapshot(s.snapshot),seen=new Set();
 const drafts=s.drafts.map(d=>{
  if(!snapshot||!isUuid(d.req)||!isUuid(d.item_id)||!isUuid(d.dispatch_id)||seen.has(d.item_id)||!['draft','attempted','conflict'].includes(d.status)||!['bag','crate','unit','kg','tonne'].includes(d.unit))throw Error('Borrador local inválido.');
  validateParts(d,[d.accepted_qty,d.rejected_qty,d.missing_qty]);seen.add(d.item_id);
  return {req:d.req,item_id:d.item_id,dispatch_id:d.dispatch_id,quantity:d.quantity,unit:d.unit,accepted_qty:d.accepted_qty,rejected_qty:d.rejected_qty,missing_qty:d.missing_qty,status:d.status};
 });
 const dispatch_context=s.dispatch_context==null?null:validateDispatchContext(s.dispatch_context);
 if(dispatch_context)must(snapshot&&dispatch_context.organization_id===snapshot.organization_id&&dispatch_context.actor_id===snapshot.actor_id);
 const queue=s.dispatch_drafts??[];must(Array.isArray(queue)&&queue.length<=10);
 const reqs=new Set();
 const dispatch_drafts=queue.map(d=>{must(snapshot&&d&&isUuid(d.req)&&!reqs.has(d.req)&&['draft','attempted','conflict'].includes(d.status));reqs.add(d.req);return {req:d.req,status:d.status,payload:validateDispatchPayload(d.payload)};});
 const receipts=s.receipts??[];must(Array.isArray(receipts)&&receipts.length<=100&&(!receipts.length||snapshot));
 const receiptKeys=new Set();
 const history=receipts.map(r=>{must(r&&isUuid(r.req)&&isUuid(r.id)&&['delivery','dispatch','photo'].includes(r.kind)&&Number.isFinite(Date.parse(r.confirmed_at))&&!receiptKeys.has(r.req));receiptKeys.add(r.req);return {req:r.req,id:r.id,kind:r.kind,confirmed_at:r.confirmed_at};});
 return {version:1,snapshot,drafts,dispatch_context,dispatch_drafts,receipts:history};
}
async function derive(phrase,salt){
 const material=await crypto.subtle.importKey('raw',encoder.encode(phrase),'PBKDF2',false,['deriveKey']);
 return crypto.subtle.deriveKey({name:'PBKDF2',salt,iterations:600000,hash:'SHA-256'},material,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
}
async function seal(key,salt,state){
 const iv=crypto.getRandomValues(new Uint8Array(12));
 const ciphertext=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:AAD},key,encoder.encode(JSON.stringify(validateState(state))));
 return JSON.stringify({version:1,salt:b64(salt),iv:b64(iv),ciphertext:b64(ciphertext)});
}
export async function openVault(phrase){
 if(!window.isSecureContext||!crypto.subtle||!navigator.locks)throw Error('Este navegador no ofrece las funciones de seguridad necesarias. Usa HTTPS y un navegador compatible.');
 if(phrase.length<12||phrase.length>200)throw Error('Usa una frase de acceso de 12 a 200 caracteres.');
 return navigator.locks.request(KEY,async()=>{
  let raw=localStorage.getItem(KEY);
  if(raw){
   try{
    const envelope=JSON.parse(raw);
    if(envelope.version!==1||raw.length>1000000)throw Error();
    const salt=un64(envelope.salt),iv=un64(envelope.iv);
    if(salt.length!==16||iv.length!==12)throw Error();
    const key=await derive(phrase,salt);
    const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv,additionalData:AAD},key,un64(envelope.ciphertext));
    return {key,salt,raw,state:validateState(JSON.parse(decoder.decode(plain)))};
   }catch{throw Error('Frase incorrecta o espacio local dañado. No se modificaron los datos.');}
  }
  const salt=crypto.getRandomValues(new Uint8Array(16)),key=await derive(phrase,salt),state={version:1,snapshot:null,drafts:[]};
  raw=await seal(key,salt,state);localStorage.setItem(KEY,raw);return {key,salt,raw,state};
 });
}
export async function saveVault(vault,next,beforeSave=async()=>{}){
 return navigator.locks.request(KEY,async()=>{
  if(localStorage.getItem(KEY)!==vault.raw)throw Error('El espacio cambió en otra pestaña. Bloquea y vuelve a abrir.');
  const state=validateState(next);
  const old=vault.state.snapshot;
  const nextScope=state.snapshot;
  const scopeChanged=old&&(!nextScope||old.actor_id!==nextScope.actor_id||old.organization_id!==nextScope.organization_id);
  // Pending operations belong to the original scope even if a caller omits them from the replacement.
  if(scopeChanged&&(vault.state.drafts.length||(vault.state.dispatch_drafts??[]).length||state.drafts.length||state.dispatch_drafts.length||state.receipts.length))throw Error('No se pueden trasladar ni perder borradores o confirmaciones al cambiar a otra cuenta.');
  await beforeSave(state);
  const raw=await seal(vault.key,vault.salt,state);
  if(raw.length>1000000)throw Error('El catálogo y los borradores superan el límite del espacio cifrado. Conserva los datos anteriores.');
  localStorage.setItem(KEY,raw);vault.raw=raw;vault.state=state;
 });
}
export async function eraseVault(vault,beforeErase=async()=>{}){
 return navigator.locks.request(KEY,async()=>{
  if(localStorage.getItem(KEY)!==vault.raw)throw Error('El espacio cambió en otra pestaña.');
  await beforeErase();
  localStorage.removeItem(KEY);
 });
}
