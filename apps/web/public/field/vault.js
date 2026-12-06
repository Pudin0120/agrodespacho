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
function validateState(s){
 if(!s||s.version!==1||!Array.isArray(s.drafts)||s.drafts.length>200)throw Error('Espacio local incompatible.');
 const snapshot=s.snapshot===null?null:validateSnapshot(s.snapshot),seen=new Set();
 const drafts=s.drafts.map(d=>{
  if(!snapshot||!isUuid(d.req)||!isUuid(d.item_id)||!isUuid(d.dispatch_id)||seen.has(d.item_id)||!['draft','attempted','conflict'].includes(d.status)||!['bag','crate','unit','kg','tonne'].includes(d.unit))throw Error('Borrador local inválido.');
  validateParts(d,[d.accepted_qty,d.rejected_qty,d.missing_qty]);seen.add(d.item_id);
  return {req:d.req,item_id:d.item_id,dispatch_id:d.dispatch_id,quantity:d.quantity,unit:d.unit,accepted_qty:d.accepted_qty,rejected_qty:d.rejected_qty,missing_qty:d.missing_qty,status:d.status};
 });
 return {version:1,snapshot,drafts};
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
  await beforeSave(state);
  const raw=await seal(vault.key,vault.salt,state);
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
