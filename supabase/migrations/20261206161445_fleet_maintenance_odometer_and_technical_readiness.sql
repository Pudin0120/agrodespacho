create table public.fleet_profiles(
 organization_id uuid not null,vehicle_id uuid not null,
 interval_km int check(interval_km between 100 and 200000),
 interval_days int check(interval_days between 1 and 730),
 require_documents boolean not null default false,
 revision int not null default 1 check(revision>0),
 created_at timestamptz not null default clock_timestamp(),updated_at timestamptz not null default clock_timestamp(),
 updated_by uuid not null references auth.users(id),
 primary key(organization_id,vehicle_id),
 foreign key(organization_id,vehicle_id) references public.vehicles(organization_id,id),
 check(interval_km is not null or interval_days is not null or require_documents)
);
create index fleet_profiles_actor_idx on public.fleet_profiles(updated_by);
create table public.fleet_odometer_readings(
 id uuid primary key default gen_random_uuid(),organization_id uuid not null,vehicle_id uuid not null,
 reading_date date not null,odometer_km int not null check(odometer_km between 0 and 9999999),
 source text not null check(source in ('manual','maintenance')),
 note text not null check(length(note) between 5 and 500),
 created_by uuid not null references auth.users(id),created_at timestamptz not null default clock_timestamp(),
 unique(organization_id,id),foreign key(organization_id,vehicle_id) references public.vehicles(organization_id,id)
);
create index fleet_odometer_latest_idx on public.fleet_odometer_readings(organization_id,vehicle_id,reading_date desc,created_at desc,id desc);
create index fleet_odometer_actor_idx on public.fleet_odometer_readings(created_by);
create table public.fleet_work_orders(
 id uuid primary key default gen_random_uuid(),organization_id uuid not null,vehicle_id uuid not null,
 kind text not null check(kind in ('preventive','corrective')),
 description text not null check(length(description) between 5 and 500),
 status text not null default 'open' check(status in ('open','completed','cancelled')),
 revision int not null default 1 check(revision>0),opened_on date not null,
 created_by uuid not null references auth.users(id),created_at timestamptz not null default clock_timestamp(),
 finished_on date,finished_by uuid references auth.users(id),finished_at timestamptz,
 outcome_note text,reading_id uuid,cost_amount numeric(14,2),currency_code char(3),provider_reference text,
 unique(organization_id,id),foreign key(organization_id,vehicle_id) references public.vehicles(organization_id,id),
 foreign key(organization_id,reading_id) references public.fleet_odometer_readings(organization_id,id),
 check(finished_on is null or finished_on>=opened_on),
 check((status='open' and finished_on is null and finished_by is null and finished_at is null and outcome_note is null and reading_id is null and cost_amount is null and currency_code is null) or
 (status='completed' and finished_on is not null and finished_by is not null and finished_at is not null and length(outcome_note) between 5 and 500 and reading_id is not null and cost_amount>=0 and currency_code is not null) or
 (status='cancelled' and finished_on is not null and finished_by is not null and finished_at is not null and length(outcome_note) between 5 and 500 and reading_id is null and cost_amount is null and currency_code is null))
);
create unique index fleet_one_open_work_order on public.fleet_work_orders(organization_id,vehicle_id) where status='open';
create index fleet_work_history_idx on public.fleet_work_orders(organization_id,vehicle_id,finished_on desc);
create index fleet_work_reading_idx on public.fleet_work_orders(organization_id,reading_id);
create index fleet_work_creator_idx on public.fleet_work_orders(created_by);
create index fleet_work_finisher_idx on public.fleet_work_orders(finished_by);
create table public.fleet_inspections(
 id uuid primary key default gen_random_uuid(),organization_id uuid not null,vehicle_id uuid not null,
 inspected_on date not null,brakes boolean not null,tires boolean not null,lights boolean not null,steering boolean not null,fluid_leaks_clear boolean not null,
 passed boolean generated always as (brakes and tires and lights and steering and fluid_leaks_clear) stored,
 note text not null check(length(note) between 5 and 500),
 created_by uuid not null references auth.users(id),created_at timestamptz not null default clock_timestamp(),
 unique(organization_id,id),foreign key(organization_id,vehicle_id) references public.vehicles(organization_id,id)
);
create index fleet_inspection_latest_idx on public.fleet_inspections(organization_id,vehicle_id,inspected_on desc,created_at desc,id desc);
create index fleet_inspection_actor_idx on public.fleet_inspections(created_by);
alter table public.fleet_profiles enable row level security;
alter table public.fleet_odometer_readings enable row level security;
alter table public.fleet_work_orders enable row level security;
alter table public.fleet_inspections enable row level security;
revoke all on public.fleet_profiles,public.fleet_odometer_readings,public.fleet_work_orders,public.fleet_inspections from public,anon,authenticated;
grant select on public.fleet_profiles,public.fleet_odometer_readings,public.fleet_work_orders,public.fleet_inspections to authenticated;
create policy fleet_profile_read on public.fleet_profiles for select to authenticated using(private.has_role(organization_id,array['owner','admin','logistics']));
create policy fleet_reading_read on public.fleet_odometer_readings for select to authenticated using(private.has_role(organization_id,array['owner','admin','logistics']));
create policy fleet_work_read on public.fleet_work_orders for select to authenticated using(private.has_role(organization_id,array['owner','admin','logistics']));
create policy fleet_inspection_read on public.fleet_inspections for select to authenticated using(private.has_role(organization_id,array['owner','admin','logistics']));
create trigger fleet_profiles_audit after insert or update on public.fleet_profiles for each row execute function private.audit_change();
create trigger fleet_readings_audit after insert on public.fleet_odometer_readings for each row execute function private.audit_change();
create trigger fleet_work_audit after insert or update on public.fleet_work_orders for each row execute function private.audit_change();
create trigger fleet_inspections_audit after insert on public.fleet_inspections for each row execute function private.audit_change();

