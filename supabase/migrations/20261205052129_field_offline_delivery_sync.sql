-- A deliberately narrow offline projection: no names, contacts, plates, prices or files.
create function private.field_context(org uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare actor uuid:=auth.uid(); items jsonb;
begin
 if actor is null or not private.has_role(org,array['owner','admin','logistics']) then raise exception 'not authorized' using errcode='42501';end if;
 select coalesce(jsonb_agg(to_jsonb(q) order by q.scheduled_date,q.dispatch_id,q.item_id),'[]'::jsonb) into items from (
 select i.id as item_id,i.dispatch_id,i.quantity::text as quantity,p.unit,d.scheduled_date,s.sequence_no as stop_number
 from public.dispatch_items i join public.dispatches d on d.organization_id=i.organization_id and d.id=i.dispatch_id
 join public.presentations p on p.organization_id=i.organization_id and p.id=i.presentation_id
 join public.dispatch_stops s on s.organization_id=i.organization_id and s.id=i.stop_id
 where i.organization_id=org and d.status='in_transit' and not exists(select 1 from public.delivery_results r where r.organization_id=org and r.item_id=i.id)
 order by d.scheduled_date,i.dispatch_id,i.id limit 200
 )q;
 return jsonb_build_object('version',1,'organization_id',org,'actor_id',actor,'captured_at',now(),'items',items);
end $$;
create function private.field_delivery(org uuid,req uuid,expected_actor uuid,expected_quantity text,p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); prior private.command_requests%rowtype; item public.dispatch_items%rowtype; trip_status text; payload jsonb;
begin
 if actor is null or actor is distinct from expected_actor or not private.has_role(org,array['owner','admin','logistics']) then raise exception 'not authorized' using errcode='42501';end if;
 if req is null or jsonb_typeof(p) is distinct from 'object' or (p-array['id','item_id','accepted_qty','rejected_qty','missing_qty','receiver_name','notes'])<>'{}'::jsonb or octet_length(p::text)>8192 then raise exception 'invalid field payload' using errcode='22023';end if;
 if expected_quantity is null or expected_quantity!~'^[0-9]{1,9}(\.[0-9]{1,3})?$' then raise exception 'invalid snapshot quantity' using errcode='22023';end if;
 if length(trim(coalesce(p->>'receiver_name',''))) not between 1 and 150 or length(coalesce(p->>'notes',''))>1000 then raise exception 'invalid receiver or notes' using errcode='22023';end if;
 perform 1 from public.organizations where id=org for update;
 if not found then raise exception 'not authorized' using errcode='42501';end if;
 if not private.has_role(org,array['owner','admin','logistics']) then raise exception 'not authorized' using errcode='42501';end if;
 payload:=jsonb_build_object('id',(p->>'id')::uuid,'item_id',(p->>'item_id')::uuid,'accepted_qty',p->>'accepted_qty','rejected_qty',p->>'rejected_qty','missing_qty',p->>'missing_qty','receiver_name',trim(p->>'receiver_name'),'notes',nullif(trim(p->>'notes'),''));
 select * into prior from private.command_requests where organization_id=org and request_id=req;
 if found then
  if prior.actor_id<>actor or prior.action<>'dispatch.deliver' or prior.payload<>payload then raise exception 'idempotency key conflict' using errcode='23505';end if;
  return prior.result;
 end if;
 select * into strict item from public.dispatch_items where organization_id=org and id=(p->>'item_id')::uuid and dispatch_id=(p->>'id')::uuid;
 if item.quantity<>expected_quantity::numeric then raise exception 'field snapshot conflict' using errcode='P0001';end if;
 if exists(select 1 from public.delivery_results where organization_id=org and item_id=item.id) then raise exception 'field item already delivered' using errcode='23505';end if;
 select status into strict trip_status from public.dispatches where organization_id=org and id=item.dispatch_id;
 if trip_status<>'in_transit' then raise exception 'field snapshot conflict' using errcode='P0001';end if;
 return private.execute_operation(org,req,'dispatch.deliver',payload);
end $$;
create function private.field_receipt(org uuid,req uuid,expected_actor uuid,item_key uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare actor uuid:=auth.uid(); prior private.command_requests%rowtype;
begin
 if actor is null or actor is distinct from expected_actor or not private.has_role(org,array['owner','admin','logistics']) then raise exception 'not authorized' using errcode='42501';end if;
 select * into prior from private.command_requests where organization_id=org and request_id=req;
 if not found then return jsonb_build_object('status','unknown');end if;
 if prior.actor_id<>actor or prior.action<>'dispatch.deliver' or prior.payload->>'item_id' is distinct from item_key::text then raise exception 'idempotency key conflict' using errcode='23505';end if;
 return jsonb_build_object('status','committed','id',prior.result->>'id');
end $$;
revoke all on function private.field_context(uuid),private.field_delivery(uuid,uuid,uuid,text,jsonb),private.field_receipt(uuid,uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function private.field_context(uuid),private.field_delivery(uuid,uuid,uuid,text,jsonb),private.field_receipt(uuid,uuid,uuid,uuid) to authenticated;
create function public.field_context(org uuid) returns jsonb language sql stable security invoker set search_path='' as $$select private.field_context(org)$$;
create function public.field_delivery(org uuid,req uuid,expected_actor uuid,expected_quantity text,p jsonb) returns jsonb language sql security invoker set search_path='' as $$select private.field_delivery(org,req,expected_actor,expected_quantity,p)$$;
create function public.field_receipt(org uuid,req uuid,expected_actor uuid,item_key uuid) returns jsonb language sql stable security invoker set search_path='' as $$select private.field_receipt(org,req,expected_actor,item_key)$$;
revoke all on function public.field_context(uuid),public.field_delivery(uuid,uuid,uuid,text,jsonb),public.field_receipt(uuid,uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.field_context(uuid),public.field_delivery(uuid,uuid,uuid,text,jsonb),public.field_receipt(uuid,uuid,uuid,uuid) to authenticated;