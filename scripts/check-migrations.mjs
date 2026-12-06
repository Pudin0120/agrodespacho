import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {createHash} from 'node:crypto'
const root=fileURLToPath(new URL('../',import.meta.url))
const baseline=JSON.parse(fs.readFileSync(path.join(root,'release/migration-baseline.json'),'utf8'))
if(baseline.format!==1||!Array.isArray(baseline.versions)||baseline.versions.length===0)throw Error('Invalid hosted baseline')
const expected=new Map()
for(const r of baseline.versions){
 if(!/^\d{14}$/.test(r.version)||typeof r.name!=='string'||expected.has(r.version))throw Error('Invalid hosted migration version')
 expected.set(r.version,r.name)
}
const folder=path.join(root,'supabase/migrations'),local=new Map()
for(const filename of fs.readdirSync(folder)){
 if(!filename.endsWith('.sql'))continue
 const match=/^(\d{14})_(.+)\.sql$/.exec(filename)
 if(!match||local.has(match[1]))throw Error('Invalid or duplicate migration filename: '+filename)
 const data=fs.readFileSync(path.join(folder,filename))
 if(!data.length)throw Error('Empty migration: '+filename)
 local.set(match[1],{name:match[2],sha256:createHash('sha256').update(data).digest('hex')})
}
const missing=[...expected.keys()].filter(k=>!local.has(k))
const extra=[...local.keys()].filter(k=>!expected.has(k))
const renamed=[...expected].filter(([k,v])=>local.has(k)&&local.get(k).name!==v).map(([version,name])=>({version,hosted:name,local:local.get(version).name}))
const fingerprints=[...local].sort(([a],[b])=>a.localeCompare(b)).map(([version,v])=>({version,...v}))
console.log(JSON.stringify({hosted:expected.size,local:local.size,missing,extra,renamed,local_manifest_sha256:createHash('sha256').update(JSON.stringify(fingerprints)).digest('hex')},null,2))
if(missing.length||extra.length||renamed.length)process.exitCode=1
// The hosted connector reports version and name, not authoritative migration SQL content.
// The digest is a reproducible fingerprint of the local files only.
