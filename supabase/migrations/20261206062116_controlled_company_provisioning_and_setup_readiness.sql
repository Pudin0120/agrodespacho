create table private.company_provisioning_grants(
 user_id uuid primary key references auth.users(id),
 expires_at timestamptz not null,
 granted_at timestamptz not null default clock_timestamp(),
 consumed_at timestamptz,organization_id uuid unique references public.organizations(id),
 request_id uuid,request_payload jsonb,
 check((consumed_at is null and organization_id is null and request_id is null and request_payload is null) or
 (consumed_at is not null and organization_id is not null and request_id is not null and request_payload is not null))
);
alter table private.company_provisioning_grants enable row level security;
revoke all on private.company_provisioning_grants from public,anon,authenticated;
create function private.company_provisioning_status() returns text language plpgsql stable security definer set search_path='' as $$
declare actor uuid:=auth.uid();
begin
 if actor is null or not private.live_session() then raise exception 'not authorized' using errcode='42501';end if;
 if not exists(select 1 from auth.users u where u.id=actor and u.email_confirmed_at is not null) then return 'email_unverified';end if;
 if exists(select 1 from private.company_provisioning_grants g where g.user_id=actor and g.consumed_at is null and g.expires_at>statement_timestamp()) then return 'available';end if;
 return 'unavailable';