create function private.fleet_readiness(org uuid,vehicle uuid,day_value date) returns text language plpgsql stable security invoker set search_path='' as $$
declare last_pass boolean;requires_docs boolean;
begin
 if not private.has_role(org,array['owner','admin','logistics']) then raise exception 'not authorized' using errcode='42501';end if;
 if not exists(select 1 from public.vehicles v where v.organization_id=org and v.id=vehicle and v.active) then return 'inactive';end if;
 if exists(select 1 from public.fleet_work_orders w where w.organization_id=org and w.vehicle_id=vehicle and w.status='open') then return 'maintenance';end if;
 select passed into last_pass from public.fleet_inspections i where i.organization_id=org and i.vehicle_id=vehicle order by inspected_on desc,created_at desc,id desc limit 1;
 if last_pass is false then return 'inspection_failed';end if;
 select require_documents into requires_docs from public.fleet_profiles f where f.organization_id=org and f.vehicle_id=vehicle;
 if requires_docs then
  if exists(select 1 from unnest(array['vehicle_registration','vehicle_insurance','vehicle_inspection']) c(category) where not exists(select 1 from public.evidence_current e where e.organization_id=org and e.vehicle_id=vehicle and e.category=c.category and e.captured_on<=day_value and (e.category='vehicle_registration' or e.expires_on>=day_value))) then return 'documents_unavailable';end if;
 end if;
 return 'ready';
end $$;
revoke all on function private.fleet_readiness(uuid,uuid,date) from public,anon,authenticated;
grant execute on function private.fleet_readiness(uuid,uuid,date) to authenticated;
create function private.fleet_odometer_record(org uuid,vehicle uuid,day_value date,km int,src text,note_value text) returns uuid language plpgsql security invoker set search_path='' as $$
declare prev public.fleet_odometer_readings%rowtype;rid uuid;
begin
 select * into prev from public.fleet_odometer_readings where organization_id=org and vehicle_id=vehicle order by reading_date desc,created_at desc,id desc limit 1;
 if km is null or km not between 0 and 9999999 or (prev.id is not null and (day_value<prev.reading_date or km<prev.odometer_km)) then raise exception 'odometer reading decreases or predates latest' using errcode='22023';end if;
 insert into public.fleet_odometer_readings(organization_id,vehicle_id,reading_date,odometer_km,source,note,created_by) values(org,vehicle,day_value,km,src,note_value,auth.uid()) returning id into rid;
 return rid;
