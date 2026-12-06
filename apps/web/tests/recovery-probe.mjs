import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {syntheticTotp} from './synthetic-totp.mjs'
import {createClient} from '@supabase/supabase-js'
const url=process.env.NEXT_PUBLIC_SUPABASE_URL,key=process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
if(process.env.CI!=='true'||process.env.GITHUB_ACTIONS!=='true'||url!=='http://127.0.0.1:54321'||!key||!process.env.RUNNER_TEMP)throw Error('Only disposable local CI')
const fixture=JSON.parse(await readFile(process.env.RUNNER_TEMP+'/agro-recovery-probe.json','utf8'))
const client=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}})
const check=({data,error},name)=>{if(error)throw Error(name+': '+error.code);return data}
check(await client.auth.signInWithPassword({email:fixture.email,password:fixture.password}),'Restored account login')
const aal=check(await client.auth.mfa.getAuthenticatorAssuranceLevel(),'Restored assurance level')
assert.equal(aal.currentLevel,'aal1');assert.equal(aal.nextLevel,'aal2')
const factors=check(await client.auth.mfa.listFactors(),'Restored MFA factor')
assert.ok(factors.totp.some(f=>f.id===fixture.mfa.factorId&&f.status==='verified'))
const delay=(Math.floor(fixture.mfa.checkedAt/30000)+1)*30000+1000-Date.now()
if(delay>0)await new Promise(resolve=>setTimeout(resolve,Math.min(delay,32000)))
check(await client.auth.mfa.challengeAndVerify({factorId:fixture.mfa.factorId,code:syntheticTotp(fixture.mfa.secret)}),'Restored TOTP verification')
assert.equal(check(await client.auth.mfa.getAuthenticatorAssuranceLevel(),'Restored AAL2').currentLevel,'aal2')
const orgs=check(await client.from('organizations').select('id'),'Restored RLS')
assert.deepEqual(orgs.map(o=>o.id),[fixture.org])
const {object_path}=check(await client.from('evidence_files').select('object_path').eq('id',fixture.evidence).single(),'Restored evidence metadata')
const file=check(await client.storage.from('agro-evidence').download(object_path),'Restored authorized evidence download')
assert.equal(createHash('sha256').update(Buffer.from(await file.arrayBuffer())).digest('hex'),fixture.sha256)
const sessions=check(await client.rpc('account_sessions'),'Fresh session after restore')
assert.equal(sessions.count,1)
await client.auth.signOut({scope:'local'})
console.log('PASS: restored password login, TOTP assurance, tenant isolation, private evidence access and only new sessions')
