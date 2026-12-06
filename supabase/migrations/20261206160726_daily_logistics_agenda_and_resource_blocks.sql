create table public.logistics_resource_blocks(
 id uuid primary key default gen_random_uuid(),organization_id uuid not null references public.organizations(id),
 driver_id uuid,vehicle_id uuid,
 start_date date not null,end_date date not null,
 reason text not null check(length(reason) between 5 and 500),
 active boolean not null default true,revision int not null default 1 check(revision>0),
 created_by uuid not null references auth.users(id),created_at timestamptz not null default clock_timestamp(),
 released_by uuid references auth.users(id),released_at timestamptz,release_reason text,
 unique(organization_id,id),
 foreign key(organization_id,driver_id) references public.parties(organization_id,id),
 foreign key(organization_id,vehicle_id) references public.vehicles(organization_id,id),
 check((driver_id is null)<>(vehicle_id is null)),
 check(end_date>=start_date and end_date-start_date<=365),
 check((active and released_by is null and released_at is null and release_reason is null) or (not active and released_by is not null and released_at is not null and length(release_reason) between 5 and 500))
);
create index logistics_blocks_driver_idx on public.logistics_resource_blocks(organization_id,driver_id,start_date,end_date) where driver_id is not null;
create index logistics_blocks_vehicle_idx on public.logistics_resource_blocks(organization_id,vehicle_id,start_date,end_date) where vehicle_id is not null;
create index logistics_blocks_creator_idx on public.logistics_resource_blocks(created_by);
create index logistics_blocks_releaser_idx on public.logistics_resource_blocks(released_by);
alter table public.logistics_resource_blocks enable row level security;
revoke all on public.logistics_resource_blocks from public,anon,authenticated;
grant select on public.logistics_resource_blocks to authenticated;
create policy logistics_resource_blocks_read on public.logistics_resource_blocks for select to authenticated using(private.has_role(organization_id,array['owner','admin','logistics']));
create trigger logistics_resource_blocks_audit after insert or update on public.logistics_resource_blocks for each row execute function private.audit_change();
alter table public.dispatches add column schedule_revision int not null default 1 check(schedule_revision>0);
create table public.dispatch_schedule_events(
 id bigint generated always as identity primary key,organization_id uuid not null,dispatch_id uuid not null,
 previous_date date not null,new_date date not null,revision int not null check(revision>1),
 actor_id uuid not null references auth.users(id),reason text not null check(length(reason) between 5 and 500),
 occurred_at timestamptz not null default clock_timestamp(),
 foreign key(organization_id,dispatch_id) references public.dispatches(organization_id,id),
 unique(organization_id,dispatch_id,revision),check(previous_date<>new_date)
);
create index dispatch_schedule_events_actor_idx on public.dispatch_schedule_events(actor_id);
alter table public.dispatch_schedule_events enable row level security;
revoke all on public.dispatch_schedule_events from public,anon,authenticated;
grant select on public.dispatch_schedule_events to authenticated;
create policy dispatch_schedule_events_read on public.dispatch_schedule_events for select to authenticated using(private.has_role(organization_id,array['owner','admin','logistics']));

-- Preserve exclusive physical use while allowing separate reserved dates.
create unique index dispatch_driver_reserved_date_idx on public.dispatches(organization_id,driver_id,scheduled_date) where status='reserved';
create unique index dispatch_vehicle_reserved_date_idx on public.dispatches(organization_id,vehicle_id,scheduled_date) where status='reserved';
create unique index dispatch_driver_transit_idx on public.dispatches(organization_id,driver_id) where status='in_transit';
create unique index dispatch_vehicle_transit_idx on public.dispatches(organization_id,vehicle_id) where status='in_transit';
drop index public.dispatch_driver_active_idx;
drop index public.dispatch_vehicle_active_idx;
create index dispatch_schedule_date_idx on public.dispatches(organization_id,scheduled_date,id);

