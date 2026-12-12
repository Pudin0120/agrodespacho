// Only explicit Supabase recovery payloads may switch the login view.
export function recoveryDestination(path,search,fragment){
 if(path!=='/')return null
 const q=new URLSearchParams(search),h=new URLSearchParams(fragment.replace(/^#/,''))
 if(q.get('recover')==='1')return null
 if(h.get('type')==='recovery'||(h.has('error_code')&&h.has('error')))return '/?recover=1#'+h.toString()
 if(q.get('type')==='recovery'&&q.has('token_hash')){
  return '/?recover=1#'+new URLSearchParams({type:'recovery',token_hash:q.get('token_hash')}).toString()
 }
 if(q.has('error_code')&&q.has('error'))return '/?recover=1#error=access_denied&error_code=invalid_link'
 return null
}
