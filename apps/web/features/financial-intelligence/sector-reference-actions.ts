'use server'
import {executeMutation,type MutationResult} from '../../lib/command-execution'
import {validateSectorMetrics} from './sector-benchmark.mjs'
export async function sectorReferenceOperation(org:string,req:string,act:string,payload:Record<string,unknown>):Promise<MutationResult>{
 if(!['fi.sector.propose','fi.sector.decide'].includes(act))return {ok:false,message:'Operación no permitida.',retryable:false}
 return executeMutation({org,req,act,payload,maxBytes:14000,roles:['owner','admin','accountant'],invoke:async(client,p)=>{
  if(act==='fi.sector.propose'){
   try{
    validateSectorMetrics(p.metrics)
    if(typeof p.source_url!=='string'||/\s/.test(p.source_url))throw Error('invalid source')
    const u=new URL(p.source_url)
    if(u.protocol!=='https:'||u.username||u.password||!u.hostname)throw Error('invalid source')
   }catch{return {data:null,error:{code:'22023',message:'invalid sector source'}}}
  }
  return client.rpc('fi_sector_reference_command',{org,req,act,p})
 },classify:e=>{
  if(e.code==='42501')return {ok:false,message:'Se requiere permiso financiero y, para aprobar o rechazar, revisión de otro administrador o propietario.',retryable:false}
  if(e.code==='40001')return {ok:false,message:'La referencia ya tiene una decisión. Actualiza la vista.',retryable:false}
  if(e.code==='23505')return {ok:false,message:'La solicitud existe con datos diferentes.',retryable:false}
  if(['22023','22P02','22007','22008','23502','23503','23514','P0002'].includes(e.code))return {ok:false,message:'Revisa el año, publicación, definición de cohorte, muestra y orden de los cuartiles.',retryable:false}
  return {ok:false,message:'No se confirmó el registro. Reintenta la misma solicitud.',retryable:true}
 },paths:['/finance/intelligence/sector','/finance/intelligence/benchmark']})
}
