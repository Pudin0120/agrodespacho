// Public build variables are not secrets. Reject accidentally supplied privileged keys.
const url=process.env.NEXT_PUBLIC_SUPABASE_URL,key=process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
const fail=()=>{throw Error('Build requires a valid HTTPS Supabase URL and a public/anon credential')}
try{
 const u=new URL(url)
 if(u.protocol!=='https:'||u.username||u.password||u.pathname!=='/'||u.search||u.hash)fail()
 if(typeof key!=='string'||key.length>4096)fail()
 if(!/^sb_publishable_[A-Za-z0-9_-]+$/.test(key)){
  const claims=JSON.parse(Buffer.from(key.split('.')[1],'base64url').toString('utf8'))
  if(claims.role!=='anon')fail()
 }
}catch{fail()}
