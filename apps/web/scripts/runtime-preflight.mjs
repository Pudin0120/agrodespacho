import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
// Production container requires an explicit HTTPS origin and server-only verifier.
const fail=message=>{throw Error(message)}
try{const u=new URL(process.env.AGRODESPACHO_APP_ORIGIN);if(u.protocol!=='https:'||u.username||u.password||u.pathname!=='/'||u.search||u.hash)throw Error()}
catch{fail('AGRODESPACHO_APP_ORIGIN must be an exact HTTPS origin')}
const key=process.env.SUPABASE_EVIDENCE_SERVER_KEY
if(!key||key.length>4096)fail('Server-only evidence verifier credential required')
if(!/^sb_secret_[A-Za-z0-9_-]+$/.test(key)){
 try{if(JSON.parse(Buffer.from(key.split('.')[1],'base64url').toString('utf8')).role!=='service_role')throw Error()}
 catch{fail('Invalid server-only verifier credential type')}
}
const expected=readFileSync(new URL('./public-config.sha256',import.meta.url),'utf8').trim()
const actual=createHash('sha256').update(JSON.stringify([process.env.NEXT_PUBLIC_SUPABASE_URL,process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY])).digest('hex')
if(expected!==actual)fail('Runtime public Supabase configuration differs from build')
console.log('Production runtime configuration shape validated; connectivity is not verified.')
