create table public.dispatch_destinations(
 id uuid primary key default gen_random_uuid(),organization_id uuid not null references public.organizations(id),customer_id uuid not null,
 label text not null check(length(label) between 2 and 180),destination text not null check(length(destination) between 3 and 300),
 contact_name text not null check(length(contact_name) between 1 and 180),contact_phone text not null check(length(contact_phone) between 1 and 40),
 active boolean not null default true,revision int not null default 1 check(revision>0),
 created_by uuid not null references auth.users(id),created_at timestamptz not null default clock_timestamp(),
 updated_by uuid not null references auth.users(id),updated_at timestamptz not null default clock_timestamp(),
 unique(organization_id,id),foreign key(organization_id,customer_id) references public.parties(organization_id,id)
);
create unique index dispatch_destinations_active_address on public.dispatch_destinations(organization_id,customer_id,lower(trim(destination))) where active;
create index dispatch_destinations_customer_idx on public.dispatch_destinations(organization_id,customer_id);
create index dispatch_destinations_creator_idx on public.dispatch_destinations(created_by);
create index dispatch_destinations_updater_idx on public.dispatch_destinations(updated_by);
create table public.dispatch_route_templates(
 id uuid primary key default gen_random_uuid(),organization_id uuid not null references public.organizations(id),branch_id uuid not null,
 name text not null check(length(name) between 2 and 180),description text,
 source_dispatch_id uuid,active boolean not null default true,revision int not null default 1 check(revision>0),
 created_by uuid not null references auth.users(id),created_at timestamptz not null default clock_timestamp(),
 updated_by uuid not null references auth.users(id),updated_at timestamptz not null default clock_timestamp(),
 unique(organization_id,id),foreign key(organization_id,branch_id) references public.branches(organization_id,id),
 foreign key(organization_id,source_dispatch_id) references public.dispatches(organization_id,id)
);
create unique index dispatch_route_active_name on public.dispatch_route_templates(organization_id,lower(trim(name))) where active;
create index dispatch_route_branch_idx on public.dispatch_route_templates(organization_id,branch_id);
create index dispatch_route_source_idx on public.dispatch_route_templates(organization_id,source_dispatch_id);
create index dispatch_route_creator_idx on public.dispatch_route_templates(created_by);
create index dispatch_route_updater_idx on public.dispatch_route_templates(updated_by);
create table public.dispatch_route_stops(
 organization_id uuid not null,route_id uuid not null,sequence_no int not null check(sequence_no between 1 and 20),destination_id uuid not null,
 primary key(organization_id,route_id,sequence_no),
 foreign key(organization_id,route_id) references public.dispatch_route_templates(organization_id,id),
 foreign key(organization_id,destination_id) references public.dispatch_destinations(organization_id,id)
);
create index dispatch_route_stops_destination_idx on public.dispatch_route_stops(organization_id,destination_id);
alter table public.dispatch_destinations enable row level security;
alter table public.dispatch_route_templates enable row level security;
alter table public.dispatch_route_stops enable row level security;
revoke all on public.dispatch_destinations,public.dispatch_route_templates,public.dispatch_route_stops from public,anon,authenticated;
grant select on public.dispatch_destinations,public.dispatch_route_templates,public.dispatch_route_stops to authenticated;
create policy dispatch_destinations_read on public.dispatch_destinations for select to authenticated using(private.has_role(organization_id,array['owner','admin','logistics']));
create policy dispatch_route_templates_read on public.dispatch_route_templates for select to authenticated using(private.has_role(organization_id,array['owner','admin','logistics']));
create policy dispatch_route_stops_read on public.dispatch_route_stops for select to authenticated using(private.has_role(organization_id,array['owner','admin','logistics']));
create trigger dispatch_destinations_audit after insert or update on public.dispatch_destinations for each row execute function private.audit_change();
create trigger dispatch_route_templates_audit after insert or update on public.dispatch_route_templates for each row execute function private.audit_change();

