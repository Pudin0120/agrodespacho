import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
const root=fileURLToPath(new URL('../',import.meta.url))
const names=execFileSync('git',['ls-files','-z'],{cwd:root,encoding:'utf8'}).split('\0').filter(Boolean)
const failures=[],warnings=[],areas={}
let lines=0,bytes=0,sourceFiles=0
const hash=createHash('sha256')
const source=/\.(?:ts|tsx|mjs|js|sql|py|css|html|json|jsonc|ya?ml|md|service|timer|webmanifest)$/
const prohibited=[/^(?:.*\/)?\.env(?:\..+)?$/,/\.(?:pem|key|p12|pfx|age|dump|backup)$/i]
for(const filename of names.sort()){
 if(prohibited.some(r=>r.test(filename))&&!filename.endsWith('.env.example'))failures.push({path:filename,reason:'Tracked private configuration or backup'})
 const data=fs.readFileSync(path.join(root,filename))
 bytes+=data.length;hash.update(filename+'\0');hash.update(createHash('sha256').update(data).digest())
 if(!source.test(filename)&&!filename.endsWith('Dockerfile'))continue
 sourceFiles++
 const text=data.toString('utf8'),parts=text.split('\n');lines+=parts.length
 const area=filename.startsWith('apps/web/')?'web':filename.startsWith('supabase/migrations/')?'migrations':filename.startsWith('supabase/tests/')?'sql-tests':filename.startsWith('workers/')?'workers':'infra'
 areas[area]??={files:0,lines:0};areas[area].files++;areas[area].lines+=parts.length
 for(let i=0;i<parts.length;i++){
  const line=parts[i]
  if(/^(?:<{7}|={7}|>{7})(?: |$)/.test(line))failures.push({path:filename,line:i+1,reason:'Unresolved merge marker'})
  if(/-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/.test(line))failures.push({path:filename,line:i+1,reason:'Embedded private key marker'})
  if(filename.startsWith('apps/web/')&&/NEXT_PUBLIC_[A-Z0-9_]*(?:SERVICE_ROLE|SECRET_KEY|ACCESS_TOKEN|PASSWORD|PRIVATE_KEY)/.test(line)&&!filename.endsWith('.env.example'))failures.push({path:filename,line:i+1,reason:'Potential browser-exposed private variable'})
  if(/\b(?:TODO|FIXME|HACK|XXX)\b/.test(line)&&!filename.includes('lock.json'))warnings.push({path:filename,line:i+1,reason:'Review marker'})
 }
}
console.log(JSON.stringify({trackedFiles:names.length,bytes,sourceFiles,lines,areas,sha256:hash.digest('hex'),failures,warnings:warnings.slice(0,100),warningCount:warnings.length},null,2))
if(failures.length)process.exitCode=1
// This is a deterministic whole-tree hygiene check, not a semantic or secret-scanning certification.
