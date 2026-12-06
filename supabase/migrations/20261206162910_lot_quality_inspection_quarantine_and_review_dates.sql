create table public.lot_quality_inspections(
 id uuid primary key default gen_random_uuid(),sequence_no bigint generated always as identity unique,
 organization_id uuid not null,lot_id uuid not null,inspected_on date not null,
 grade text not null check(length(grade) between 1 and 80),
 harvested_on date,review_due_on date not null,
 sample_kg numeric(12,3) not null check(sample_kg>0),
 defect_percent numeric(5,2) not null check(defect_percent between 0 and 100),
 temperature_c numeric(5,2) check(temperature_c between -50 and 80),
 outcome text not null check(outcome in ('conforming','hold')),hold_required boolean not null,
 note text not null check(length(note) between 5 and 500),
 created_by uuid not null references auth.users(id),created_at timestamptz not null default clock_timestamp(),
 unique(organization_id,id),unique(organization_id,lot_id,id),
 foreign key(organization_id,lot_id) references public.stock_lots(organization_id,id),
 check(harvested_on is null or harvested_on<=inspected_on),
 check(review_due_on>=inspected_on and review_due_on-inspected_on<=365),
 check(outcome<>'hold' or hold_required)
);
create index lot_quality_latest_idx on public.lot_quality_inspections(organization_id,lot_id,sequence_no desc);
create index lot_quality_actor_idx on public.lot_quality_inspections(created_by);
create table public.lot_quality_releases(
 id uuid primary key default gen_random_uuid(),organization_id uuid not null,lot_id uuid not null,inspection_id uuid not null,
 reason text not null check(length(reason) between 5 and 500),
 created_by uuid not null references auth.users(id),created_at timestamptz not null default clock_timestamp(),
 unique(organization_id,id),unique(organization_id,inspection_id),
 foreign key(organization_id,lot_id,inspection_id) references public.lot_quality_inspections(organization_id,lot_id,id)
);
create index lot_quality_release_lot_idx on public.lot_quality_releases(organization_id,lot_id,inspection_id);
create index lot_quality_release_actor_idx on public.lot_quality_releases(created_by);
alter table public.lot_quality_inspections enable row level security;
alter table public.lot_quality_releases enable row level security;
revoke all on public.lot_quality_inspections,public.lot_quality_releases from public,anon,authenticated;
grant select on public.lot_quality_inspections,public.lot_quality_releases to authenticated;
create policy quality_inspection_read on public.lot_quality_inspections for select to authenticated using(private.has_role(organization_id,array['owner','admin','logistics','accountant','commercial']));
create policy quality_release_read on public.lot_quality_releases for select to authenticated using(private.has_role(organization_id,array['owner','admin','logistics','accountant','commercial']));
create trigger quality_inspection_audit after insert on public.lot_quality_inspections for each row execute function private.audit_change();
create trigger quality_release_audit after insert on public.lot_quality_releases for each row execute function private.audit_change();
create function private.lot_quality_state(org uuid,lot uuid,day_value date) returns text language plpgsql stable security definer set search_path='' as $$
declare i public.lot_quality_inspections%rowtype;
begin
 if not private.has_role(org,array['owner','admin','logistics','accountant','commercial']) then raise exception 'not authorized' using errcode='42501';end if;
 if day_value is null then raise exception 'quality review date required' using errcode='22023';end if;
 select * into i from public.lot_quality_inspections where organization_id=org and lot_id=lot order by sequence_no desc limit 1;
 if not found then return 'unclassified';end if;
 if i.outcome='hold' or (i.hold_required and not exists(select 1 from public.lot_quality_releases where organization_id=org and inspection_id=i.id)) then return 'hold';end if;
 if i.review_due_on<day_value then return 'review_overdue';end if;
 return 'ready';