end $$;
create function private.company_provision(req uuid,p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();g private.company_provisioning_grants%rowtype;org uuid;branch_id uuid;company_name text;branch_name text;municipality_value text;address_value text;
begin
 if actor is null or not private.live_session() or not exists(select 1 from auth.users u where u.id=actor and u.email_confirmed_at is not null) then raise exception 'not authorized' using errcode='42501';end if;
 if req is null or jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>4096 or (p-array['name','branch_name','municipality','address'])<>'{}'::jsonb then raise exception 'invalid company request' using errcode='22023';end if;
 select * into g from private.company_provisioning_grants where user_id=actor for update;
 if not found then raise exception 'company provisioning not authorized' using errcode='42501';end if;
 if g.consumed_at is not null then
  if g.request_id=req and g.request_payload=p and private.has_role(g.organization_id,array['owner']) then return jsonb_build_object('id',g.organization_id);end if;
  raise exception 'company provisioning already consumed' using errcode='42501';
 end if;
 if g.expires_at<=clock_timestamp() then raise exception 'company provisioning expired' using errcode='42501';end if;
 company_name:=private.catalog_text(p->>'name',180,true);
 branch_name:=private.catalog_text(p->>'branch_name',180,true);
 municipality_value:=private.catalog_text(p->>'municipality',120,true);
 address_value:=private.catalog_text(p->>'address',250,false);
 if length(company_name)<2 or length(branch_name)<2 or length(municipality_value)<2 then raise exception 'invalid company details' using errcode='22023';end if;
 insert into public.organizations(name,country_code,currency_code,timezone) values(company_name,'CO','COP','America/Bogota') returning id into org;
 insert into public.memberships(organization_id,user_id,role,active) values(org,actor,'owner',true);
 insert into public.branches(organization_id,name,municipality,address) values(org,branch_name,municipality_value,address_value) returning id into branch_id;
 insert into public.organization_preferences(organization_id,updated_by) values(org,actor);
 update private.company_provisioning_grants set consumed_at=clock_timestamp(),organization_id=org,request_id=req,request_payload=p where user_id=actor;
 insert into public.audit_events(organization_id,actor_id,entity,operation,record_key) values(org,actor,'organizations','INSERT',jsonb_build_object('id',org));
 return jsonb_build_object('id',org);
end $$;
revoke all on function private.company_provisioning_status(),private.company_provision(uuid,jsonb) from public,anon,authenticated;
grant execute on function private.company_provisioning_status(),private.company_provision(uuid,jsonb) to authenticated;
create function public.company_provisioning_status() returns text language sql stable security invoker set search_path='' as $$select private.company_provisioning_status()$$;
create function public.company_provision(req uuid,p jsonb) returns jsonb language sql security invoker set search_path='' as $$select private.company_provision(req,p)$$;
revoke all on function public.company_provisioning_status(),public.company_provision(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.company_provisioning_status(),public.company_provision(uuid,jsonb) to authenticated;

create table public.company_setup_profiles(
 organization_id uuid primary key references public.organizations(id),
 business_mode text not null check(business_mode in ('direct','intermediation','mixed')),
 migration_mode text not null check(migration_mode in ('fresh','legacy_import')),
 intended_start date not null,revision int not null default 1 check(revision>0),
 updated_by uuid not null references auth.users(id),updated_at timestamptz not null default clock_timestamp(),
 confirmed_by uuid references auth.users(id),confirmed_at timestamptz,confirmed_revision int,
 confirmation_note text,confirmation_snapshot jsonb,
 check((confirmed_by is null and confirmed_at is null and confirmed_revision is null and confirmation_note is null and confirmation_snapshot is null) or
 (confirmed_by is not null and confirmed_at is not null and confirmed_revision>0 and length(confirmation_note) between 10 and 500 and jsonb_typeof(confirmation_snapshot)='object'))
);
create index company_setup_actor_idx on public.company_setup_profiles(updated_by);
create index company_setup_confirmer_idx on public.company_setup_profiles(confirmed_by);
alter table public.company_setup_profiles enable row level security;
revoke all on public.company_setup_profiles from public,anon,authenticated;
grant select on public.company_setup_profiles to authenticated;
create policy company_setup_read on public.company_setup_profiles for select to authenticated using(private.has_role(organization_id,array['owner','admin']));
create trigger company_setup_audit after insert or update on public.company_setup_profiles for each row execute function private.audit_change();

create function private.company_setup_readiness(org uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare today date;result jsonb;core jsonb;finance jsonb;
begin
 if auth.uid() is null or not private.has_role(org,array['owner','admin']) then raise exception 'not authorized' using errcode='42501';end if;
 select (statement_timestamp() at time zone timezone)::date into strict today from public.organizations where id=org;
 core:=jsonb_build_object(
 'branch',exists(select 1 from public.branches where organization_id=org and active),
 'owner',exists(select 1 from public.memberships where organization_id=org and active and role='owner'),
 'preferences',exists(select 1 from public.organization_preferences where organization_id=org),
 'supplier',exists(select 1 from public.parties p join public.party_roles r on r.organization_id=p.organization_id and r.party_id=p.id where p.organization_id=org and p.active and r.role in ('supplier','producer')),
 'customer',exists(select 1 from public.parties p join public.party_roles r on r.organization_id=p.organization_id and r.party_id=p.id where p.organization_id=org and p.active and r.role='customer'),
 'catalog',exists(select 1 from public.products p join public.presentations s on s.organization_id=p.organization_id and s.product_id=p.id where p.organization_id=org and p.active and s.active),
 'driver',exists(select 1 from public.driver_profiles d join public.parties p on p.organization_id=d.organization_id and p.id=d.party_id where d.organization_id=org and d.active and p.active and d.license_expires_on>=today),
 'vehicle',exists(select 1 from public.vehicles where organization_id=org and active and capacity_kg>0));
 finance:=jsonb_build_object(
 'cash_account',exists(select 1 from public.cash_accounts a join public.branches b on b.organization_id=a.organization_id and b.id=a.branch_id where a.organization_id=org and a.active and b.active),
 'ledger_accounts',exists(select 1 from public.ledger_accounts where organization_id=org and active and is_postable),
 'ledger_period',exists(select 1 from public.ledger_periods where organization_id=org and month_start=date_trunc('month',today)::date and status='open'),
 'internal_series',exists(select 1 from public.document_series where organization_id=org and status='approved' and today between valid_from and valid_to and next_number<=last_number),
 'independent_reviewer',(select count(*)>=2 from public.memberships where organization_id=org and active and role in ('owner','admin','accountant')));
 result:=jsonb_build_object('core',core,'finance',finance,'core_ready',not exists(select 1 from jsonb_each(core) e where e.value is distinct from 'true'::jsonb),'finance_baseline_ready',not exists(select 1 from jsonb_each(finance) e where e.value is distinct from 'true'::jsonb));
 return result;
end $$;
revoke all on function private.company_setup_readiness(uuid) from public,anon,authenticated;
grant execute on function private.company_setup_readiness(uuid) to authenticated;
create function public.company_setup_readiness(org uuid) returns jsonb language sql stable security invoker set search_path='' as $$select private.company_setup_readiness(org)$$;
revoke all on function public.company_setup_readiness(uuid) from public,anon,authenticated;
grant execute on function public.company_setup_readiness(uuid) to authenticated;

create function private.company_setup_command(org uuid,req uuid,act text,p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();prior private.command_requests%rowtype;s public.company_setup_profiles%rowtype;expected int;start_value date;ready jsonb;note_value text;answer jsonb;
begin
 if actor is null or not private.has_role(org,array['owner','admin']) then raise exception 'not authorized' using errcode='42501';end if;
 if req is null or act is null or act not in ('setup.configure','setup.confirm') or jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>4096 or coalesce(p->>'revision','')!~'^[0-9]{1,9}$' then raise exception 'invalid setup request' using errcode='22023';end if;
 perform 1 from public.organizations where id=org for update;
 if not private.has_role(org,array['owner','admin']) then raise exception 'not authorized' using errcode='42501';end if;
 select * into prior from private.command_requests where organization_id=org and request_id=req;
 if found then
  if prior.actor_id<>actor or prior.action<>act or prior.payload<>p then raise exception 'idempotency key conflict' using errcode='23505';end if;return prior.result;
 end if;
 expected:=(p->>'revision')::int;
 select * into s from public.company_setup_profiles where organization_id=org for update;
 if coalesce(s.revision,0)<>expected then raise exception 'setup revision changed' using errcode='22023';end if;
 if act='setup.configure' then
  if (p-array['revision','business_mode','migration_mode','intended_start'])<>'{}'::jsonb or coalesce(p->>'intended_start','')!~'^\d{4}-\d{2}-\d{2}$' then raise exception 'invalid setup request' using errcode='22023';end if;
  start_value:=(p->>'intended_start')::date;
  if start_value<date '2000-01-01' or start_value>current_date+730 then raise exception 'invalid setup date' using errcode='22023';end if;
  insert into public.company_setup_profiles(organization_id,business_mode,migration_mode,intended_start,updated_by)
  values(org,p->>'business_mode',p->>'migration_mode',start_value,actor)
  on conflict(organization_id) do update set business_mode=excluded.business_mode,migration_mode=excluded.migration_mode,intended_start=excluded.intended_start,revision=company_setup_profiles.revision+1,updated_by=actor,updated_at=clock_timestamp()
  returning * into s;
 else
  if not private.has_role(org,array['owner']) then raise exception 'not authorized' using errcode='42501';end if;
  if (p-array['revision','note'])<>'{}'::jsonb or expected=0 then raise exception 'invalid setup request' using errcode='22023';end if;
  note_value:=private.catalog_text(p->>'note',500,true);
  if length(note_value)<10 then raise exception 'setup note required' using errcode='22023';end if;
  ready:=private.company_setup_readiness(org);
  if ready->'core_ready' is distinct from 'true'::jsonb then raise exception 'setup core incomplete' using errcode='22023';end if;
  update public.company_setup_profiles set confirmed_by=actor,confirmed_at=clock_timestamp(),confirmed_revision=revision,confirmation_note=note_value,confirmation_snapshot=ready where organization_id=org returning * into s;
 end if;
 answer:=jsonb_build_object('id',org,'revision',s.revision);
 insert into private.command_requests(organization_id,request_id,actor_id,action,payload,result) values(org,req,actor,act,p,answer);return answer;
end $$;
revoke all on function private.company_setup_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function private.company_setup_command(uuid,uuid,text,jsonb) to authenticated;
create function public.company_setup_command(org uuid,req uuid,act text,p jsonb) returns jsonb language sql security invoker set search_path='' as $$select private.company_setup_command(org,req,act,p)$$;
revoke all on function public.company_setup_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.company_setup_command(uuid,uuid,text,jsonb) to authenticated;
;
