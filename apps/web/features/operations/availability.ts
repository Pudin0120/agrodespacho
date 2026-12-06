'use server'
import {supabase} from '../../lib/supabase'
export type Availability={resource_kind:'driver'|'vehicle';resource_id:string;label:string;capacity_kg:number|null;availability:'available'|'conditional'|'blocked'|'reserved'|'in_transit'|'inactive'}
export async function getAvailability(org:string,day:string):Promise<{ok:true;resources:Availability[]}|{ok:false}>{
 if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(org)||!/^\d{4}-\d{2}-\d{2}$/.test(day))return{ok:false}
 try{const client=await supabase(),{data:{user},error:authError}=await client.auth.getUser();if(authError||!user)return{ok:false}
 const {data,error}=await client.rpc('logistics_availability',{org,day_value:day})
 if(error||!Array.isArray(data))return{ok:false}
 return{ok:true,resources:data as Availability[]}
 }catch{return{ok:false}}
}
