'use server'
import {executeMutation,type MutationResult} from '../../lib/command-execution'
const allowed=new Set(['legacy.activate','legacy.settle','legacy.reissue'])
export async function legacyOperation(org:string,req:string,act:string,payload:Record<string,unknown>):Promise<MutationResult>{
 if(!allowed.has(act))return{ok:false,message:'Operación no admitida.',retryable:false}
 return executeMutation({org,req,act,payload,maxBytes:4000,roles:act==='legacy.activate'?['owner','admin']:['owner','admin','accountant'],invoke:(client,p)=>client.rpc('legacy_command',{org,req,act,p}),classify:error=>{
 const messages:Record<string,string>={'legacy opening not posted':'Contabiliza primero el comprobante de apertura.','legacy settlement exceeds balance':'El importe supera el saldo pendiente.','insufficient cash account balance':'Saldo de caja insuficiente.','ambiguous legacy payable role':'El tercero tiene roles de proveedor y transportador. Se requiere clasificación expresa de la obligación.','legacy voucher already exists':'Ya existe un comprobante vigente.','invalid legacy settlement date':'La fecha debe ser posterior al corte, no futura ni anterior a una liquidación registrada.','opening cutoff changed':'La fecha de migración cambió.','independent opening reviewer required':'Se requiere otro administrador.'}
 if(Object.hasOwn(messages,error.message))return{ok:false,message:messages[error.message],retryable:false}
 if(error.message.startsWith('missing ledger mapping:'))return{ok:false,message:'Falta configurar la cuenta contable: '+error.message.split(':')[1].trim(),retryable:false}
 if(['42501','22023','23505','23502','23503','23514','22P02','P0001','P0002','22003','22007','22008'].includes(error.code))return{ok:false,message:'No se admitió la operación. Comprueba el período, los saldos y las cuentas configuradas.',retryable:false}
 return{ok:false,message:'Resultado no confirmado. Conserva la misma solicitud.',retryable:true}
 },paths:['/admin/opening','/finance/legacy','/finance/treasury','/finance/ledger','/integration','/analytics','/']})
}
