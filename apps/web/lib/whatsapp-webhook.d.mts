export type WebhookBinding={phone_number_id:string;app_secret:string;verify_token:string}
export type WhatsAppReceipt={callback_key:string|null;provider_value:string;recipient:string;provider_state:'sent'|'delivered'|'read'|'failed';provider_time:string}
export function webhookBinding(org:string,env:Record<string,string|undefined>):WebhookBinding|null
export function equalSecret(a:unknown,b:unknown):boolean
export function validWebhookSignature(raw:Uint8Array,signature:string|null,secret:string):boolean
export function parseWhatsAppReceipts(raw:Uint8Array,phoneNumberId:string):WhatsAppReceipt[]
