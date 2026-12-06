'use server'
import {executeMutation,type MutationResult} from '../../lib/command-execution'
const allowed=new Set(['opening.stage','opening.review','opening.cancel','opening.apply_cash','opening.inventory'])
export async function openingOperation(org:string,req:string,act:string,payload:Record<string,unknown>):Promise<MutationResult>{
 if(!allowed.has(act))return{ok:false,message:'Operación no admitida.',retryable:false}
 return executeMutation({org,req,act,payload,maxBytes:115000,roles:act==='opening.stage'?['owner','admin','accountant']:['owner','admin'],invoke:(client,p)=>act==='opening.inventory'?client.rpc('opening_inventory_apply',{org,req,p}):client.rpc('opening_command',{org,req,act,p}),classify:error=>{
 const messages:Record<string,string>={'opening quantity and weight mismatch':'El peso no coincide con la unidad de presentación.','opening quantity must be integral':'La presentación requiere una cantidad entera.','opening cutoff must precede migration start':'Configura la migración histórica y utiliza el día anterior a la fecha de inicio.','opening totals do not reconcile':'Los totales declarados no coinciden con las filas.','opening account unavailable or used':'La cuenta no existe, está inactiva o ya tiene movimientos.','opening requires unused account and documented balance':'La cuenta ya tiene movimientos; no se aplicó el lote.','opening batch already active':'Ya existe un lote vigente de esta categoría.','independent opening reviewer required':'Se requiere otro administrador.','opening cutoff changed':'Cambió la fecha de corte de la migración.','opening revision changed':'El lote cambió. Actualiza la página.','missing cash ledger mapping':'Falta asociar una cuenta contable a la cuenta de tesorería.'}
 if(Object.hasOwn(messages,error.message))return{ok:false,message:messages[error.message],retryable:false}
 if(error.message.startsWith('missing ledger mapping:'))return{ok:false,message:'Falta configurar la contrapartida contable de apertura.',retryable:false}
 if(['42501','22023','23505','23502','23503','23514','22P02','P0001','P0002','22003','22007','22008'].includes(error.code))return{ok:false,message:'No se admitió la operación. Revisa los datos, las referencias y el período contable. Ningún movimiento parcial fue confirmado.',retryable:false}
 return{ok:false,message:'Resultado no confirmado. Conserva la misma solicitud.',retryable:true}
 },paths:['/admin/opening','/admin/setup','/finance/treasury','/finance/ledger','/operations','/operations/costing','/integration','/finance','/']})
}
