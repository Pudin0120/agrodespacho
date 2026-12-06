// Enforce actual bytes, not only an untrusted Content-Length header.
export class BodyLimitError extends Error{
 constructor(status,message){super(message);this.name='BodyLimitError';this.status=status}
}
export async function boundedBody(request,limit){
 const value=request.headers.get('content-length')
 if(value===null||!/^\d+$/.test(value))throw new BodyLimitError(411,'Longitud requerida.')
 const length=Number(value)
 if(!Number.isSafeInteger(length)||length<1||length>limit)throw new BodyLimitError(413,'Tamaño de solicitud no válido.')
 if(!request.body)throw new BodyLimitError(400,'Solicitud vacía.')
 const reader=request.body.getReader(),buffer=new ArrayBuffer(length),target=new Uint8Array(buffer)
 let offset=0
 try{
  for(;;){
   const {value,done}=await reader.read()
   if(done)break
   if(offset+value.byteLength>length||offset+value.byteLength>limit)throw new BodyLimitError(413,'Tamaño de solicitud no válido.')
   target.set(value,offset);offset+=value.byteLength
  }
  if(offset!==length)throw new BodyLimitError(400,'Longitud inconsistente.')
  return buffer
 }finally{await reader.cancel().catch(()=>{});reader.releaseLock()}
}
export async function boundedJson(request,limit){
 const bytes=await boundedBody(request,limit)
 try{
  const value=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes))
  if(!value||typeof value!=='object'||Array.isArray(value))throw Error('invalid')
  return value
 }catch{throw new BodyLimitError(400,'JSON inválido.')}
}
