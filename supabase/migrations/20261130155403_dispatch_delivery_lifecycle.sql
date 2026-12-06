-- Multi-stop dispatches with transactional reservations, physical shipment and final delivery.
create table public.dispatches (
 id uuid primary key default gen_random_uuid(),organization_id uuid not null references public.organizations(id),
 branch_id uuid not null,driver_id uuid not null,vehicle_id uuid not null,
 driver_name_snapshot text not null,vehicle_plate_snapshot text not null,capacity_kg_snapshot numeric(14,3) not null check(capacity_kg_snapshot>0),
 scheduled_date date not null,reference text,notes text,
 status text not null default 'reserved' check(status in ('reserved','in_transit','delivered','delivered_with_exceptions','cancelled')),
 departed_at timestamptz,completed_at timestamptz,cancel_reason text,
 created_by uuid not null references auth.users(id),created_at timestamptz not null default now(),
 unique(organization_id,id),
 foreign key(organization_id,branch_id) references public.branches(organization_id,id),
 foreign key(organization_id,driver_id) references public.driver_profiles(organization_id,party_id),
 foreign key(organization_id,vehicle_id) references public.vehicles(organization_id,id)
);
create unique index dispatch_vehicle_active_idx on public.dispatches(organization_id,vehicle_id) where status in ('reserved','in_transit');
create unique index dispatch_driver_active_idx on public.dispatches(organization_id,driver_id) where status in ('reserved','in_transit');
create index dispatch_driver_idx on public.dispatches(organization_id,driver_id);
create index dispatch_vehicle_idx on public.dispatches(organization_id,vehicle_id);
create index dispatch_branch_idx on public.dispatches(organization_id,branch_id);
create index dispatch_actor_idx on public.dispatches(created_by);
create table public.dispatch_stops (
 id uuid primary key default gen_random_uuid(),organization_id uuid not null,dispatch_id uuid not null,
 sequence_no integer not null check(sequence_no between 1 and 50),customer_id uuid not null,
 destination text not null check(length(trim(destination)) between 1 and 300),contact_name text not null check(length(trim(contact_name)) between 1 and 180),
 contact_phone text not null check(length(trim(contact_phone)) between 3 and 40),
 unloading_rate numeric(18,4) check(unloading_rate>=0 and unloading_rate<1000000000000),
 unloading_unit text check(unloading_unit in ('bag','kg','tonne','crate','unit','trip')),
 check((unloading_rate is null)=(unloading_unit is null)),
 unique(organization_id,id),unique(organization_id,dispatch_id,id),unique(organization_id,dispatch_id,sequence_no),
 foreign key(organization_id,dispatch_id) references public.dispatches(organization_id,id),
 foreign key(organization_id,customer_id) references public.parties(organization_id,id)
);
create index dispatch_stops_customer_idx on public.dispatch_stops(organization_id,customer_id);
create table public.dispatch_items (
 id uuid primary key default gen_random_uuid(),organization_id uuid not null,dispatch_id uuid not null,stop_id uuid not null,
 sale_line_id uuid not null,lot_id uuid not null,product_id uuid not null,presentation_id uuid not null,
 quantity numeric(14,3) not null check(quantity>0 and quantity<1000000000),weight_kg numeric(14,3) not null check(weight_kg>0 and weight_kg<1000000000),
 unique(organization_id,id),unique(organization_id,dispatch_id,id),
 unique(organization_id,dispatch_id,stop_id,sale_line_id,lot_id),
 foreign key(organization_id,dispatch_id,stop_id) references public.dispatch_stops(organization_id,dispatch_id,id),
 foreign key(organization_id,sale_line_id,product_id,presentation_id) references public.sale_lines(organization_id,id,product_id,presentation_id),
 foreign key(organization_id,lot_id,product_id,presentation_id) references public.stock_lots(organization_id,id,product_id,presentation_id)
);
create index dispatch_items_stop_idx on public.dispatch_items(organization_id,dispatch_id,stop_id);
create index dispatch_items_sale_idx on public.dispatch_items(organization_id,sale_line_id,product_id,presentation_id);
create index dispatch_items_lot_idx on public.dispatch_items(organization_id,lot_id,product_id,presentation_id);
create table public.delivery_results (
 id uuid primary key default gen_random_uuid(),organization_id uuid not null,dispatch_id uuid not null,item_id uuid not null,
 accepted_qty numeric(14,3) not null check(accepted_qty>=0 and accepted_qty<1000000000),
 rejected_qty numeric(14,3) not null check(rejected_qty>=0 and rejected_qty<1000000000),
 missing_qty numeric(14,3) not null check(missing_qty>=0 and missing_qty<1000000000),
 receiver_name text not null check(length(trim(receiver_name)) between 1 and 180),notes text,
 recorded_by uuid not null references auth.users(id),recorded_at timestamptz not null default now(),
 check(rejected_qty+missing_qty=0 or length(trim(coalesce(notes,'')))>0),
 unique(organization_id,item_id),
 foreign key(organization_id,dispatch_id,item_id) references public.dispatch_items(organization_id,dispatch_id,id)
);
create index delivery_results_dispatch_idx on public.delivery_results(organization_id,dispatch_id,item_id);
create index delivery_results_actor_idx on public.delivery_results(recorded_by);
do $$ declare t text; begin
 foreach t in array array['dispatches','dispatch_stops','dispatch_items','delivery_results'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('revoke all on public.%I from public,anon,authenticated',t);
  execute format('grant select on public.%I to authenticated',t);
  execute format('create policy tenant_read on public.%I for select to authenticated using (private.has_role(organization_id,array[''owner'',''admin'',''commercial'',''logistics'',''accountant'']))',t);
  execute format('create trigger audit_change after insert or update or delete on public.%I for each row execute function private.audit_change()',t);
 end loop;
end $$;
create function private.delivery_qty(v text, whole boolean) returns numeric language plpgsql immutable set search_path='' as $$
begin
 if v is not null and v ~ '^0+(\.0{1,3})?$' then return 0; end if;
 return private.valid_qty(v,whole);
end $$;
revoke all on function private.delivery_qty(text,boolean) from public,anon,authenticated;
create function private.logistics_command(org uuid, act text, p jsonb) returns jsonb
 language plpgsql security invoker set search_path='' as $$
declare actor uuid:=auth.uid(); trip uuid; stop_id_value uuid; item_id_value uuid; branch uuid; driver uuid; vehicle uuid; customer uuid;
 driver_name text; truck public.vehicles%rowtype; dispatch public.dispatches%rowtype; lot public.stock_lots%rowtype; sale public.sale_lines%rowtype;
 item public.dispatch_items%rowtype; stop_json jsonb; item_json jsonb; qty numeric; kg numeric; total_kg numeric:=0; seq integer:=0;
 accepted numeric; rejected numeric; missing numeric; unit_type text; item_count integer:=0;
begin
 if actor is null or not private.has_role(org,array['owner','admin','logistics']) then raise exception 'not authorized' using errcode='42501'; end if;
 if act='dispatch.create' then
  branch:=(p->>'branch_id')::uuid; driver:=(p->>'driver_id')::uuid; vehicle:=(p->>'vehicle_id')::uuid;
  if not exists(select 1 from public.branches where organization_id=org and id=branch and active) then raise exception 'invalid branch'; end if;
  select t.display_name into strict driver_name from public.driver_profiles d join public.parties t on t.organization_id=d.organization_id and t.id=d.party_id
  join public.party_roles r on r.organization_id=d.organization_id and r.party_id=d.party_id and r.role='driver'
  where d.organization_id=org and d.party_id=driver and d.active and t.active and (d.license_expires_on is null or d.license_expires_on>=(p->>'scheduled_date')::date);
  select * into strict truck from public.vehicles where organization_id=org and id=vehicle and active;
  if truck.capacity_kg is null then raise exception 'vehicle capacity is required'; end if;
  if jsonb_typeof(p->'stops') is distinct from 'array' or jsonb_array_length(p->'stops') not between 1 and 50 then raise exception '1 to 50 stops required'; end if;
  insert into public.dispatches(organization_id,branch_id,driver_id,vehicle_id,driver_name_snapshot,vehicle_plate_snapshot,capacity_kg_snapshot,scheduled_date,reference,notes,created_by)
  values(org,branch,driver,vehicle,driver_name,truck.plate,truck.capacity_kg,(p->>'scheduled_date')::date,nullif(trim(p->>'reference'),''),nullif(trim(p->>'notes'),''),actor) returning id into trip;
  for stop_json in select value from jsonb_array_elements(p->'stops') loop
   seq:=seq+1; customer:=(stop_json->>'customer_id')::uuid;
   if not exists(select 1 from public.parties where organization_id=org and id=customer and active) then raise exception 'invalid destination customer'; end if;
   if jsonb_typeof(stop_json->'items') is distinct from 'array' or jsonb_array_length(stop_json->'items') not between 1 and 100 then raise exception '1 to 100 items per stop required'; end if;
   insert into public.dispatch_stops(organization_id,dispatch_id,sequence_no,customer_id,destination,contact_name,contact_phone,unloading_rate,unloading_unit)
   values(org,trip,seq,customer,trim(stop_json->>'destination'),trim(stop_json->>'contact_name'),trim(stop_json->>'contact_phone'),private.valid_price(stop_json->>'unloading_rate'),stop_json->>'unloading_unit') returning id into stop_id_value;
   for item_json in select value from jsonb_array_elements(stop_json->'items') loop
    item_count:=item_count+1; if item_count>500 then raise exception 'too many items'; end if;
    select * into strict sale from public.sale_lines where organization_id=org and id=(item_json->>'sale_line_id')::uuid for update;
    if not exists(select 1 from public.sale_orders where organization_id=org and id=sale.sale_id and customer_id=customer and status='open') then raise exception 'sale is not open for this customer'; end if;
    select * into strict lot from public.stock_lots where organization_id=org and id=(item_json->>'lot_id')::uuid for update;
    if lot.branch_id<>branch or lot.product_id<>sale.product_id or lot.presentation_id<>sale.presentation_id then raise exception 'lot does not match order or branch'; end if;
    select unit into strict unit_type from public.presentations where organization_id=org and id=lot.presentation_id;
    qty:=private.valid_qty(item_json->>'quantity',unit_type in ('bag','crate','unit')); kg:=private.valid_qty(item_json->>'weight_kg');
    if (unit_type='kg' and qty<>kg) or (unit_type='tonne' and qty*1000<>kg) then raise exception 'weight inconsistent with presentation'; end if;
    if qty>lot.on_hand_qty-lot.reserved_qty or kg>lot.on_hand_kg-lot.reserved_kg then raise exception 'insufficient available stock'; end if;
    if (qty=lot.on_hand_qty-lot.reserved_qty) is distinct from (kg=lot.on_hand_kg-lot.reserved_kg) then raise exception 'allocation would strand quantity or weight'; end if;
    if qty>sale.ordered_qty-sale.reserved_qty-sale.shipped_qty then raise exception 'allocation exceeds order'; end if;
    total_kg:=total_kg+kg; if total_kg>truck.capacity_kg then raise exception 'vehicle capacity exceeded'; end if;
    insert into public.dispatch_items(organization_id,dispatch_id,stop_id,sale_line_id,lot_id,product_id,presentation_id,quantity,weight_kg)
    values(org,trip,stop_id_value,sale.id,lot.id,lot.product_id,lot.presentation_id,qty,kg) returning id into item_id_value;
    update public.stock_lots set reserved_qty=reserved_qty+qty,reserved_kg=reserved_kg+kg where organization_id=org and id=lot.id;
    update public.sale_lines set reserved_qty=reserved_qty+qty where organization_id=org and id=sale.id;
    insert into public.stock_movements(organization_id,lot_id,kind,quantity,weight_kg,reference_id,actor_id) values(org,lot.id,'reserve',qty,kg,item_id_value,actor);
   end loop;
  end loop;
  return jsonb_build_object('id',trip,'items',item_count,'weight_kg',total_kg);
 end if;
 trip:=(p->>'id')::uuid;
 select * into strict dispatch from public.dispatches where organization_id=org and id=trip for update;
 if act in ('dispatch.depart','dispatch.cancel') then
  if dispatch.status<>'reserved' then raise exception 'dispatch must be reserved'; end if;
  if act='dispatch.cancel' and length(trim(coalesce(p->>'reason','')))=0 then raise exception 'cancellation reason required'; end if;
  if act='dispatch.depart' then
   if not exists(select 1 from public.driver_profiles d join public.parties t on t.organization_id=d.organization_id and t.id=d.party_id where d.organization_id=org and d.party_id=dispatch.driver_id and d.active and t.active and (d.license_expires_on is null or d.license_expires_on>=(now() at time zone (select timezone from public.organizations where id=org))::date)) then raise exception 'driver unavailable'; end if;
   if not exists(select 1 from public.vehicles where organization_id=org and id=dispatch.vehicle_id and active and capacity_kg >= (select sum(weight_kg) from public.dispatch_items where organization_id=org and dispatch_id=trip)) then raise exception 'vehicle unavailable or capacity changed'; end if;
  end if;
  for item in select * from public.dispatch_items where organization_id=org and dispatch_id=trip order by id loop
   update public.stock_lots set reserved_qty=reserved_qty-item.quantity,reserved_kg=reserved_kg-item.weight_kg,
     on_hand_qty=on_hand_qty-case when act='dispatch.depart' then item.quantity else 0 end,
     on_hand_kg=on_hand_kg-case when act='dispatch.depart' then item.weight_kg else 0 end
   where organization_id=org and id=item.lot_id;
   update public.sale_lines set reserved_qty=reserved_qty-item.quantity,shipped_qty=shipped_qty+case when act='dispatch.depart' then item.quantity else 0 end
   where organization_id=org and id=item.sale_line_id;
   insert into public.stock_movements(organization_id,lot_id,kind,quantity,weight_kg,reference_id,actor_id)
   values(org,item.lot_id,case when act='dispatch.depart' then 'ship' else 'release' end,item.quantity,item.weight_kg,item.id,actor);
  end loop;
  update public.dispatches set status=case when act='dispatch.depart' then 'in_transit' else 'cancelled' end,
   departed_at=case when act='dispatch.depart' then now() else null end,cancel_reason=case when act='dispatch.cancel' then trim(p->>'reason') else null end
  where organization_id=org and id=trip;
  return jsonb_build_object('id',trip);
 elsif act='dispatch.deliver' then
  if dispatch.status<>'in_transit' then raise exception 'dispatch must be in transit'; end if;
  select * into strict item from public.dispatch_items where organization_id=org and dispatch_id=trip and id=(p->>'item_id')::uuid;
  select unit into strict unit_type from public.presentations where organization_id=org and id=item.presentation_id;
  accepted:=private.delivery_qty(p->>'accepted_qty',unit_type in ('bag','crate','unit'));
  rejected:=private.delivery_qty(p->>'rejected_qty',unit_type in ('bag','crate','unit'));
  missing:=private.delivery_qty(p->>'missing_qty',unit_type in ('bag','crate','unit'));
  if accepted+rejected+missing<>item.quantity then raise exception 'delivery quantities must reconcile'; end if;
  insert into public.delivery_results(organization_id,dispatch_id,item_id,accepted_qty,rejected_qty,missing_qty,receiver_name,notes,recorded_by)
  values(org,trip,item.id,accepted,rejected,missing,trim(p->>'receiver_name'),nullif(trim(p->>'notes'),''),actor) returning id into item_id_value;
  if not exists(select 1 from public.dispatch_items di where di.organization_id=org and di.dispatch_id=trip and not exists(select 1 from public.delivery_results dr where dr.organization_id=org and dr.item_id=di.id)) then
   update public.dispatches set status=case when exists(select 1 from public.delivery_results where organization_id=org and dispatch_id=trip and rejected_qty+missing_qty>0) then 'delivered_with_exceptions' else 'delivered' end,completed_at=now() where organization_id=org and id=trip;
  end if;
  return jsonb_build_object('id',item_id_value,'dispatch_id',trip);
 else raise exception 'unsupported logistics command' using errcode='22023';
 end if;
end $$;
revoke all on function private.logistics_command(uuid,text,jsonb) from public,anon,authenticated;
create or replace function private.execute_operation(org uuid, req uuid, act text, p jsonb) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); existing private.command_requests%rowtype; answer jsonb; begin
 if actor is null or not private.has_role(org,array['owner','admin','commercial','logistics']) then raise exception 'not authorized' using errcode='42501'; end if;
 if req is null or act is null or jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>262144 then raise exception 'invalid command' using errcode='22023'; end if;
 perform 1 from public.organizations where id=org for update;
 if not found then raise exception 'not authorized' using errcode='42501'; end if;
 -- Validate current permission even for a replay.
 if act like 'dispatch.%' and not private.has_role(org,array['owner','admin','logistics']) then raise exception 'not authorized' using errcode='42501'; end if;
 if act like 'purchase.%' or act like 'sale.%' then
  if not private.has_role(org,array['owner','admin','commercial']) then raise exception 'not authorized' using errcode='42501'; end if;
 end if;
 select * into existing from private.command_requests where organization_id=org and request_id=req;
 if found then
  if existing.actor_id<>actor or existing.action<>act or existing.payload<>p then raise exception 'idempotency key conflict' using errcode='23505'; end if;
  return existing.result;
 end if;
 if act='sale.close' and exists(select 1 from public.sale_lines sl join public.dispatch_items di on di.organization_id=sl.organization_id and di.sale_line_id=sl.id join public.dispatches d on d.organization_id=di.organization_id and d.id=di.dispatch_id left join public.delivery_results dr on dr.organization_id=di.organization_id and dr.item_id=di.id where sl.organization_id=org and sl.sale_id=(p->>'id')::uuid and d.status<>'cancelled' and (dr.id is null or dr.accepted_qty<>di.quantity)) then
  raise exception 'sale has undelivered or unresolved quantities';
 end if;
 if act like 'dispatch.%' then answer:=private.logistics_command(org,act,p); else answer:=private.commercial_command(org,act,p); end if;
 insert into private.command_requests(organization_id,request_id,actor_id,action,payload,result) values(org,req,actor,act,p,answer);
 return answer;
end $$;
