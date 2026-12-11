import test from 'node:test'
import assert from 'node:assert/strict'
import {recoveryDestination} from '../features/account/recovery-destination.mjs'
test('implicit link falls back to root and opens password reset',()=>{
 assert.equal(recoveryDestination('/','','#access_token=a.b.c&refresh_token=synthetic&type=recovery'),'/?recover=1#access_token=a.b.c&refresh_token=synthetic&type=recovery')
})
test('token hash becomes a fragment and unrelated params are discarded',()=>{
 assert.equal(recoveryDestination('/','?type=recovery&token_hash=synthetic-token&next=https://evil.invalid',''),'/?recover=1#type=recovery&token_hash=synthetic-token')
})
test('expired links reach recovery instead of login',()=>{
 assert.equal(recoveryDestination('/','?error=access_denied&error_code=otp_expired',''),'/?recover=1#error=access_denied&error_code=invalid_link')
})
test('no redirect loops, unrelated paths or ordinary login',()=>{
 for(const [p,q,h] of [['/','?recover=1','#type=recovery'],['/recover','','#type=recovery'],['/','',''],['/','','#type=invite'],['/modules','','#type=recovery']])assert.equal(recoveryDestination(p,q,h),null)
})
