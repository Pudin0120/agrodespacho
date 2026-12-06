// Protected offline photos: encrypted records only, no tokens, filenames or EXIF.
import {isUuid} from './vault.js';
const DB='agro-field-photos-v1',STORE='encrypted',LOCK='agro-field-vault-v1';
const LIMIT=1024*1024,MAX=10;
const encoder=new TextEncoder(),decoder=new TextDecoder();
const categories=new Set(['dispatch_photo','delivery_proof']);
const hex=b=>Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,'0')).join('');
const aad=id=>encoder.encode('agrodespacho-field-photo-v1:'+id);
export const photoHash=async bytes=>hex(await crypto.subtle.digest('SHA-256',bytes));
function validate(meta){
 if(!meta||!isUuid(meta.req)||!isUuid(meta.organization_id)||!isUuid(meta.actor_id)||!isUuid(meta.dispatch_id)||!categories.has(meta.category)||!['draft','attempted'].includes(meta.status)||!/^\d{4}-\d{2}-\d{2}$/.test(meta.captured_on)||!Number.isInteger(meta.size)||meta.size<4||meta.size>LIMIT||!/^[0-9a-f]{64}$/.test(meta.sha256))throw Error('Registro fotográfico inválido.');
 return {req:meta.req,organization_id:meta.organization_id,actor_id:meta.actor_id,dispatch_id:meta.dispatch_id,category:meta.category,status:meta.status,captured_on:meta.captured_on,size:meta.size,sha256:meta.sha256};
}
export async function sealPhoto(key,meta,bytes){
 const m=validate(meta),data=new Uint8Array(bytes);
 if(data.length!==m.size||data[0]!==255||data[1]!==216||data[2]!==255||await photoHash(data)!==m.sha256)throw Error('La fotografía no coincide con su registro.');
 const header=encoder.encode(JSON.stringify(m)),plain=new Uint8Array(4+header.length+data.length);
 new DataView(plain.buffer).setUint32(0,header.length);plain.set(header,4);plain.set(data,4+header.length);
 const iv=crypto.getRandomValues(new Uint8Array(12)),ciphertext=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad(m.req)},key,plain);
 plain.fill(0);
 return {id:m.req,iv,ciphertext};
}
export async function openPhoto(key,record){
 if(!record||!isUuid(record.id)||!(record.iv instanceof Uint8Array)||record.iv.length!==12||!(record.ciphertext instanceof ArrayBuffer)||record.ciphertext.byteLength>LIMIT+4096)throw Error('Registro fotográfico dañado.');
 const plain=new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv:record.iv,additionalData:aad(record.id)},key,record.ciphertext));
 try{
  if(plain.length<5)throw Error();
  const n=new DataView(plain.buffer).getUint32(0);
  if(n<2||n>2048||4+n>=plain.length)throw Error();
  const meta=validate(JSON.parse(decoder.decode(plain.subarray(4,4+n)))),bytes=plain.slice(4+n);
  if(meta.req!==record.id||bytes.length!==meta.size||bytes[0]!==255||bytes[1]!==216||bytes[2]!==255||await photoHash(bytes)!==meta.sha256)throw Error();
  return {meta,bytes};
 }finally{plain.fill(0);}
}
function database(){
 return new Promise((resolve,reject)=>{
  if(!globalThis.indexedDB)return reject(Error('Este navegador no permite almacenar fotografías protegidas.'));
  const req=indexedDB.open(DB,1);
  req.onupgradeneeded=()=>{req.result.createObjectStore(STORE,{keyPath:'id'});};
  req.onsuccess=()=>resolve(req.result);
  req.onerror=()=>reject(Error('No se pudo abrir el almacenamiento fotográfico.'));
  req.onblocked=()=>reject(Error('Cierra otras pestañas de campo y vuelve a intentar.'));
 });
}
async function operation(mode,action){
 const db=await database();
 try{return await new Promise((resolve,reject)=>{
  const tx=db.transaction(STORE,mode),store=tx.objectStore(STORE);let value;
  tx.oncomplete=()=>resolve(value);tx.onabort=tx.onerror=()=>reject(Error('No se confirmó el almacenamiento fotográfico. Revisa el espacio disponible.'));
  const req=action(store);req.onsuccess=()=>{value=req.result;};
 });}finally{db.close();}
}
async function locked(vault,fn){
 return navigator.locks.request(LOCK,async()=>{
  if(localStorage.getItem(LOCK)!==vault.raw)throw Error('El espacio cambió en otra pestaña. Bloquea y abre de nuevo.');
  return fn();
 });
}
function scope(vault,m){
 const s=vault.state.snapshot;
 if(!s||s.organization_id!==m.organization_id||s.actor_id!==m.actor_id)throw Error('La fotografía pertenece a otra cuenta o empresa.');
}
export async function listPhotos(vault){
 return locked(vault,async()=>{
  const all=await operation('readonly',s=>s.getAll());
  if(all.length>MAX)throw Error('La cola fotográfica supera el límite.');
  const list=[];
  for(const record of all){
   const {meta,bytes}=await openPhoto(vault.key,record);
   try{scope(vault,meta);list.push(meta);}finally{bytes.fill(0);}
  }
  return list;
 });
}
export async function normalizePhoto(file){
 if(!(file instanceof Blob)||file.size<1||file.size>15*LIMIT||!['image/jpeg','image/png','image/webp'].includes(file.type))throw Error('Selecciona una imagen JPEG, PNG o WebP de hasta 15 MB.');
 let bitmap;
 try{
  bitmap=await createImageBitmap(file);
  if(bitmap.width<1||bitmap.height<1||bitmap.width*bitmap.height>32000000)throw Error('Resolución de imagen no admitida.');
  const factor=Math.min(1,1600/Math.max(bitmap.width,bitmap.height)),canvas=document.createElement('canvas');
  canvas.width=Math.max(1,Math.round(bitmap.width*factor));canvas.height=Math.max(1,Math.round(bitmap.height*factor));
  const ctx=canvas.getContext('2d',{alpha:false});
  if(!ctx)throw Error('No se pudo preparar la fotografía.');
  ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
  try{
   for(const quality of [0.85,0.7,0.55,0.4]){
    const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',quality));
    if(blob&&blob.type==='image/jpeg'&&blob.size<=LIMIT)return new Uint8Array(await blob.arrayBuffer());
   }
   throw Error('La fotografía comprimida supera 1 MB.');
  }finally{canvas.width=1;canvas.height=1;}
 }finally{bitmap?.close();}
}
export async function addPhoto(vault,dispatch,category,capturedOn,bytes){
 return locked(vault,async()=>{
  const s=vault.state.snapshot;
  if(!s||!s.items.some(i=>i.dispatch_id===dispatch)&&!vault.state.drafts.some(i=>i.dispatch_id===dispatch))throw Error('El despacho no pertenece a la lista local.');
  const count=await operation('readonly',store=>store.count());
  if(count>=MAX)throw Error('Hay diez fotografías pendientes. Sincroniza antes de capturar más.');
  const meta={req:crypto.randomUUID(),organization_id:s.organization_id,actor_id:s.actor_id,dispatch_id:dispatch,category,status:'draft',captured_on:capturedOn,size:bytes.length,sha256:await photoHash(bytes)};
  const sealed=await sealPhoto(vault.key,meta,bytes);
  await operation('readwrite',store=>store.add(sealed));return meta;
 });
}
export async function preparePhoto(vault,id){
 return locked(vault,async()=>{
  const record=await operation('readonly',s=>s.get(id));
  if(!record)throw Error('La fotografía ya no está en la cola.');
  const opened=await openPhoto(vault.key,record);
  try{
   scope(vault,opened.meta);
   if(opened.meta.status==='draft'){
    opened.meta.status='attempted';
    const sealed=await sealPhoto(vault.key,opened.meta,opened.bytes);
    await operation('readwrite',s=>s.put(sealed));
   }
   return opened;
  }catch(e){opened.bytes.fill(0);throw e;}
 });
}
export async function removePhoto(vault,id,confirmed=false){
 return locked(vault,async()=>{
  const record=await operation('readonly',s=>s.get(id));
  if(!record)return;
  const {meta,bytes}=await openPhoto(vault.key,record);
  try{scope(vault,meta);if(!confirmed&&meta.status!=='draft')throw Error('El envío anterior no está confirmado. Conserva la solicitud.');}
  finally{bytes.fill(0);}
  await operation('readwrite',s=>s.delete(id));
 });
}
// Called only inside the vault lock, so another tab cannot add photos between erasure and key removal.
export async function erasePhotosUnderLock(){await operation('readwrite',s=>s.clear());}
export async function guardPhotoScopeUnderLock(previous,next){
 if(previous?.actor_id===next?.actor_id&&previous?.organization_id===next?.organization_id)return;
 if(await operation('readonly',s=>s.count()))throw Error('Hay fotografías pendientes de la cuenta original. Sincronízalas antes de cambiar de empresa o usuario.');
}