end $$;
revoke all on function private.lot_quality_state(uuid,uuid,date) from public,anon,authenticated;
grant execute on function private.lot_quality_state(uuid,uuid,date) to authenticated;
create function private.lot_quality_command(org uuid,req uuid,act text,p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();prior private.command_requests%rowtype;l public.stock_lots%rowtype;i public.lot_quality_inspections%rowtype;
 today date;harvest date;due date;grade_value text;note_value text;outcome_value text;sample numeric;defects numeric;temp numeric;held boolean;rid uuid;answer jsonb;
begin
 if actor is null or not private.has_role(org,array['owner','admin','logistics']) then raise exception 'not authorized' using errcode='42501';end if;
 if req is null or coalesce(act,'') not in ('quality.inspect','quality.release') or jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>8192 then raise exception 'invalid quality request' using errcode='22023';end if;
 if act='quality.release' and not private.has_role(org,array['owner','admin']) then raise exception 'not authorized' using errcode='42501';end if;
 select (clock_timestamp() at time zone timezone)::date into strict today from public.organizations where id=org for update;
 if not private.has_role(org,case when act='quality.release' then array['owner','admin'] else array['owner','admin','logistics'] end) then raise exception 'not authorized' using errcode='42501';end if;
 select * into prior from private.command_requests where organization_id=org and request_id=req;
 if found then if prior.actor_id<>actor or prior.action<>act or prior.payload<>p then raise exception 'idempotency key conflict' using errcode='23505';end if;return prior.result;end if;
 select * into strict l from public.stock_lots where organization_id=org and id=(p->>'lot_id')::uuid for update;
 note_value:=private.catalog_text(p->>'note',500,true);if length(note_value)<5 then raise exception 'quality note required' using errcode='22023';end if;
 select * into i from public.lot_quality_inspections where organization_id=org and lot_id=l.id order by sequence_no desc limit 1;
 if act='quality.inspect' then
  if (p-array['lot_id','expected_inspection_id','grade','harvested_on','review_due_on','sample_kg','defect_percent','temperature_c','outcome','note'])<>'{}'::jsonb or coalesce(p->>'outcome','') not in ('conforming','hold') then raise exception 'invalid quality request' using errcode='22023';end if;
  if nullif(p->>'expected_inspection_id','')::uuid is distinct from i.id then raise exception 'quality inspection changed' using errcode='22023';end if;
  if l.on_hand_kg<=0 or exists(select 1 from public.warehouse_transfers where organization_id=org and lot_id=l.id and status='pending') then raise exception 'quality inspection requires physical stock at warehouse' using errcode='22023';end if;
  if coalesce(p->>'review_due_on','')!~'^\d{4}-\d{2}-\d{2}$' or (coalesce(p->>'harvested_on','')<>'' and (p->>'harvested_on')!~'^\d{4}-\d{2}-\d{2}$') then raise exception 'invalid quality date' using errcode='22023';end if;
  due:=(p->>'review_due_on')::date;harvest:=nullif(p->>'harvested_on','')::date;
  if due<today or due>today+365 or harvest>today then raise exception 'invalid quality date' using errcode='22023';end if;
  grade_value:=private.catalog_text(p->>'grade',80,true);
  sample:=private.valid_qty(p->>'sample_kg');if sample>l.on_hand_kg then raise exception 'quality sample exceeds physical stock' using errcode='22023';end if;
  if coalesce(p->>'defect_percent','')!~'^[0-9]{1,3}(\.[0-9]{1,2})?$' or (p->>'defect_percent')::numeric not between 0 and 100 then raise exception 'invalid quality defect percent' using errcode='22023';end if;defects:=(p->>'defect_percent')::numeric;
  if coalesce(p->>'temperature_c','')<>'' then
   if (p->>'temperature_c')!~'^-?[0-9]{1,2}(\.[0-9]{1,2})?$' or (p->>'temperature_c')::numeric not between -50 and 80 then raise exception 'invalid quality temperature' using errcode='22023';end if;temp:=(p->>'temperature_c')::numeric;
  end if;
  outcome_value:=p->>'outcome';held:=outcome_value='hold' or private.lot_quality_state(org,l.id,today)='hold';
  insert into public.lot_quality_inspections(organization_id,lot_id,inspected_on,grade,harvested_on,review_due_on,sample_kg,defect_percent,temperature_c,outcome,hold_required,note,created_by)
  values(org,l.id,today,grade_value,harvest,due,sample,defects,temp,outcome_value,held,note_value,actor) returning id into rid;
 else
  if (p-array['lot_id','inspection_id','note'])<>'{}'::jsonb then raise exception 'invalid quality request' using errcode='22023';end if;
  if i.id is null or i.id is distinct from (p->>'inspection_id')::uuid or i.outcome<>'conforming' or not i.hold_required or i.review_due_on<today or private.lot_quality_state(org,l.id,today)<>'hold' then raise exception 'current conforming inspection required for release' using errcode='22023';end if;
  if i.created_by=actor then raise exception 'independent quality release required' using errcode='42501';end if;
  if l.on_hand_kg<=0 or exists(select 1 from public.warehouse_transfers where organization_id=org and lot_id=l.id and status='pending') then raise exception 'quality inspection requires physical stock at warehouse' using errcode='22023';end if;
  insert into public.lot_quality_releases(organization_id,lot_id,inspection_id,reason,created_by) values(org,l.id,i.id,note_value,actor) returning id into rid;
 end if;
 answer:=jsonb_build_object('id',rid);
 insert into private.command_requests(organization_id,request_id,actor_id,action,payload,result) values(org,req,actor,act,p,answer);return answer;
end $$;
revoke all on function private.lot_quality_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function private.lot_quality_command(uuid,uuid,text,jsonb) to authenticated;
create function public.lot_quality_command(org uuid,req uuid,act text,p jsonb) returns jsonb language sql security invoker set search_path='' as $$select private.lot_quality_command(org,req,act,p)$$;
revoke all on function public.lot_quality_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.lot_quality_command(uuid,uuid,text,jsonb) to authenticated;
create function private.guard_lot_quality_movement() returns trigger language plpgsql security invoker set search_path='' as $$
declare day_value date;today date;
begin
 if new.kind not in ('reserve','ship') then return new;end if;
 select (clock_timestamp() at time zone timezone)::date into strict today from public.organizations where id=new.organization_id;
 day_value:=today;
 if new.kind='reserve' then
  select greatest(d.scheduled_date,today) into strict day_value from public.dispatch_items i join public.dispatches d on d.organization_id=i.organization_id and d.id=i.dispatch_id where i.organization_id=new.organization_id and i.id=new.reference_id;
 end if;
 if private.lot_quality_state(new.organization_id,new.lot_id,day_value) not in ('unclassified','ready') then raise exception 'lot quality hold or review overdue' using errcode='22023';end if;
 return new;
end $$;
revoke all on function private.guard_lot_quality_movement() from public,anon,authenticated;
create trigger guard_lot_quality_movement before insert on public.stock_movements for each row execute function private.guard_lot_quality_movement();
create view public.lot_quality_status with(security_invoker=true) as
select l.organization_id,l.id lot_id,l.lot_code,l.branch_id,l.product_id,l.presentation_id,l.on_hand_qty,l.on_hand_kg,l.reserved_qty,
 i.id inspection_id,i.grade,i.harvested_on,i.inspected_on,i.review_due_on,i.sample_kg,i.defect_percent,i.temperature_c,i.outcome,i.hold_required,i.created_by inspection_actor,
 r.id release_id,private.lot_quality_state(l.organization_id,l.id,(statement_timestamp() at time zone o.timezone)::date) quality_state
from public.stock_lots l join public.organizations o on o.id=l.organization_id
left join lateral(select x.* from public.lot_quality_inspections x where x.organization_id=l.organization_id and x.lot_id=l.id order by sequence_no desc limit 1) i on true
left join public.lot_quality_releases r on r.organization_id=l.organization_id and r.inspection_id=i.id
where private.has_role(l.organization_id,array['owner','admin','logistics','accountant','commercial']);
revoke all on public.lot_quality_status from public,anon,authenticated;
grant select on public.lot_quality_status to authenticated;
create or replace view public.stock_lot_operability with(security_invoker=true) as
select l.id,l.organization_id,l.branch_id,l.product_id,l.presentation_id,l.lot_code,l.on_hand_qty,l.reserved_qty,l.on_hand_kg,l.reserved_kg,l.received_at,l.opening_batch_id is not null as is_opening,
(private.opening_lot_operable(l.organization_id,l.id) and private.warehouse_lot_available(l.organization_id,l.id) and q.quality_state in ('unclassified','ready')) as operable,q.review_due_on,q.quality_state
from public.stock_lots l join public.lot_quality_status q on q.organization_id=l.organization_id and q.lot_id=l.id;
create or replace view public.warehouse_lot_status with(security_invoker=true) as
select l.organization_id,l.id lot_id,l.lot_code,l.branch_id,l.product_id,l.presentation_id,l.on_hand_qty,l.on_hand_kg,l.reserved_qty,l.reserved_kg,
 (private.opening_lot_operable(l.organization_id,l.id) and private.warehouse_lot_available(l.organization_id,l.id) and q.quality_state in ('unclassified','ready')) operable,
 t.id pending_transfer_id,c.id pending_count_id
from public.stock_lots l join public.lot_quality_status q on q.organization_id=l.organization_id and q.lot_id=l.id
left join public.warehouse_transfers t on t.organization_id=l.organization_id and t.lot_id=l.id and t.status='pending'
left join public.warehouse_counts c on c.organization_id=l.organization_id and c.lot_id=l.id and c.status='pending'
where private.has_role(l.organization_id,array['owner','admin','logistics','accountant']);
CREATE OR REPLACE FUNCTION private.guard_dispatch_schedule()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare today date;check_day date;license_day date;
begin
 if new.status not in ('reserved','in_transit') then return new;end if;
 if tg_op='UPDATE' and new.status=old.status and new.scheduled_date=old.scheduled_date and new.driver_id=old.driver_id and new.vehicle_id=old.vehicle_id then return new;end if;
 select (clock_timestamp() at time zone timezone)::date into strict today from public.organizations where id=new.organization_id for update;
 check_day:=case when new.status='in_transit' then today else new.scheduled_date end;
 if exists(select 1 from public.dispatch_items i where i.organization_id=new.organization_id and i.dispatch_id=new.id and private.lot_quality_state(new.organization_id,i.lot_id,check_day) not in ('unclassified','ready')) then raise exception 'lot quality hold or review overdue' using errcode='22023';end if;
 if private.fleet_readiness(new.organization_id,new.vehicle_id,check_day)<>'ready' then raise exception 'fleet vehicle technically unavailable' using errcode='22023';end if;
 if new.status='in_transit' and new.scheduled_date>today then raise exception 'dispatch departure before scheduled date' using errcode='22023';end if;
 if exists(select 1 from public.logistics_resource_blocks b where b.organization_id=new.organization_id and b.active and check_day between b.start_date and b.end_date and (b.driver_id=new.driver_id or b.vehicle_id=new.vehicle_id)) then raise exception 'dispatch resource blocked' using errcode='22023';end if;
 if exists(select 1 from public.dispatches d where d.organization_id=new.organization_id and d.id<>new.id and (d.driver_id=new.driver_id or d.vehicle_id=new.vehicle_id) and (
 (d.status='reserved' and d.scheduled_date=check_day) or
 (d.status='in_transit' and (new.status='in_transit' or check_day<=today))
 )) then raise exception 'dispatch resource schedule conflict' using errcode='22023';end if;
 return new;
end $function$;
CREATE OR REPLACE FUNCTION private.warehouse_command(org uuid, req uuid, act text, p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid:=auth.uid();prior private.command_requests%rowtype;l public.stock_lots%rowtype;t public.warehouse_transfers%rowtype;c public.warehouse_counts%rowtype;
 rid uuid;dest uuid;expected int;note_value text;unit_value text;qty numeric;kg numeric;loss_qty numeric;loss_kg numeric;answer jsonb;outcome text;correction_key uuid;
begin
 if actor is null or not private.has_role(org,array['owner','admin','logistics']) then raise exception 'not authorized' using errcode='42501';end if;
 if req is null or coalesce(act,'') not in ('warehouse.transfer_start','warehouse.transfer_receive','warehouse.transfer_cancel','warehouse.count_record','warehouse.count_review') or jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>8192 then raise exception 'invalid warehouse request' using errcode='22023';end if;
 if act='warehouse.count_review' and not private.has_role(org,array['owner','admin']) then raise exception 'not authorized' using errcode='42501';end if;
 perform 1 from public.organizations where id=org for update;
 if not private.has_role(org,case when act='warehouse.count_review' then array['owner','admin'] else array['owner','admin','logistics'] end) then raise exception 'not authorized' using errcode='42501';end if;
 select * into prior from private.command_requests where organization_id=org and request_id=req;
 if found then if prior.actor_id<>actor or prior.action<>act or prior.payload<>p then raise exception 'idempotency key conflict' using errcode='23505';end if;return prior.result;end if;
 note_value:=private.catalog_text(p->>'note',500,true);if length(note_value)<5 then raise exception 'warehouse note required' using errcode='22023';end if;
 if act in ('warehouse.transfer_receive','warehouse.transfer_cancel','warehouse.count_review') then
  if coalesce(p->>'revision','')!~'^[1-9][0-9]{0,8}$' then raise exception 'invalid warehouse revision' using errcode='22023';end if;expected:=(p->>'revision')::int;
 end if;
 if act='warehouse.transfer_start' then
  if (p-array['lot_id','to_branch_id','note'])<>'{}'::jsonb then raise exception 'invalid warehouse request' using errcode='22023';end if;
  select * into strict l from public.stock_lots where organization_id=org and id=(p->>'lot_id')::uuid for update;
  dest:=(p->>'to_branch_id')::uuid;
  if dest=l.branch_id or not exists(select 1 from public.branches where organization_id=org and id=dest and active) then raise exception 'invalid transfer destination' using errcode='22023';end if;
  if not private.opening_lot_operable(org,l.id) or private.lot_quality_state(org,l.id,(select (clock_timestamp() at time zone timezone)::date from public.organizations where id=org)) not in ('unclassified','ready') or l.on_hand_qty<=0 or l.on_hand_kg<=0 or l.reserved_qty<>0 or l.reserved_kg<>0 then raise exception 'transfer requires unreserved operable stock' using errcode='22023';end if;
  -- Preserve the delivery-return origin: do not relocate lots with unresolved or live commercial deliveries.
  if exists(select 1 from public.dispatch_items i join public.dispatches d on d.organization_id=i.organization_id and d.id=i.dispatch_id where i.organization_id=org and i.lot_id=l.id and d.status in ('reserved','in_transit','delivered_with_exceptions')) then raise exception 'lot has unresolved dispatch history' using errcode='22023';end if;
  if exists(select 1 from public.stock_corrections where organization_id=org and lot_id=l.id and status='draft') or exists(select 1 from public.warehouse_counts where organization_id=org and lot_id=l.id and status='pending') then raise exception 'lot has pending reconciliation' using errcode='22023';end if;
  insert into public.warehouse_transfers(organization_id,lot_id,from_branch_id,to_branch_id,quantity,weight_kg,reason,created_by)
  values(org,l.id,l.branch_id,dest,l.on_hand_qty,l.on_hand_kg,note_value,actor) returning id into rid;
 elsif act in ('warehouse.transfer_receive','warehouse.transfer_cancel') then
  if (p-array['id','revision','note'])<>'{}'::jsonb then raise exception 'invalid warehouse request' using errcode='22023';end if;
  select * into strict t from public.warehouse_transfers where organization_id=org and id=(p->>'id')::uuid for update;
  if t.status<>'pending' or t.revision<>expected then raise exception 'warehouse revision changed' using errcode='22023';end if;
  if act='warehouse.transfer_receive' then
   if actor=t.created_by then raise exception 'independent transfer receipt required' using errcode='42501';end if;
   select * into strict l from public.stock_lots where organization_id=org and id=t.lot_id for update;
   if l.branch_id<>t.from_branch_id or l.on_hand_qty<>t.quantity or l.on_hand_kg<>t.weight_kg or l.reserved_qty<>0 or l.reserved_kg<>0 then raise exception 'transfer stock changed' using errcode='22023';end if;
   if not exists(select 1 from public.branches where organization_id=org and id=t.to_branch_id and active) then raise exception 'invalid transfer destination' using errcode='22023';end if;
   update public.stock_lots set branch_id=t.to_branch_id where organization_id=org and id=l.id;
  end if;
  update public.warehouse_transfers set status=case when act='warehouse.transfer_receive' then 'received' else 'cancelled' end,revision=revision+1,resolved_by=actor,resolved_at=clock_timestamp(),resolution_note=note_value where id=t.id returning id into rid;
 elsif act='warehouse.count_record' then
  if (p-array['lot_id','counted_qty','counted_kg','note'])<>'{}'::jsonb or coalesce(p->>'counted_qty','')!~'^[0-9]{1,9}(\.[0-9]{1,3})?$' or coalesce(p->>'counted_kg','')!~'^[0-9]{1,9}(\.[0-9]{1,3})?$' then raise exception 'invalid warehouse count' using errcode='22023';end if;
  select * into strict l from public.stock_lots where organization_id=org and id=(p->>'lot_id')::uuid for update;
  if exists(select 1 from public.warehouse_transfers where organization_id=org and lot_id=l.id and status='pending') then raise exception 'lot has pending warehouse transfer' using errcode='22023';end if;
  qty:=(p->>'counted_qty')::numeric;kg:=(p->>'counted_kg')::numeric;
  select unit into strict unit_value from public.presentations where organization_id=org and id=l.presentation_id;
  if (qty=0)<>(kg=0) or (unit_value in ('bag','crate','unit') and trunc(qty)<>qty) or (unit_value='kg' and qty<>kg) or (unit_value='tonne' and qty*1000<>kg) then raise exception 'invalid warehouse count' using errcode='22023';end if;
  insert into public.warehouse_counts(organization_id,lot_id,branch_id,expected_qty,expected_kg,counted_qty,counted_kg,note,created_by,movement_count)
  values(org,l.id,l.branch_id,l.on_hand_qty,l.on_hand_kg,qty,kg,note_value,actor,(select count(*) from public.stock_movements where organization_id=org and lot_id=l.id)) returning id into rid;
 else
  if (p-array['id','revision','decision','note'])<>'{}'::jsonb or coalesce(p->>'decision','') not in ('reconcile','apply_loss','reject') then raise exception 'invalid warehouse review' using errcode='22023';end if;
  select * into strict c from public.warehouse_counts where organization_id=org and id=(p->>'id')::uuid for update;
  if c.status<>'pending' or c.revision<>expected then raise exception 'warehouse revision changed' using errcode='22023';end if;
  if c.created_by=actor then raise exception 'independent count review required' using errcode='42501';end if;
  select * into strict l from public.stock_lots where organization_id=org and id=c.lot_id for update;
  if p->>'decision'<>'reject' and (l.branch_id<>c.branch_id or l.on_hand_qty<>c.expected_qty or l.on_hand_kg<>c.expected_kg or c.movement_count is distinct from (select count(*) from public.stock_movements m where m.organization_id=org and m.lot_id=l.id)) then raise exception 'count snapshot changed; recount required' using errcode='22023';end if;
  if p->>'decision'='reject' then outcome:='rejected';
  elsif p->>'decision'='reconcile' then outcome:=case when c.counted_qty=c.expected_qty and c.counted_kg=c.expected_kg then 'matched' else 'discrepancy' end;
  else
   loss_qty:=c.expected_qty-c.counted_qty;loss_kg:=c.expected_kg-c.counted_kg;
   if loss_qty<=0 or loss_kg<=0 then raise exception 'count loss must reduce quantity and weight' using errcode='22023';end if;
   -- Preserve the original count operator as preparer of the existing correction, not the reviewer.
   select unit into strict unit_value from public.presentations where organization_id=org and id=l.presentation_id;
   perform private.valid_qty(loss_qty::text,unit_value in ('bag','crate','unit'));perform private.valid_qty(loss_kg::text);
   insert into public.stock_corrections(organization_id,lot_id,kind,quantity,weight_kg,reason,created_by)
   values(org,l.id,'warehouse_loss',loss_qty,loss_kg,'Conteo físico '||c.id::text,c.created_by) returning id into correction_key;
   perform private.stock_cost_command(org,gen_random_uuid(),'correction.approve',jsonb_build_object('id',correction_key,'reason',note_value));
   outcome:='loss_applied';
  end if;
  update public.warehouse_counts set status=outcome,revision=revision+1,reviewed_by=actor,reviewed_at=clock_timestamp(),review_note=note_value,correction_id=correction_key where id=c.id returning id into rid;
 end if;
 answer:=jsonb_build_object('id',rid);
 insert into private.command_requests(organization_id,request_id,actor_id,action,payload,result) values(org,req,actor,act,p,answer);return answer;
end $function$;
