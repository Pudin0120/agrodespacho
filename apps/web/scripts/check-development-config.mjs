import {loadEnvFile} from 'node:process'
import {existsSync} from 'node:fs'
const file=new URL('../.env.local',import.meta.url)
if(!existsSync(file)){console.error('Falta apps/web/.env.local. Copia .env.example y configura tu entorno.');process.exit(1)}
// Do not print environment values, provider bodies or credentials.
loadEnvFile(file)
const {NEXT_PUBLIC_SUPABASE_URL:url,NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:key,SUPABASE_EVIDENCE_SERVER_KEY:secret,AGRODESPACHO_APP_ORIGIN:origin}=process.env
let failed=false
const fail=msg=>{console.error('ERROR: '+msg);failed=true}
let parsed
try{parsed=new URL(url);if(parsed.username||parsed.password||parsed.search||parsed.hash||parsed.pathname!=='/'||!(parsed.protocol==='https:'||(parsed.protocol==='http:'&&['127.0.0.1','localhost'].includes(parsed.hostname))))throw Error()}
catch{fail('NEXT_PUBLIC_SUPABASE_URL debe ser una URL base HTTPS o HTTP local.')}
if(!key||key.startsWith('sb_secret_'))fail('Usa una clave publicable o anon en NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY.')
else if(!key.startsWith('sb_publishable_')){
 try{if(JSON.parse(Buffer.from(key.split('.')[1],'base64url')).role!=='anon')throw Error()}
 catch{fail('La clave pública no tiene el formato publishable/anon esperado.')}
}
if(origin!=='http://127.0.0.1:3000')fail('Para npm run dev, configura AGRODESPACHO_APP_ORIGIN=http://127.0.0.1:3000 y usa esa dirección exacta.')
if(!secret)console.warn('AVISO: sin clave de servidor, algunas funciones de evidencia no estarán disponibles.')
else if(secret===key||secret.startsWith('sb_publishable_'))fail('La clave de evidencia debe ser privada, distinta de la publicable.')
else if(!secret.startsWith('sb_secret_')){
 try{if(JSON.parse(Buffer.from(secret.split('.')[1],'base64url')).role!=='service_role')throw Error()}
 catch{fail('La clave de evidencia no tiene formato secret/service_role.')}
}
if(failed)process.exit(1)
try{
 const response=await fetch(new URL('/auth/v1/settings',parsed),{headers:{apikey:key},redirect:'error',signal:AbortSignal.timeout(10000)})
 if(!response.ok)fail('Supabase Auth respondió HTTP '+response.status+'. Comprueba URL, clave y estado del proyecto.')
 else{const settings=await response.json();if(settings.external?.email===false)fail('El proveedor de autenticación por correo está deshabilitado.');else if(settings.external?.email!==true)fail('Supabase Auth no confirmó el estado del proveedor de correo.');else console.log('OK: Supabase Auth responde y el proveedor de correo está habilitado.')}
}catch{fail('No se pudo consultar Supabase Auth. Comprueba la conexión de red y el proyecto.')}
if(!failed)console.log('OK: configuración de desarrollo. Esto no valida contraseñas, membresías, entrega SMTP ni la clave secreta.')
process.exitCode=failed?1:0
