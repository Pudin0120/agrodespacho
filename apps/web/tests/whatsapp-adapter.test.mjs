import test from 'node:test'
import assert from 'node:assert/strict'
import {createHmac} from 'node:crypto'
import {whatsappBinding,whatsappRequest,submitWhatsApp} from '../lib/whatsapp-adapter.mjs'
import {webhookBinding,validWebhookSignature,parseWhatsAppReceipts} from '../lib/whatsapp-webhook.mjs'
const org='b1000000-0000-4000-8000-000000000001',id='c1000000-0000-4000-8000-000000000001',suffix=org.replaceAll('-','').toUpperCase()
const binding={organization_id:org,graph_version:'v27.0',phone_number_id:'1234567890',access_token:'synthetic-not-a-real-token'}
const env={AGRODESPACHO_WHATSAPP_ENABLED:'true',['AGRODESPACHO_WHATSAPP_'+suffix]:JSON.stringify(binding)}
const message={id,channel:'whatsapp',recipient_address:'+573000000001',template_snapshot:{provider_name:'dispatch_test',language_code:'es'},parameters:['Conductor','Empresa','TEST-01','2026-12-06']}
test('disabled by default and tenant-bound server config',()=>{
 assert.equal(whatsappBinding(org,{}),null)
 assert.equal(whatsappBinding(org,{...env,AGRODESPACHO_WHATSAPP_ENABLED:'false'}),null)
 assert.equal(whatsappBinding('b1000000-0000-4000-8000-000000000002',env),null)
 assert.equal(whatsappBinding(org,env).phone_number_id,'1234567890')
})
test('fixed provider endpoint, template-only, no arbitrary URL or body',()=>{
 const r=whatsappRequest(binding,message)
 assert.equal(r.url,'https://graph.facebook.com/v27.0/1234567890/messages')
 assert.equal(r.body.to,'573000000001')
 assert.equal(r.body.type,'template')
 assert.equal(r.body.biz_opaque_callback_data,id)
 assert.equal(r.body.template.components[0].parameters.length,4)
 assert.throws(()=>whatsappRequest(binding,{...message,recipient_address:'https://evil.invalid'}))
 assert.throws(()=>whatsappRequest(binding,{...message,parameters:['x']}))
})
test('provider acceptance, definite rejection, rate limit and uncertain outcome; no network',async()=>{
 const fake=async(url,init)=>{assert.equal(url,'https://graph.facebook.com/v27.0/1234567890/messages');assert.equal(init.redirect,'error');return Response.json({messages:[{id:'wamid.SYNTHETIC0001'}]})}
 assert.deepEqual(await submitWhatsApp(binding,message,fake),{state:'accepted',provider_id:'wamid.SYNTHETIC0001'})
 assert.deepEqual(await submitWhatsApp(binding,message,async()=>new Response('{}',{status:429})),{state:'retryable',reason:'rate_limited'})
 assert.deepEqual(await submitWhatsApp(binding,message,async()=>new Response('{}',{status:400})),{state:'not_sent',reason:'provider_rejected'})
 assert.equal((await submitWhatsApp(binding,message,async()=>new Response('{}',{status:503}))).state,'uncertain')
 assert.equal((await submitWhatsApp(binding,message,async()=>Response.json({messages:[]}))).state,'uncertain')
 assert.equal((await submitWhatsApp(binding,message,async()=>{throw Error('synthetic network failure')})).state,'uncertain')
 let called=false
 assert.equal((await submitWhatsApp(binding,{...message,parameters:[]},async()=>{called=true})).state,'not_sent')
 assert.equal(called,false)
})
test('webhook signature and sender-phone binding, inbound content discarded',()=>{
 const config={organization_id:org,phone_number_id:'1234567890',app_secret:'synthetic-app-secret',verify_token:'synthetic-verify-token'}
 assert.equal(webhookBinding(org,{['AGRODESPACHO_WHATSAPP_WEBHOOK_'+suffix]:JSON.stringify(config)}).phone_number_id,'1234567890')
 const raw=Buffer.from(JSON.stringify({object:'whatsapp_business_account',entry:[{changes:[{field:'messages',value:{messaging_product:'whatsapp',metadata:{phone_number_id:'1234567890'},messages:[{text:{body:'PRIVATE'}}],statuses:[{id:'wamid.SYNTHETIC0001',recipient_id:'573000000001',timestamp:'1796580000',status:'delivered',biz_opaque_callback_data:id}]}}]}]}))
 const sig='sha256='+createHmac('sha256',config.app_secret).update(raw).digest('hex')
 assert.equal(validWebhookSignature(raw,sig,config.app_secret),true)
 assert.equal(validWebhookSignature(Buffer.concat([raw,Buffer.from(' ')]),sig,config.app_secret),false)
 assert.equal(validWebhookSignature(raw,'sha256=invalid',config.app_secret),false)
 assert.deepEqual(parseWhatsAppReceipts(raw,'99999999'),[])
 const rows=parseWhatsAppReceipts(raw,'1234567890')
 assert.equal(rows.length,1);assert.equal(rows[0].callback_key,id);assert.equal(rows[0].provider_state,'delivered')
 assert.ok(!JSON.stringify(rows).includes('PRIVATE'))
})