end $$;
revoke all on function private.fleet_odometer_record(uuid,uuid,date,int,text,text) from public,anon,authenticated;

create function private.fleet_command(org uuid,req uuid,act text,p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();prior private.command_requests%rowtype;profile public.fleet_profiles%rowtype;w public.fleet_work_orders%rowtype;
 today date;day_value date;currency char(3);vehicle_key uuid;rid uuid;reading_key uuid;expected int;km int;km_interval int;day_interval int;
 note_value text;cost_value numeric;doc_required boolean;answer jsonb;last_inspection date;field_name text;
begin
 if actor is null or not private.has_role(org,array['owner','admin','logistics']) then raise exception 'not authorized' using errcode='42501';end if;
 if req is null or coalesce(act,'') not in ('fleet.configure','fleet.reading','fleet.work_open','fleet.work_complete','fleet.work_cancel','fleet.inspect') or jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>8192 then raise exception 'invalid fleet request' using errcode='22023';end if;
 if act in ('fleet.configure','fleet.work_cancel') and not private.has_role(org,array['owner','admin']) then raise exception 'not authorized' using errcode='42501';end if;
 select (clock_timestamp() at time zone timezone)::date,currency_code into strict today,currency from public.organizations where id=org for update;
 if not private.has_role(org,case when act in ('fleet.configure','fleet.work_cancel') then array['owner','admin'] else array['owner','admin','logistics'] end) then raise exception 'not authorized' using errcode='42501';end if;
 select * into prior from private.command_requests where organization_id=org and request_id=req;
 if found then if prior.actor_id<>actor or prior.action<>act or prior.payload<>p then raise exception 'idempotency key conflict' using errcode='23505';end if;return prior.result;end if;
 if act in ('fleet.work_complete','fleet.work_cancel') then
  if coalesce(p->>'revision','')!~'^[1-9][0-9]{0,8}$' then raise exception 'invalid fleet revision' using errcode='22023';end if;
  select * into strict w from public.fleet_work_orders where organization_id=org and id=(p->>'id')::uuid for update;
  if w.status<>'open' or w.revision<>(p->>'revision')::int then raise exception 'fleet revision changed' using errcode='22023';end if;
  vehicle_key:=w.vehicle_id;
 else vehicle_key:=(p->>'vehicle_id')::uuid;end if;
 if not exists(select 1 from public.vehicles where organization_id=org and id=vehicle_key and active) then raise exception 'vehicle unavailable' using errcode='22023';end if;
 if act='fleet.configure' then
  if (p-array['vehicle_id','revision','interval_km','interval_days','require_documents'])<>'{}'::jsonb or coalesce(p->>'revision','')!~'^[0-9]{1,9}$' or jsonb_typeof(p->'require_documents') is distinct from 'boolean' then raise exception 'invalid fleet request' using errcode='22023';end if;
  expected:=(p->>'revision')::int;
  if coalesce(p->>'interval_km','')<>'' and (p->>'interval_km')!~'^[0-9]{1,6}$' then raise exception 'invalid maintenance interval' using errcode='22023';end if;
  if coalesce(p->>'interval_days','')<>'' and (p->>'interval_days')!~'^[0-9]{1,3}$' then raise exception 'invalid maintenance interval' using errcode='22023';end if;
  km_interval:=nullif(p->>'interval_km','')::int;day_interval:=nullif(p->>'interval_days','')::int;doc_required:=(p->>'require_documents')::boolean;
  if (km_interval is not null and km_interval not between 100 and 200000) or (day_interval is not null and day_interval not between 1 and 730) or (km_interval is null and day_interval is null and not doc_required) then raise exception 'invalid maintenance interval' using errcode='22023';end if;
  select * into profile from public.fleet_profiles where organization_id=org and vehicle_id=vehicle_key for update;
  if coalesce(profile.revision,0)<>expected then raise exception 'fleet revision changed' using errcode='22023';end if;
  insert into public.fleet_profiles(organization_id,vehicle_id,interval_km,interval_days,require_documents,updated_by) values(org,vehicle_key,km_interval,day_interval,doc_required,actor)
  on conflict(organization_id,vehicle_id) do update set interval_km=excluded.interval_km,interval_days=excluded.interval_days,require_documents=excluded.require_documents,updated_by=actor,updated_at=clock_timestamp(),revision=fleet_profiles.revision+1;
  rid:=vehicle_key;
 else
  note_value:=private.catalog_text(p->>'note',500,true);
  if length(note_value)<5 then raise exception 'fleet note required' using errcode='22023';end if;
  if coalesce(p->>'date','')!~'^\d{4}-\d{2}-\d{2}$' then raise exception 'invalid fleet date' using errcode='22023';end if;
  day_value:=(p->>'date')::date;
  if day_value<date '2000-01-01' or day_value>today then raise exception 'invalid fleet date' using errcode='22023';end if;
  if act in ('fleet.work_open','fleet.inspect') and day_value<>today then raise exception 'fleet event must be current' using errcode='22023';end if;
  if act in ('fleet.reading','fleet.work_complete') then
   if coalesce(p->>'odometer_km','')!~'^[0-9]{1,7}$' then raise exception 'invalid odometer' using errcode='22023';end if;
   km:=(p->>'odometer_km')::int;
  end if;
  if act='fleet.reading' then
   if (p-array['vehicle_id','date','odometer_km','note'])<>'{}'::jsonb then raise exception 'invalid fleet request' using errcode='22023';end if;
   rid:=private.fleet_odometer_record(org,vehicle_key,day_value,km,'manual',note_value);
  elsif act='fleet.work_open' then
   if (p-array['vehicle_id','date','kind','note'])<>'{}'::jsonb or coalesce(p->>'kind','') not in ('preventive','corrective') then raise exception 'invalid fleet request' using errcode='22023';end if;
   if exists(select 1 from public.dispatches where organization_id=org and vehicle_id=vehicle_key and status='in_transit') then raise exception 'fleet vehicle in transit' using errcode='22023';end if;
   insert into public.fleet_work_orders(organization_id,vehicle_id,kind,description,opened_on,created_by) values(org,vehicle_key,p->>'kind',note_value,day_value,actor) returning id into rid;
  elsif act='fleet.work_complete' then
   if (p-array['id','revision','date','odometer_km','cost','provider_reference','note'])<>'{}'::jsonb or day_value<w.opened_on or coalesce(p->>'cost','')!~'^[0-9]{1,12}(\.[0-9]{1,2})?$' then raise exception 'invalid fleet completion' using errcode='22023';end if;
   cost_value:=(p->>'cost')::numeric;
   reading_key:=private.fleet_odometer_record(org,vehicle_key,day_value,km,'maintenance',note_value);
   update public.fleet_work_orders set status='completed',revision=revision+1,finished_on=day_value,finished_by=actor,finished_at=clock_timestamp(),outcome_note=note_value,reading_id=reading_key,cost_amount=cost_value,currency_code=currency,provider_reference=private.catalog_text(p->>'provider_reference',180,false) where id=w.id returning id into rid;
  elsif act='fleet.work_cancel' then
   if (p-array['id','revision','date','note'])<>'{}'::jsonb or day_value<w.opened_on then raise exception 'invalid fleet cancellation' using errcode='22023';end if;
   -- Corrective faults cannot be dismissed by cancelling a work order.
   if w.kind='corrective' then raise exception 'corrective work must be completed' using errcode='22023';end if;
   update public.fleet_work_orders set status='cancelled',revision=revision+1,finished_on=day_value,finished_by=actor,finished_at=clock_timestamp(),outcome_note=note_value where id=w.id returning id into rid;
  else
   if (p-array['vehicle_id','date','note','brakes','tires','lights','steering','fluid_leaks_clear'])<>'{}'::jsonb then raise exception 'invalid fleet inspection' using errcode='22023';end if;
   foreach field_name in array array['brakes','tires','lights','steering','fluid_leaks_clear'] loop
    if jsonb_typeof(p->field_name) is distinct from 'boolean' then raise exception 'invalid fleet inspection' using errcode='22023';end if;
   end loop;
   insert into public.fleet_inspections(organization_id,vehicle_id,inspected_on,brakes,tires,lights,steering,fluid_leaks_clear,note,created_by)
   values(org,vehicle_key,day_value,(p->>'brakes')::boolean,(p->>'tires')::boolean,(p->>'lights')::boolean,(p->>'steering')::boolean,(p->>'fluid_leaks_clear')::boolean,note_value,actor) returning id into rid;
  end if;
 end if;
 answer:=jsonb_build_object('id',rid);
 insert into private.command_requests(organization_id,request_id,actor_id,action,payload,result) values(org,req,actor,act,p,answer);return answer;
end $$;
revoke all on function private.fleet_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function private.fleet_command(uuid,uuid,text,jsonb) to authenticated;
create function public.fleet_command(org uuid,req uuid,act text,p jsonb) returns jsonb language sql security invoker set search_path='' as $$select private.fleet_command(org,req,act,p)$$;
revoke all on function public.fleet_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.fleet_command(uuid,uuid,text,jsonb) to authenticated;
create view public.fleet_vehicle_status with(security_invoker=true) as
select v.organization_id,v.id vehicle_id,v.plate,v.vehicle_type,v.capacity_kg,v.active,
 f.revision profile_revision,f.interval_km,f.interval_days,coalesce(f.require_documents,false) require_documents,
 r.odometer_km,r.reading_date,w.finished_on last_preventive_on,w.odometer_km last_preventive_km,
 w.finished_on+f.interval_days next_service_on,w.odometer_km+f.interval_km next_service_km,
 case when f.interval_days is null and f.interval_km is null then 'not_configured'
 when w.finished_on is null then 'baseline_required'
 when (f.interval_days is not null and w.finished_on+f.interval_days<=(statement_timestamp() at time zone o.timezone)::date) or (f.interval_km is not null and r.odometer_km>=w.odometer_km+f.interval_km) then 'due'
 else 'current' end preventive_status,
 i.passed inspection_passed,i.inspected_on,
 private.fleet_readiness(v.organization_id,v.id,(statement_timestamp() at time zone o.timezone)::date) readiness,
 coalesce(c.total_cost,0) recorded_maintenance_cost,o.currency_code
from public.vehicles v join public.organizations o on o.id=v.organization_id
left join public.fleet_profiles f on f.organization_id=v.organization_id and f.vehicle_id=v.id
left join lateral(select a.odometer_km,a.reading_date from public.fleet_odometer_readings a where a.organization_id=v.organization_id and a.vehicle_id=v.id order by reading_date desc,created_at desc,id desc limit 1) r on true
left join lateral(select x.finished_on,a.odometer_km from public.fleet_work_orders x join public.fleet_odometer_readings a on a.organization_id=x.organization_id and a.id=x.reading_id where x.organization_id=v.organization_id and x.vehicle_id=v.id and x.kind='preventive' and x.status='completed' order by x.finished_on desc,x.finished_at desc,x.id desc limit 1) w on true
left join lateral(select a.passed,a.inspected_on from public.fleet_inspections a where a.organization_id=v.organization_id and a.vehicle_id=v.id order by inspected_on desc,created_at desc,id desc limit 1) i on true
left join lateral(select sum(x.cost_amount) total_cost from public.fleet_work_orders x where x.organization_id=v.organization_id and x.vehicle_id=v.id and x.status='completed' and x.currency_code=o.currency_code)c on true
where private.has_role(v.organization_id,array['owner','admin','logistics']);
revoke all on public.fleet_vehicle_status from public,anon,authenticated;
grant select on public.fleet_vehicle_status to authenticated;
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
 if private.fleet_readiness(new.organization_id,new.vehicle_id,check_day)<>'ready' then raise exception 'fleet vehicle technically unavailable' using errcode='22023';end if;
 if new.status='in_transit' and new.scheduled_date>today then raise exception 'dispatch departure before scheduled date' using errcode='22023';end if;
 if exists(select 1 from public.logistics_resource_blocks b where b.organization_id=new.organization_id and b.active and check_day between b.start_date and b.end_date and (b.driver_id=new.driver_id or b.vehicle_id=new.vehicle_id)) then raise exception 'dispatch resource blocked' using errcode='22023';end if;
 if exists(select 1 from public.dispatches d where d.organization_id=new.organization_id and d.id<>new.id and (d.driver_id=new.driver_id or d.vehicle_id=new.vehicle_id) and (
 (d.status='reserved' and d.scheduled_date=check_day) or
 (d.status='in_transit' and (new.status='in_transit' or check_day<=today))
 )) then raise exception 'dispatch resource schedule conflict' using errcode='22023';end if;
 return new;
end $function$;
CREATE OR REPLACE FUNCTION public.logistics_availability(org uuid, day_value date)
 RETURNS TABLE(resource_kind text, resource_id uuid, label text, capacity_kg numeric, availability text)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare today date;
begin
 if auth.uid() is null or not private.has_role(org,array['owner','admin','logistics']) then raise exception 'not authorized' using errcode='42501';end if;
 select (statement_timestamp() at time zone timezone)::date into strict today from public.organizations where id=org;
 if day_value is null or day_value<today or day_value>today+90 then raise exception 'invalid schedule date' using errcode='22023';end if;
 return query
 select 'driver'::text,d.party_id,a.display_name,null::numeric,
 case when not d.active or not a.active or (d.license_expires_on is not null and d.license_expires_on<day_value) then 'inactive'
 when exists(select 1 from public.logistics_resource_blocks b where b.organization_id=org and b.driver_id=d.party_id and b.active and day_value between b.start_date and b.end_date) then 'blocked'
 when exists(select 1 from public.dispatches t where t.organization_id=org and t.driver_id=d.party_id and t.status='reserved' and t.scheduled_date=day_value) then 'reserved'
 when exists(select 1 from public.dispatches t where t.organization_id=org and t.driver_id=d.party_id and t.status='in_transit') then case when day_value=today then 'in_transit' else 'conditional' end
 else 'available' end
 from public.driver_profiles d join public.parties a on a.organization_id=d.organization_id and a.id=d.party_id where d.organization_id=org and d.active and a.active
 union all
 select 'vehicle'::text,v.id,v.plate||' · '||v.vehicle_type,v.capacity_kg,
 case when not v.active or coalesce(v.capacity_kg,0)<=0 then 'inactive'
 when private.fleet_readiness(org,v.id,day_value)<>'ready' then 'blocked'
 when exists(select 1 from public.logistics_resource_blocks b where b.organization_id=org and b.vehicle_id=v.id and b.active and day_value between b.start_date and b.end_date) then 'blocked'
 when exists(select 1 from public.dispatches t where t.organization_id=org and t.vehicle_id=v.id and t.status='reserved' and t.scheduled_date=day_value) then 'reserved'
 when exists(select 1 from public.dispatches t where t.organization_id=org and t.vehicle_id=v.id and t.status='in_transit') then case when day_value=today then 'in_transit' else 'conditional' end
 else 'available' end
 from public.vehicles v where v.organization_id=org and v.active;
end $function$;
