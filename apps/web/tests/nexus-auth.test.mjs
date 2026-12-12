import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8')
test('authentication preserves server actions and allowlisted invitation return',()=>{
 const login=read('features/account/login-form.tsx'),actions=read('app/actions.ts')
 assert.match(login,/form action=\{action\}/)
 assert.match(login,/useFormStatus/)
 assert.match(login,/name="email"/)
 assert.match(login,/name="password"/)
 assert.match(actions,/signInWithPassword/)
 assert.match(actions,/field\(data,'next'\)==='\/join'\?'\/join':'\/'/)
 assert.match(actions,/redirect\(next\)/)
})
test('password fields use explicit labels and never persist credentials',()=>{
 const field=read('features/account/password-field.tsx')
 assert.match(field,/htmlFor=\{id\}/)
 assert.match(field,/type="button"/)
 assert.match(field,/aria-pressed=\{visible\}/)
 assert.doesNotMatch(field,/localStorage|sessionStorage|document\.cookie/)
})
test('access shell covers login, join and recovery without external assets',()=>{
 for(const route of ['app/page.tsx','app/recover/page.tsx','app/join/page.tsx'])assert.match(read(route),/<AuthShell/)
 const css=read('features/account/nexus-auth.css')
 assert.match(css,/max-width:360px/)
 assert.match(css,/prefers-reduced-motion:reduce/)
 assert.doesNotMatch(css,/url\(https?:/)
 assert.match(read('features/account/forms.tsx'),/\/api\/account/)
 assert.match(read('features/account/mfa-settings.tsx'),/\/api\/account\/mfa/)
})

test('root login recovery uses explicit same-screen mode before session lookup',()=>{
 const page=read('app/page.tsx')
 assert.match(page,/href="\/\?recover=1"/)
 assert.ok(page.indexOf("params.recover==='1'")<page.indexOf('client.auth.getUser()'))
 assert.match(page,/<RecoveryForm\/>/)
 assert.match(read('app/actions.ts'),/supabase\(\{writeCookies:true\}\)/)
})

test('login and logout invalidate cached layouts and require cookie writes',()=>{
 const actions=read('app/actions.ts')
 const login=actions.slice(actions.indexOf('export async function login'),actions.indexOf('export async function logout'))
 const logout=actions.slice(actions.indexOf('export async function logout'),actions.indexOf('export async function createProduct'))
 for(const action of [login,logout]){assert.match(action,/supabase\(\{writeCookies:true\}\)/);assert.match(action,/revalidatePath\('\/','layout'\)/)}
 assert.match(logout,/if\(!confirmed\)redirect/)
})

test('mutable account endpoints require cookie persistence and session navigation resets the client',()=>{
 for(const route of ['app/api/account/route.ts','app/api/account/mfa/route.ts'])assert.match(read(route),/supabase\(\{writeCookies:true\}\)/)
 const proxy=read('proxy.ts')
 assert.match(proxy,/const previousCookies = response\.cookies\.getAll\(\)/)
 assert.match(proxy,/previousCookies\.forEach\(cookie => response\.cookies\.set\(cookie\)\)/)
 const forms=read('features/account/forms.tsx')
 assert.match(forms,/window\.location\.replace\('\/\?security=changed'\)/)
 assert.match(forms,/window\.location\.replace\('\/\?security=signedout'\)/)
})

test('disabled email provider is reported as configuration, not invalid credentials',()=>{
 assert.match(read('app/actions.ts'),/error\.code==='email_provider_disabled'\?'login_provider'/)
 assert.match(read('app/page.tsx'),/login_provider:/)
 const preflight=read('scripts/check-development-config.mjs')
 assert.match(preflight,/settings\.external\?\.email!==true/)
 assert.match(preflight,/redirect:'error'/)
})

test('recovery checks live session before mutating password',()=>{
 const route=read('app/api/account/route.ts'),section=route.slice(route.indexOf("if(p.action==='recover'"),route.indexOf("if(!['change','others','global']"))
 const guard=section.indexOf("await temp.rpc('account_sessions')"),mutation=section.indexOf('await temp.auth.updateUser')
 assert.ok(guard>=0&&mutation>guard)
 assert.match(section,/live\.data\?\.sessions\?\.some/)
})
