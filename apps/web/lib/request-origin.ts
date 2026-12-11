// Production keeps an exact origin. Local loopback aliases are accepted only
// when they match the actual request host and configured scheme and port.
const loopback=(u:URL)=>['localhost','127.0.0.1','[::1]'].includes(u.hostname)
const originOnly=(u:URL)=>['http:','https:'].includes(u.protocol)&&u.pathname==='/'&&!u.search&&!u.hash&&!u.username&&!u.password
export function validatedRequestOrigin(request:Request):string|null{
 try{
  const raw=request.headers.get('origin')
  if(!raw||raw==='null')return null
  const origin=new URL(raw),actual=new URL(request.url)
  if(!originOnly(origin)||raw!==origin.origin)return null
  const configured=process.env.AGRODESPACHO_APP_ORIGIN
  const target=new URL(configured||actual.origin)
  if(!originOnly(target))return null
  if(origin.origin===target.origin)return origin.origin
  if(!configured||!loopback(target)||!loopback(origin)||origin.protocol!==target.protocol||origin.port!==target.port)return null
  return actual.origin===origin.origin||request.headers.get('host')===origin.host?origin.origin:null
 }catch{return null}
}
export function sameOrigin(request:Request):boolean{return validatedRequestOrigin(request)!==null}
