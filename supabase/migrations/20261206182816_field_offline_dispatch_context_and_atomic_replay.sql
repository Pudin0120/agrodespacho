create function private.field_dispatch_context(org uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare actor uuid:=auth.uid();today date;
begin
 if actor is null or not private.has_role(org,array['owner','admin','logistics']) then raise exception 'not authorized' using errcode='42501';end if;
 select (statement_timestamp() at time zone timezone)::date into strict today from public.organizations where id=org;
 return jsonb_build_object('version',1,'organization_id',org,'actor_id',actor,'captured_at',statement_timestamp(),'today',today,'can_trade',private.has_role(org,array['owner','admin']),
 'branches',coalesce((select jsonb_agg(to_jsonb(q)) from (select id,name from public.branches where organization_id=org and active order by name,id limit 100)q),'[]'),
 'drivers',coalesce((select jsonb_agg(to_jsonb(q)) from (select d.party_id id,p.display_name label,d.revision::text revision,p.revision::text party_revision,d.license_expires_on from public.driver_profiles d join public.parties p on p.organization_id=d.organization_id and p.id=d.party_id where d.organization_id=org and d.active and p.active and d.license_expires_on>=today order by p.display_name,d.party_id limit 200)q),'[]'),
 'vehicles',coalesce((select jsonb_agg(to_jsonb(q)) from (select id,plate label,revision::text revision,capacity_kg::text capacity_kg from public.vehicles where organization_id=org and active order by plate,id limit 200)q),'[]'),
 'destinations',coalesce((select jsonb_agg(to_jsonb(q)) from (select id,label,customer_id,revision::text revision from public.dispatch_destination_status where organization_id=org and usable order by label,id limit 200)q),'[]'),
 'lots',coalesce((select jsonb_agg(to_jsonb(q)) from (select l.id,l.branch_id,l.product_id,l.presentation_id,l.lot_code,p.name product_name,s.name presentation_name,s.unit,(l.on_hand_qty-l.reserved_qty)::text available_qty,(l.on_hand_kg-l.reserved_kg)::text available_kg,l.review_due_on from public.stock_lot_operability l join public.products p on p.organization_id=l.organization_id and p.id=l.product_id join public.presentations s on s.organization_id=l.organization_id and s.id=l.presentation_id where l.organization_id=org and l.operable and l.on_hand_qty>l.reserved_qty and l.on_hand_kg>l.reserved_kg and p.active and s.active order by l.review_due_on nulls last,l.id limit 300)q),'[]'),
 'sales',coalesce((select jsonb_agg(to_jsonb(q)) from (select sl.id,so.customer_id,sl.product_id,sl.presentation_id,(sl.ordered_qty-sl.reserved_qty-sl.shipped_qty)::text available_qty from public.sale_lines sl join public.sale_orders so on so.organization_id=sl.organization_id and so.id=sl.sale_id where sl.organization_id=org and so.status='open' and sl.ordered_qty>sl.reserved_qty+sl.shipped_qty order by so.business_date desc,sl.id limit 200)q),'[]'));
end $$;
revoke all on function private.field_dispatch_context(uuid) from public,anon,authenticated;
grant execute on function private.field_dispatch_context(uuid) to authenticated;
create function public.field_dispatch_context(org uuid) returns jsonb language sql stable security invoker set search_path='' as $$select private.field_dispatch_context(org)$$;
revoke all on function public.field_dispatch_context(uuid) from public,anon,authenticated;
grant execute on function public.field_dispatch_context(uuid) to authenticated;
create function private.field_dispatch_command(org uuid,req uuid,expected_actor uuid,p jsonb,receipt_only boolean default false) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();prior private.command_requests%rowtype;digest_value jsonb;d public.dispatch_destinations%rowtype;driver public.driver_profiles%rowtype;v public.vehicles%rowtype;party_rev bigint;today date;mode_value text;pricing_value text;item jsonb;items jsonb:='[]';result jsonb;
begin
 if actor is null or actor is distinct from expected_actor or not private.has_role(org,array['owner','admin','logistics']) then raise exception 'not authorized' using errcode='42501';end if;
 if req is null or receipt_only is null or jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>16000 then raise exception 'invalid field dispatch' using errcode='22023';end if;
 if not receipt_only then
  select (clock_timestamp() at time zone timezone)::date into strict today from public.organizations where id=org for update;
  if not private.has_role(org,array['owner','admin','logistics']) then raise exception 'not authorized' using errcode='42501';end if;
 end if;
 digest_value:=jsonb_build_object('digest',encode(sha256(convert_to(p::text,'UTF8')),'hex'));
 select * into prior from private.command_requests where organization_id=org and request_id=req;
 if found then
  if prior.actor_id<>actor or prior.action<>'field.dispatch' or prior.payload<>digest_value then raise exception 'idempotency key conflict' using errcode='23505';end if;
  return prior.result;
 end if;
 if receipt_only then return jsonb_build_object('status','unknown');end if;
 if (p-array['branch_id','driver_id','driver_revision','party_revision','vehicle_id','vehicle_revision','destination_id','destination_revision','scheduled_date','mode','pricing','items'])<>'{}'::jsonb or jsonb_typeof(p->'items') is distinct from 'array' or jsonb_array_length(p->'items') not between 1 and 10 or coalesce(p->>'scheduled_date','')!~'^\d{4}-\d{2}-\d{2}$' then raise exception 'invalid field dispatch' using errcode='22023';end if;
 mode_value:=p->>'mode';pricing_value:=p->>'pricing';
 if coalesce(mode_value,'') not in ('existing','new') or (mode_value='new' and coalesce(pricing_value,'') not in ('fixed','open')) then raise exception 'invalid field dispatch' using errcode='22023';end if;
 if mode_value='new' and not private.has_role(org,array['owner','admin']) then raise exception 'not authorized' using errcode='42501';end if;
 select * into strict d from public.dispatch_destinations where organization_id=org and id=(p->>'destination_id')::uuid and active;
 select * into strict driver from public.driver_profiles where organization_id=org and party_id=(p->>'driver_id')::uuid and active;
 select revision into strict party_rev from public.parties where organization_id=org and id=driver.party_id and active;
 select * into strict v from public.vehicles where organization_id=org and id=(p->>'vehicle_id')::uuid and active;
 if d.revision::text is distinct from p->>'destination_revision' or driver.revision::text is distinct from p->>'driver_revision' or party_rev::text is distinct from p->>'party_revision' or v.revision::text is distinct from p->>'vehicle_revision' then raise exception 'field dispatch catalog changed' using errcode='22023';end if;
 for item in select value from jsonb_array_elements(p->'items') loop
  if jsonb_typeof(item) is distinct from 'object' or (mode_value='new' and (item-array['lot_id','quantity','weight_kg','unit_price'])<>'{}'::jsonb) or (mode_value='existing' and (item-array['lot_id','sale_line_id','quantity','weight_kg'])<>'{}'::jsonb) then raise exception 'invalid field cargo' using errcode='22023';end if;
  items:=items||jsonb_build_array(item);
 end loop;
 result:=private.quick_dispatch(org,gen_random_uuid(),jsonb_build_object('branch_id',p->>'branch_id','driver_id',driver.party_id,'vehicle_id',v.id,'scheduled_date',p->>'scheduled_date','reference','CAMPO-'||req::text,'stops',jsonb_build_array(jsonb_build_object('customer_id',d.customer_id,'destination',d.destination,'contact_name',d.contact_name,'contact_phone',d.contact_phone,'mode',mode_value,'pricing',pricing_value,'items',items))));
 result:=jsonb_build_object('status','committed','id',result->>'id');
 insert into private.command_requests(organization_id,request_id,actor_id,action,payload,result) values(org,req,actor,'field.dispatch',digest_value,result);
 return result;
end $$;
revoke all on function private.field_dispatch_command(uuid,uuid,uuid,jsonb,boolean) from public,anon,authenticated;
grant execute on function private.field_dispatch_command(uuid,uuid,uuid,jsonb,boolean) to authenticated;
create function public.field_dispatch_command(org uuid,req uuid,expected_actor uuid,p jsonb,receipt_only boolean default false) returns jsonb language sql security invoker set search_path='' as $$select private.field_dispatch_command(org,req,expected_actor,p,receipt_only)$$;
revoke all on function public.field_dispatch_command(uuid,uuid,uuid,jsonb,boolean) from public,anon,authenticated;
grant execute on function public.field_dispatch_command(uuid,uuid,uuid,jsonb,boolean) to authenticated;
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
 if act is not null and (r.action is distinct from act or r.payload is distinct from case when r.action in ('destination.create','destination.edit','destination.archive','route.create','route.from_dispatch','route.edit','route.archive','dispatch.quick','field.dispatch','opening.stage','opening.review','opening.cancel','opening.apply_cash','import.stage','import.commit','import.cancel','party.create','party.add_role','driver.configure','vehicle.create','presentation.create') then jsonb_build_object('digest',encode(sha256(convert_to(p::text,'UTF8')),'hex')) when r.action like 'identity.%' then jsonb_build_object('digest',encode(sha256(convert_to(p::text,'UTF8')),'hex')) when r.action='ocr.complete' then jsonb_build_object('id',p->'id','digest',encode(sha256(convert_to(p::text,'UTF8')),'hex')) else p end) then return jsonb_build_object('status','conflict');end if;
 if jsonb_typeof(r.result->'id')='string' then result_id:=r.result->>'id';end if;
 return jsonb_build_object('status','confirmed','request_id',r.request_id,'action',r.action,'result_id',result_id,'recorded_at',r.created_at);
end $function$;
