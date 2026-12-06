create function private.quick_dispatch(org uuid,req uuid,p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();prior private.command_requests%rowtype;digest jsonb;driver_key uuid;vehicle_key uuid;branch_key uuid;day_value date;today date;stop_value jsonb;item_value jsonb;new_driver jsonb;new_vehicle jsonb;stops jsonb:='[]';items jsonb;sale_lines jsonb;line_keys jsonb;new_sales jsonb:='[]';result jsonb;lot public.stock_lots%rowtype;customer_key uuid;mode_value text;pricing_value text;idx int;total_items int:=0;can_trade boolean;
begin
 if actor is null or not private.has_role(org,array['owner','admin','logistics']) then raise exception 'not authorized' using errcode='42501';end if;
 if req is null or jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>120000 or (p-array['branch_id','driver_id','new_driver','vehicle_id','new_vehicle','scheduled_date','reference','notes','stops'])<>'{}'::jsonb or jsonb_typeof(p->'stops') is distinct from 'array' or coalesce(p->>'scheduled_date','')!~'^\d{4}-\d{2}-\d{2}$' then raise exception 'invalid quick dispatch' using errcode='22023';end if;
 if jsonb_array_length(p->'stops') not between 1 and 20 then raise exception 'invalid quick dispatch' using errcode='22023';end if;
 select (clock_timestamp() at time zone timezone)::date into strict today from public.organizations where id=org for update;
 if not private.has_role(org,array['owner','admin','logistics']) then raise exception 'not authorized' using errcode='42501';end if;
 can_trade:=private.has_role(org,array['owner','admin']);
 if not can_trade and exists(select 1 from jsonb_array_elements(p->'stops') x where x->>'mode'='new') then raise exception 'not authorized' using errcode='42501';end if;
 digest:=jsonb_build_object('digest',encode(sha256(convert_to(p::text,'UTF8')),'hex'));
 select * into prior from private.command_requests where organization_id=org and request_id=req;
 if found then if prior.actor_id<>actor or prior.action<>'dispatch.quick' or prior.payload<>digest then raise exception 'idempotency key conflict' using errcode='23505';end if;return prior.result;end if;
 day_value:=(p->>'scheduled_date')::date;
 if day_value<today or day_value>today+90 then raise exception 'quick dispatch date out of range' using errcode='22023';end if;
 branch_key:=(p->>'branch_id')::uuid;
 if not exists(select 1 from public.branches where organization_id=org and id=branch_key and active) then raise exception 'invalid branch' using errcode='22023';end if;
 driver_key:=nullif(p->>'driver_id','')::uuid;new_driver:=p->'new_driver';
 if new_driver='null'::jsonb then new_driver:=null;end if;
 if (driver_key is null)=(new_driver is null) then raise exception 'choose existing or new driver' using errcode='22023';end if;
 if new_driver is not null then
  if jsonb_typeof(new_driver) is distinct from 'object' or (new_driver-array['display_name','document_type','document_number','phone','license_category','license_expires_on'])<>'{}'::jsonb then raise exception 'invalid quick driver' using errcode='22023';end if;
  perform private.catalog_text(new_driver->>'document_type',20,true);perform private.catalog_text(new_driver->>'document_number',40,true);
  if coalesce((new_driver->>'license_expires_on')::date<day_value,true) then raise exception 'driver license expired for dispatch' using errcode='22023';end if;
  result:=private.catalog_command(org,gen_random_uuid(),'party.create',new_driver||'{"roles":["driver"],"person_type":"natural"}'::jsonb);driver_key:=(result->>'id')::uuid;
 end if;
 vehicle_key:=nullif(p->>'vehicle_id','')::uuid;new_vehicle:=p->'new_vehicle';
 if new_vehicle='null'::jsonb then new_vehicle:=null;end if;
 if (vehicle_key is null)=(new_vehicle is null) then raise exception 'choose existing or new vehicle' using errcode='22023';end if;
 if new_vehicle is not null then
  if jsonb_typeof(new_vehicle) is distinct from 'object' or (new_vehicle-array['plate','vehicle_type','brand','model_year','capacity_kg'])<>'{}'::jsonb then raise exception 'invalid quick vehicle' using errcode='22023';end if;
  result:=private.catalog_command(org,gen_random_uuid(),'vehicle.create',new_vehicle);vehicle_key:=(result->>'id')::uuid;
 end if;
 for stop_value in select value from jsonb_array_elements(p->'stops') loop
  if jsonb_typeof(stop_value) is distinct from 'object' or (stop_value-array['customer_id','destination','contact_name','contact_phone','unloading_rate','unloading_unit','mode','pricing','items'])<>'{}'::jsonb or jsonb_typeof(stop_value->'items') is distinct from 'array' then raise exception 'invalid quick stop' using errcode='22023';end if;
  mode_value:=stop_value->>'mode';pricing_value:=stop_value->>'pricing';customer_key:=(stop_value->>'customer_id')::uuid;
  if coalesce(mode_value,'') not in ('existing','new') or jsonb_array_length(stop_value->'items') not between 1 and 50 then raise exception 'invalid quick stop' using errcode='22023';end if;
  if not exists(select 1 from public.parties a join public.party_roles b on b.organization_id=a.organization_id and b.party_id=a.id where a.organization_id=org and a.id=customer_key and a.active and b.role='customer') then raise exception 'invalid customer' using errcode='22023';end if;
  perform private.catalog_text(stop_value->>'destination',300,true);perform private.catalog_text(stop_value->>'contact_name',180,true);perform private.catalog_text(stop_value->>'contact_phone',40,true);
  if (nullif(stop_value->>'unloading_rate','') is null)<>(nullif(stop_value->>'unloading_unit','') is null) then raise exception 'unloading rate and unit required together' using errcode='22023';end if;
  items:='[]';sale_lines:='[]';idx:=0;
  for item_value in select value from jsonb_array_elements(stop_value->'items') loop
   total_items:=total_items+1;if total_items>100 then raise exception 'too many quick items' using errcode='22023';end if;
   if jsonb_typeof(item_value) is distinct from 'object' then raise exception 'invalid quick item' using errcode='22023';end if;
   if mode_value='new' then
    if not can_trade then raise exception 'not authorized' using errcode='42501';end if;
    if coalesce(pricing_value,'') not in ('fixed','open') or (item_value-array['lot_id','quantity','weight_kg','unit_price'])<>'{}'::jsonb then raise exception 'invalid quick sale' using errcode='22023';end if;
    select * into strict lot from public.stock_lots where organization_id=org and id=(item_value->>'lot_id')::uuid and branch_id=branch_key;
    sale_lines:=sale_lines||jsonb_build_array(jsonb_build_object('product_id',lot.product_id,'presentation_id',lot.presentation_id,'quantity',item_value->>'quantity','unit_price',item_value->>'unit_price'));
   else
    if (item_value-array['sale_line_id','lot_id','quantity','weight_kg'])<>'{}'::jsonb then raise exception 'invalid quick item' using errcode='22023';end if;
    items:=items||jsonb_build_array(item_value);
   end if;
  end loop;
  if mode_value='new' then
   result:=private.commercial_command(org,'sale.create',jsonb_build_object('customer_id',customer_key,'pricing',pricing_value,'business_date',today,'reference',nullif(trim(p->>'reference'),''),'lines',sale_lines));
   new_sales:=new_sales||jsonb_build_array(result->>'id');line_keys:=result->'line_ids';
   for item_value in select value from jsonb_array_elements(stop_value->'items') loop
    items:=items||jsonb_build_array((item_value-'unit_price')||jsonb_build_object('sale_line_id',line_keys->>idx));idx:=idx+1;
   end loop;
  end if;
  stops:=stops||jsonb_build_array((stop_value-array['mode','pricing','items'])||jsonb_build_object('items',items));
 end loop;
 result:=private.logistics_command(org,'dispatch.create',jsonb_build_object('branch_id',branch_key,'driver_id',driver_key,'vehicle_id',vehicle_key,'scheduled_date',day_value,'reference',private.catalog_text(p->>'reference',180,false),'notes',private.catalog_text(p->>'notes',500,false),'stops',stops));
 result:=result||jsonb_build_object('driver_id',driver_key,'vehicle_id',vehicle_key,'sale_ids',new_sales);
 insert into private.command_requests(organization_id,request_id,actor_id,action,payload,result) values(org,req,actor,'dispatch.quick',digest,result);
 return result;
end $$;
revoke all on function private.quick_dispatch(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function private.quick_dispatch(uuid,uuid,jsonb) to authenticated;
create function public.quick_dispatch(org uuid,req uuid,p jsonb) returns jsonb language sql security invoker set search_path='' as $$select private.quick_dispatch(org,req,p)$$;
revoke all on function public.quick_dispatch(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.quick_dispatch(uuid,uuid,jsonb) to authenticated;
CREATE OR REPLACE FUNCTION private.command_receipt(org uuid, req uuid, act text DEFAULT NULL::text, p jsonb DEFAULT NULL::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid:=auth.uid();r private.command_requests%rowtype;result_id text;
begin
 if actor is null or not private.has_role(org,array['owner','admin','commercial','logistics','accountant']) then raise exception 'not authorized' using errcode='42501';end if;
 if req is null or ((act is null)<>(p is null)) or (act is not null and (length(act)>120 or jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>1000000)) then raise exception 'invalid command receipt request' using errcode='22023';end if;
 select * into r from private.command_requests c where c.organization_id=org and c.request_id=req and c.actor_id=actor;
 if not found or r.result is null then return jsonb_build_object('status','not_confirmed');end if;
 if act is not null and (r.action is distinct from act or r.payload is distinct from case when r.action in ('dispatch.quick','opening.stage','opening.review','opening.cancel','opening.apply_cash','import.stage','import.commit','import.cancel','party.create','party.add_role','driver.configure','vehicle.create','presentation.create') then jsonb_build_object('digest',encode(sha256(convert_to(p::text,'UTF8')),'hex')) else p end) then return jsonb_build_object('status','conflict');end if;
 if jsonb_typeof(r.result->'id')='string' then result_id:=r.result->>'id';end if;
 return jsonb_build_object('status','confirmed','request_id',r.request_id,'action',r.action,'result_id',result_id,'recorded_at',r.created_at);
end $function$;
