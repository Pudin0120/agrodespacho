export type WhatsAppBinding={graph_version:string;phone_number_id:string;access_token:string}
export type WhatsAppMessage={id:string;channel:string;recipient_address:string;template_snapshot:{provider_name:string;language_code:string};parameters:string[]}
export type WhatsAppOutcome={state:'accepted';provider_id:string}|{state:'retryable'|'not_sent'|'uncertain';reason:string}
export function whatsappBinding(org:string,env:Record<string,string|undefined>):WhatsAppBinding|null
export function whatsappRequest(binding:WhatsAppBinding,message:WhatsAppMessage):{url:string;body:unknown}
export function submitWhatsApp(binding:WhatsAppBinding,message:WhatsAppMessage,transport?:typeof fetch):Promise<WhatsAppOutcome>