create function private.guard_dispatch_schedule() returns trigger language plpgsql security invoker set search_path='' as $$
declare today date;check_day date;license_day date;
begin
 if new.status not in ('reserved','in_transit') then return new;end if;
 if tg_op='UPDATE' and new.status=old.status and new.scheduled_date=old.scheduled_date and new.driver_id=old.driver_id and new.vehicle_id=old.vehicle_id then return new;end if;
 select (clock_timestamp() at time zone timezone)::date into strict today from public.organizations where id=new.organization_id for update;
 check_day:=case when new.status='in_transit' then today else new.scheduled_date end;
 if new.status='in_transit' and new.scheduled_date>today then raise exception 'dispatch departure before scheduled date' using errcode='22023';end if;
 if exists(select 1 from public.logistics_resource_blocks b where b.organization_id=new.organization_id and b.active and check_day between b.start_date and b.end_date and (b.driver_id=new.driver_id or b.vehicle_id=new.vehicle_id)) then raise exception 'dispatch resource blocked' using errcode='22023';end if;
 if exists(select 1 from public.dispatches d where d.organization_id=new.organization_id and d.id<>new.id and (d.driver_id=new.driver_id or d.vehicle_id=new.vehicle_id) and (
 (d.status='reserved' and d.scheduled_date=check_day) or
 (d.status='in_transit' and (new.status='in_transit' or check_day<=today))
 )) then raise exception 'dispatch resource schedule conflict' using errcode='22023';end if;
 return new;
end $$;
revoke all on function private.guard_dispatch_schedule() from public,anon,authenticated;
create trigger guard_dispatch_schedule before insert or update of status,scheduled_date,driver_id,vehicle_id on public.dispatches for each row execute function private.guard_dispatch_schedule();