create function private.route_template_command(org uuid,req uuid,act text,p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();prior private.command_requests%rowtype;dg jsonb;answer jsonb;
 d public.dispatch_destinations%rowtype;t public.dispatch_route_templates%rowtype;trip public.dispatches%rowtype;st public.dispatch_stops%rowtype;
 rid uuid;customer_key uuid;branch_key uuid;dest_key uuid;source_key uuid;seq int:=0;keys jsonb;entry jsonb;name_value text;address_value text;contact_value text;phone_value text;rev int;
begin
 if actor is null or not private.has_role(org,array['owner','admin','logistics']) then raise exception 'not authorized' using errcode='42501';end if;
 if req is null or coalesce(act,'') not in ('destination.create','destination.edit','destination.archive','route.create','route.from_dispatch','route.edit','route.archive') or jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>16000 then raise exception 'invalid route request' using errcode='22023';end if;
 perform 1 from public.organizations where id=org for update;
 if not private.has_role(org,array['owner','admin','logistics']) then raise exception 'not authorized' using errcode='42501';end if;
 dg:=jsonb_build_object('digest',encode(sha256(convert_to(p::text,'UTF8')),'hex'));
 select * into prior from private.command_requests where organization_id=org and request_id=req;
 if found then if prior.actor_id<>actor or prior.action<>act or prior.payload<>dg then raise exception 'idempotency key conflict' using errcode='23505';end if;return prior.result;end if;
 if act in ('destination.edit','destination.archive','route.edit','route.archive') then
  if coalesce(p->>'revision','')!~'^[1-9][0-9]{0,8}$' then raise exception 'invalid route revision' using errcode='22023';end if;rev:=(p->>'revision')::int;
 end if;
 if act like 'destination.%' then
  if act='destination.archive' then
   if (p-array['id','revision'])<>'{}'::jsonb then raise exception 'invalid route request' using errcode='22023';end if;
   update public.dispatch_destinations set active=false,revision=revision+1,updated_by=actor,updated_at=clock_timestamp() where organization_id=org and id=(p->>'id')::uuid and active and revision=rev returning id into rid;
   if rid is null then raise exception 'destination revision changed' using errcode='22023';end if;
  else
   if (p-array['id','revision','customer_id','label','destination','contact_name','contact_phone'])<>'{}'::jsonb then raise exception 'invalid route request' using errcode='22023';end if;
   customer_key:=(p->>'customer_id')::uuid;
   if not exists(select 1 from public.parties a join public.party_roles b on a.organization_id=b.organization_id and a.id=b.party_id where a.organization_id=org and a.id=customer_key and a.active and b.role='customer') then raise exception 'invalid customer' using errcode='22023';end if;
   name_value:=private.catalog_text(p->>'label',180,true);address_value:=private.catalog_text(p->>'destination',300,true);contact_value:=private.catalog_text(p->>'contact_name',180,true);phone_value:=private.catalog_text(p->>'contact_phone',40,true);
   if act='destination.create' then
    insert into public.dispatch_destinations(organization_id,customer_id,label,destination,contact_name,contact_phone,created_by,updated_by) values(org,customer_key,name_value,address_value,contact_value,phone_value,actor,actor) returning id into rid;
   else
    select * into strict d from public.dispatch_destinations where organization_id=org and id=(p->>'id')::uuid for update;
    if not d.active or d.revision<>rev then raise exception 'destination revision changed' using errcode='22023';end if;
    if d.customer_id<>customer_key then raise exception 'destination customer immutable' using errcode='22023';end if;
    update public.dispatch_destinations set label=name_value,destination=address_value,contact_name=contact_value,contact_phone=phone_value,revision=revision+1,updated_by=actor,updated_at=clock_timestamp() where id=d.id returning id into rid;
   end if;
  end if;
 else
  if act='route.archive' then
   if (p-array['id','revision'])<>'{}'::jsonb then raise exception 'invalid route request' using errcode='22023';end if;
   update public.dispatch_route_templates set active=false,revision=revision+1,updated_by=actor,updated_at=clock_timestamp() where organization_id=org and id=(p->>'id')::uuid and active and revision=rev returning id into rid;
   if rid is null then raise exception 'route revision changed' using errcode='22023';end if;
  else
   if act='route.from_dispatch' then
    if (p-array['dispatch_id','name','description'])<>'{}'::jsonb then raise exception 'invalid route request' using errcode='22023';end if;
    source_key:=(p->>'dispatch_id')::uuid;
    select * into strict trip from public.dispatches where organization_id=org and id=source_key and status in ('delivered','delivered_with_exceptions','reserved','in_transit');
    branch_key:=trip.branch_id;
    if (select count(*) from public.dispatch_stops where organization_id=org and dispatch_id=source_key) not between 1 and 20 then raise exception 'route requires 1 to 20 stops' using errcode='22023';end if;
    keys:='[]';
    for st in select * from public.dispatch_stops where organization_id=org and dispatch_id=source_key order by sequence_no loop
     if not exists(select 1 from public.parties a join public.party_roles b on a.organization_id=b.organization_id and a.id=b.party_id where a.organization_id=org and a.id=st.customer_id and a.active and b.role='customer') then raise exception 'invalid customer' using errcode='22023';end if;
     select id into dest_key from public.dispatch_destinations where organization_id=org and customer_id=st.customer_id and lower(trim(destination))=lower(trim(st.destination)) and active;
     if not found then
      insert into public.dispatch_destinations(organization_id,customer_id,label,destination,contact_name,contact_phone,created_by,updated_by)
      values(org,st.customer_id,left(trim(st.destination),180),private.catalog_text(st.destination,300,true),private.catalog_text(st.contact_name,180,true),private.catalog_text(st.contact_phone,40,true),actor,actor) returning id into dest_key;
     end if;
     keys:=keys||jsonb_build_array(dest_key);
    end loop;
   else
    if (p-array['id','revision','name','description','branch_id','destinations'])<>'{}'::jsonb or jsonb_typeof(p->'destinations') is distinct from 'array' then raise exception 'invalid route request' using errcode='22023';end if;
    branch_key:=(p->>'branch_id')::uuid;keys:=p->'destinations';
   end if;
   if jsonb_array_length(keys) not between 1 and 20 then raise exception 'route requires 1 to 20 stops' using errcode='22023';end if;
   if not exists(select 1 from public.branches where organization_id=org and id=branch_key and active) then raise exception 'invalid branch' using errcode='22023';end if;
   name_value:=private.catalog_text(p->>'name',180,true);
   if act='route.edit' then
    select * into strict t from public.dispatch_route_templates where organization_id=org and id=(p->>'id')::uuid for update;
    if not t.active or t.revision<>rev then raise exception 'route revision changed' using errcode='22023';end if;
    update public.dispatch_route_templates set branch_id=branch_key,name=name_value,description=private.catalog_text(p->>'description',500,false),revision=revision+1,updated_by=actor,updated_at=clock_timestamp() where id=t.id returning id into rid;
    delete from public.dispatch_route_stops where organization_id=org and route_id=rid;
   else
    insert into public.dispatch_route_templates(organization_id,branch_id,name,description,source_dispatch_id,created_by,updated_by)
    values(org,branch_key,name_value,private.catalog_text(p->>'description',500,false),source_key,actor,actor) returning id into rid;
   end if;
   for entry in select value from jsonb_array_elements(keys) loop
    if jsonb_typeof(entry)<>'string' then raise exception 'invalid route destination' using errcode='22023';end if;
    dest_key:=(entry#>>'{}')::uuid;
    if not exists(select 1 from public.dispatch_destinations a join public.parties b on a.organization_id=b.organization_id and a.customer_id=b.id join public.party_roles c on b.organization_id=c.organization_id and b.id=c.party_id and c.role='customer' where a.organization_id=org and a.id=dest_key and a.active and b.active) then raise exception 'route destination unavailable' using errcode='22023';end if;
    seq:=seq+1;insert into public.dispatch_route_stops(organization_id,route_id,sequence_no,destination_id) values(org,rid,seq,dest_key);
   end loop;
  end if;
 end if;
 answer:=jsonb_build_object('id',rid);
 insert into private.command_requests(organization_id,request_id,actor_id,action,payload,result) values(org,req,actor,act,dg,answer);return answer;
end $$;
revoke all on function private.route_template_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function private.route_template_command(uuid,uuid,text,jsonb) to authenticated;
create function public.route_template_command(org uuid,req uuid,act text,p jsonb) returns jsonb language sql security invoker set search_path='' as $$select private.route_template_command(org,req,act,p)$$;
revoke all on function public.route_template_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.route_template_command(uuid,uuid,text,jsonb) to authenticated;

create view public.dispatch_destination_status with(security_invoker=true) as
select d.*,p.display_name customer_name,(d.active and coalesce(p.active,false) and exists(select 1 from public.party_roles r where r.organization_id=d.organization_id and r.party_id=d.customer_id and r.role='customer')) usable
from public.dispatch_destinations d left join public.parties p on p.organization_id=d.organization_id and p.id=d.customer_id;
create view public.dispatch_route_status with(security_invoker=true) as
select t.*,b.name branch_name,coalesce(s.stop_count,0) stop_count,
(t.active and coalesce(b.active,false) and coalesce(s.stop_count,0)>0 and coalesce(s.all_usable,false)) usable
from public.dispatch_route_templates t left join public.branches b on b.organization_id=t.organization_id and b.id=t.branch_id
left join lateral(select count(*) stop_count,bool_and(coalesce(d.usable,false)) all_usable from public.dispatch_route_stops x left join public.dispatch_destination_status d on d.organization_id=x.organization_id and d.id=x.destination_id where x.organization_id=t.organization_id and x.route_id=t.id) s on true;
revoke all on public.dispatch_destination_status,public.dispatch_route_status from public,anon,authenticated;
grant select on public.dispatch_destination_status,public.dispatch_route_status to authenticated;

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
 if act is not null and (r.action is distinct from act or r.payload is distinct from case when r.action in ('destination.create','destination.edit','destination.archive','route.create','route.from_dispatch','route.edit','route.archive','dispatch.quick','opening.stage','opening.review','opening.cancel','opening.apply_cash','import.stage','import.commit','import.cancel','party.create','party.add_role','driver.configure','vehicle.create','presentation.create') then jsonb_build_object('digest',encode(sha256(convert_to(p::text,'UTF8')),'hex')) else p end) then return jsonb_build_object('status','conflict');end if;
 if jsonb_typeof(r.result->'id')='string' then result_id:=r.result->>'id';end if;
 return jsonb_build_object('status','confirmed','request_id',r.request_id,'action',r.action,'result_id',result_id,'recorded_at',r.created_at);
end $function$;
