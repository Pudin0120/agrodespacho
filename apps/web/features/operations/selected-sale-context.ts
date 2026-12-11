import 'server-only'
import {supabase} from '../../lib/supabase'
import {quantityMilli} from './logistics-model.mjs'
import type {PendingSale,Party,Product,Presentation,Lot} from './types'
type Selection={status:'ready'|'unavailable'|'incomplete';sales:PendingSale[];customer:Party|null;products:Product[];presentations:Presentation[];lots:Lot[];lotCount:number|null;reference:string|null}
const empty=(status:Selection['status']):Selection=>({status,sales:[],customer:null,products:[],presentations:[],lots:[],lotCount:null,reference:null})
/** Only owner/admin may read the commercial tables. Logistics uses the existing price-free RPC. */
export async function selectedSaleContext(org:string,id:string,branch:string):Promise<Selection>{
 const client=await supabase(),{data:{user},error:authError}=await client.auth.getUser()
 if(authError||!user)return empty('unavailable')
 const member=await client.from('memberships').select('role').eq('organization_id',org).eq('user_id',user.id).eq('active',true).maybeSingle()
 if(member.error||!['owner','admin'].includes(member.data?.role??''))return empty('unavailable')
 const [order,lines]=await Promise.all([
 client.from('sale_orders').select('id,customer_id,status,business_date,reference').eq('organization_id',org).eq('id',id).maybeSingle(),
 client.from('sale_lines').select('id,product_id,presentation_id,ordered_qty,reserved_qty,shipped_qty',{count:'exact'}).eq('organization_id',org).eq('sale_id',id).order('id').limit(100)
 ])
 if(order.error||lines.error||lines.count!==lines.data?.length)return empty('incomplete')
 if(!order.data||order.data.status!=='open')return empty('unavailable')
 const balances=(lines.data??[]).map(l=>{const q=quantityMilli(l.ordered_qty),r=quantityMilli(l.reserved_qty),s=quantityMilli(l.shipped_qty);return {line:l,pending:q===null||r===null||s===null||r+s>q?null:q-r-s}})
 if(balances.some(b=>b.pending===null))return empty('incomplete')
 const pending=balances.filter(b=>(b.pending??0)>0)
 if(!pending.length)return empty('unavailable')
 const productIds=[...new Set(pending.map(b=>b.line.product_id))],presentationIds=[...new Set(pending.map(b=>b.line.presentation_id))],customerId=order.data.customer_id
 let lotQuery=client.from('stock_lot_operability').select('id,branch_id,product_id,presentation_id,lot_code,on_hand_qty,reserved_qty,on_hand_kg,reserved_kg,received_at,operable,is_opening,review_due_on,quality_state',{count:'exact'}).eq('organization_id',org).eq('operable',true).gt('on_hand_qty',0).in('presentation_id',presentationIds)
 if(branch)lotQuery=lotQuery.eq('branch_id',branch)
 const [customer,role,products,presentations,lots]=await Promise.all([
 client.from('parties').select('id,display_name').eq('organization_id',org).eq('id',customerId).eq('active',true).maybeSingle(),
 client.from('party_roles').select('party_id').eq('organization_id',org).eq('party_id',customerId).eq('role','customer').maybeSingle(),
 client.from('products').select('id,name,sku,active').eq('organization_id',org).in('id',productIds),
 client.from('presentations').select('id,product_id,name,unit,nominal_kg,active').eq('organization_id',org).in('id',presentationIds),
 lotQuery.order('review_due_on',{ascending:true,nullsFirst:false}).order('received_at',{ascending:false}).order('id').limit(1000)
 ])
 if([customer,role,products,presentations,lots].some(r=>r.error))return empty('incomplete')
 if(!customer.data||!role.data)return empty('unavailable')
 const pMap=new Map((products.data??[]).map(p=>[p.id,p])),uMap=new Map((presentations.data??[]).map(p=>[p.id,p]))
 if(pending.some(({line:l})=>!pMap.has(l.product_id)||uMap.get(l.presentation_id)?.product_id!==l.product_id))return empty('incomplete')
 const sales:PendingSale[]=pending.map(({line:l,pending:q})=>({id:l.id,sale_id:id,customer_id:customerId,customer_name:customer.data!.display_name,product_id:l.product_id,presentation_id:l.presentation_id,product_name:pMap.get(l.product_id)!.name,presentation_name:uMap.get(l.presentation_id)!.name,unit:uMap.get(l.presentation_id)!.unit,pending_qty:q!/1000,business_date:order.data!.business_date}))
 return {status:'ready',sales,customer:customer.data,products:(products.data??[]).filter(p=>p.active).map(({id,name,sku})=>({id,name,sku})),presentations:(presentations.data??[]).filter(p=>p.active).map(({id,product_id,name,unit,nominal_kg})=>({id,product_id,name,unit,nominal_kg})),lots:lots.data??[],lotCount:lots.count,reference:order.data.reference}
}