create function private.logistics_schedule_command(org uuid,req uuid,act text,p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();prior private.command_requests%rowtype;b public.logistics_resource_blocks%rowtype;d public.dispatches%rowtype;
 today date;first_day date;last_day date;driver_key uuid;vehicle_key uuid;reason_value text;rid uuid;expected int;answer jsonb;
begin
 if actor is null or not private.has_role(org,array['owner','admin','logistics']) then raise exception 'not authorized' using errcode='42501';end if;
 if req is null or coalesce(act,'') not in ('schedule.block','schedule.release','schedule.reschedule') or jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>4096 then raise exception 'invalid schedule request' using errcode='22023';end if;
 select (clock_timestamp() at time zone timezone)::date into strict today from public.organizations where id=org for update;
 if not private.has_role(org,array['owner','admin','logistics']) then raise exception 'not authorized' using errcode='42501';end if;
 select * into prior from private.command_requests where organization_id=org and request_id=req;
 if found then if prior.actor_id<>actor or prior.action<>act or prior.payload<>p then raise exception 'idempotency key conflict' using errcode='23505';end if;return prior.result;end if;
 reason_value:=private.catalog_text(p->>'reason',500,true);if length(reason_value)<5 then raise exception 'schedule reason required' using errcode='22023';end if;
 if act='schedule.block' then
  if (p-array['driver_id','vehicle_id','start_date','end_date','reason'])<>'{}'::jsonb or coalesce(p->>'start_date','')!~'^\d{4}-\d{2}-\d{2}$' or coalesce(p->>'end_date','')!~'^\d{4}-\d{2}-\d{2}$' then raise exception 'invalid schedule request' using errcode='22023';end if;
  first_day:=(p->>'start_date')::date;last_day:=(p->>'end_date')::date;
  if first_day<today or last_day<first_day or last_day>today+365 then raise exception 'invalid block dates' using errcode='22023';end if;
  driver_key:=nullif(p->>'driver_id','')::uuid;vehicle_key:=nullif(p->>'vehicle_id','')::uuid;
  if (driver_key is null)=(vehicle_key is null) then raise exception 'choose exactly one resource' using errcode='22023';end if;
  if driver_key is not null and not exists(select 1 from public.driver_profiles where organization_id=org and party_id=driver_key and active) then raise exception 'driver unavailable' using errcode='22023';end if;
  if vehicle_key is not null and not exists(select 1 from public.vehicles where organization_id=org and id=vehicle_key and active) then raise exception 'vehicle unavailable' using errcode='22023';end if;
  if exists(select 1 from public.logistics_resource_blocks x where x.organization_id=org and x.active and (x.driver_id=driver_key or x.vehicle_id=vehicle_key) and x.start_date<=last_day and x.end_date>=first_day) then raise exception 'overlapping resource block' using errcode='22023';end if;
  if exists(select 1 from public.dispatches x where x.organization_id=org and (x.driver_id=driver_key or x.vehicle_id=vehicle_key) and ((x.status='reserved' and x.scheduled_date between first_day and last_day) or (x.status='in_transit' and first_day<=today))) then raise exception 'resource has scheduled dispatch' using errcode='22023';end if;
  insert into public.logistics_resource_blocks(organization_id,driver_id,vehicle_id,start_date,end_date,reason,created_by) values(org,driver_key,vehicle_key,first_day,last_day,reason_value,actor) returning id into rid;
 else
  if coalesce(p->>'revision','')!~'^[1-9][0-9]{0,8}$' then raise exception 'invalid schedule revision' using errcode='22023';end if;expected:=(p->>'revision')::int;
  if act='schedule.release' then
   if (p-array['id','revision','reason'])<>'{}'::jsonb then raise exception 'invalid schedule request' using errcode='22023';end if;
   update public.logistics_resource_blocks set active=false,revision=revision+1,released_by=actor,released_at=clock_timestamp(),release_reason=reason_value where organization_id=org and id=(p->>'id')::uuid and active and revision=expected returning id into rid;
   if rid is null then raise exception 'schedule revision changed' using errcode='22023';end if;
  else
   if (p-array['id','revision','scheduled_date','reason'])<>'{}'::jsonb or coalesce(p->>'scheduled_date','')!~'^\d{4}-\d{2}-\d{2}$' then raise exception 'invalid schedule request' using errcode='22023';end if;
   first_day:=(p->>'scheduled_date')::date;
   if first_day<today or first_day>today+90 then raise exception 'invalid schedule date' using errcode='22023';end if;
   select * into strict d from public.dispatches where organization_id=org and id=(p->>'id')::uuid for update;
   if d.status<>'reserved' or d.schedule_revision<>expected then raise exception 'schedule revision changed' using errcode='22023';end if;
   if first_day=d.scheduled_date then raise exception 'schedule date unchanged' using errcode='22023';end if;
   if not exists(select 1 from public.driver_profiles x join public.parties a on a.organization_id=x.organization_id and a.id=x.party_id where x.organization_id=org and x.party_id=d.driver_id and x.active and a.active and (x.license_expires_on is null or x.license_expires_on>=first_day)) then raise exception 'driver unavailable' using errcode='22023';end if;
   if not exists(select 1 from public.vehicles x where x.organization_id=org and x.id=d.vehicle_id and x.active and x.capacity_kg>=(select sum(weight_kg) from public.dispatch_items where organization_id=org and dispatch_id=d.id)) then raise exception 'vehicle unavailable or capacity changed' using errcode='22023';end if;
   update public.dispatches set scheduled_date=first_day,schedule_revision=schedule_revision+1 where id=d.id returning id into rid;
   insert into public.dispatch_schedule_events(organization_id,dispatch_id,previous_date,new_date,revision,actor_id,reason) values(org,d.id,d.scheduled_date,first_day,expected+1,actor,reason_value);
  end if;
 end if;
 answer:=jsonb_build_object('id',rid);
 insert into private.command_requests(organization_id,request_id,actor_id,action,payload,result) values(org,req,actor,act,p,answer);return answer;
end $$;
revoke all on function private.logistics_schedule_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function private.logistics_schedule_command(uuid,uuid,text,jsonb) to authenticated;
create function public.logistics_schedule_command(org uuid,req uuid,act text,p jsonb) returns jsonb language sql security invoker set search_path='' as $$select private.logistics_schedule_command(org,req,act,p)$$;
revoke all on function public.logistics_schedule_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.logistics_schedule_command(uuid,uuid,text,jsonb) to authenticated;
create view public.logistics_dispatch_agenda with(security_invoker=true) as
select d.organization_id,d.id,d.branch_id,d.driver_id,d.vehicle_id,d.driver_name_snapshot,d.vehicle_plate_snapshot,d.capacity_kg_snapshot,d.scheduled_date,d.schedule_revision,d.reference,d.status,d.departed_at,d.completed_at,
 coalesce(c.weight_kg,0) weight_kg,coalesce(c.item_count,0) item_count,
 (d.status='reserved' and d.scheduled_date<(statement_timestamp() at time zone o.timezone)::date) overdue
from public.dispatches d join public.organizations o on o.id=d.organization_id
left join lateral(select sum(i.weight_kg) weight_kg,count(*) item_count from public.dispatch_items i where i.organization_id=d.organization_id and i.dispatch_id=d.id)c on true
where private.has_role(d.organization_id,array['owner','admin','logistics']);
revoke all on public.logistics_dispatch_agenda from public,anon,authenticated;
grant select on public.logistics_dispatch_agenda to authenticated;
