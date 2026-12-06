// Use the configured public origin behind a reverse proxy. Never trust arbitrary forwarded headers.
export function sameOrigin(request:Request):boolean{
 try{
  const origin=request.headers.get('origin')
  if(!origin||origin==='null')return false
  const configured=process.env.AGRODESPACHO_APP_ORIGIN
  const target=new URL(configured||request.url)
  if(configured&&(target.pathname!=='/'||target.search||target.hash||target.username||target.password))return false
  if(!['http:','https:'].includes(target.protocol))return false
  return origin===target.origin
 }catch{return false}
}
