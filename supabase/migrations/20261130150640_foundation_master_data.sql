create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to authenticated;
create table public.organizations (
 id uuid primary key default gen_random_uuid(), name text not null check (length(trim(name)) between 2 and 180),
 country_code char(2) not null default 'CO', currency_code char(3) not null default 'COP', timezone text not null default 'America/Bogota',
 created_at timestamptz not null default now()
);
create table public.memberships (
 organization_id uuid not null references public.organizations(id), user_id uuid not null references auth.users(id),
 role text not null check(role in ('owner','admin','commercial','logistics','accountant','viewer')),
 active boolean not null default true, created_at timestamptz not null default now(), primary key(organization_id,user_id)
);
create index memberships_user_idx on public.memberships(user_id,organization_id) where active;
create function private.has_role(org uuid, allowed text[]) returns boolean language sql stable security definer set search_path = '' as $$
 select exists(select 1 from public.memberships m where m.organization_id=org and m.user_id=(select auth.uid()) and m.active and m.role=any(allowed))
$$;
revoke all on function private.has_role(uuid,text[]) from public, anon, authenticated;
grant execute on function private.has_role(uuid,text[]) to authenticated;
create table public.branches (
 id uuid primary key default gen_random_uuid(), organization_id uuid not null references public.organizations(id), name text not null check(length(trim(name))>0),
 municipality text, address text, active boolean not null default true, created_at timestamptz not null default now(), unique(organization_id,id), unique(organization_id,name)
);
create table public.parties (
 id uuid primary key default gen_random_uuid(), organization_id uuid not null references public.organizations(id), display_name text not null check(length(trim(display_name))>0),
 person_type text not null check(person_type in ('natural','legal')), document_type text, document_number text, phone text, email text,
 municipality text, active boolean not null default true, created_at timestamptz not null default now(), unique(organization_id,id),
 check((document_type is null)=(document_number is null)), unique(organization_id,document_type,document_number)
);
create table public.party_roles (
 organization_id uuid not null, party_id uuid not null, role text not null check(role in ('producer','supplier','customer','driver','vehicle_owner','carrier','loader','unloader','broker')),
 primary key(organization_id,party_id,role), foreign key(organization_id,party_id) references public.parties(organization_id,id)
);
create table public.products (
 id uuid primary key default gen_random_uuid(), organization_id uuid not null references public.organizations(id), sku text not null, name text not null check(length(trim(name))>0),
 family text not null, variety text, grade text, active boolean not null default true, created_at timestamptz not null default now(), unique(organization_id,id), unique(organization_id,sku)
);
create table public.presentations (
 id uuid primary key default gen_random_uuid(), organization_id uuid not null, product_id uuid not null, name text not null,
 unit text not null check(unit in ('bag','kg','tonne','crate','unit')), nominal_kg numeric(14,3) check(nominal_kg>0),
 active boolean not null default true, unique(organization_id,id), unique(organization_id,product_id,id), unique(organization_id,product_id,name),
 foreign key(organization_id,product_id) references public.products(organization_id,id)
);
create table public.daily_prices (
 id uuid primary key default gen_random_uuid(), organization_id uuid not null, product_id uuid not null, presentation_id uuid not null,
 market text not null, price_date date not null, price_type text not null check(price_type in ('reference','purchase','sale')),
 amount numeric(18,4) not null check(amount>=0), currency_code char(3) not null default 'COP', source text not null default 'manual',
 created_by uuid default auth.uid() references auth.users(id), created_at timestamptz not null default now(),
 foreign key(organization_id,product_id,presentation_id) references public.presentations(organization_id,product_id,id)
);
create index daily_prices_lookup_idx on public.daily_prices(organization_id,product_id,presentation_id,price_date desc);
create table public.vehicles (
 id uuid primary key default gen_random_uuid(), organization_id uuid not null references public.organizations(id), plate text not null check(plate=upper(trim(plate)) and length(plate) between 3 and 12),
 vehicle_type text not null, brand text, model_year smallint check(model_year between 1900 and 2100), capacity_kg numeric(14,3) check(capacity_kg>0),
 owner_party_id uuid, active boolean not null default true, created_at timestamptz not null default now(), unique(organization_id,id), unique(organization_id,plate),
 foreign key(organization_id,owner_party_id) references public.parties(organization_id,id)
);
create index vehicles_owner_idx on public.vehicles(organization_id,owner_party_id);
create table public.driver_profiles (
 organization_id uuid not null, party_id uuid not null, license_category text, license_expires_on date, active boolean not null default true,
 primary key(organization_id,party_id), foreign key(organization_id,party_id) references public.parties(organization_id,id)
);
create table public.audit_events (
 id bigint generated always as identity primary key, organization_id uuid not null references public.organizations(id), actor_id uuid,
 entity text not null, operation text not null, record_key jsonb not null, occurred_at timestamptz not null default now()
);
create index audit_events_org_time_idx on public.audit_events(organization_id,occurred_at desc);
create function private.audit_change() returns trigger language plpgsql security definer set search_path='' as $$
 declare r jsonb; begin
 if TG_OP='DELETE' then r:=to_jsonb(OLD); else r:=to_jsonb(NEW); end if;
 insert into public.audit_events(organization_id,actor_id,entity,operation,record_key)
 values ((r->>'organization_id')::uuid,auth.uid(),TG_TABLE_NAME,TG_OP,jsonb_strip_nulls(jsonb_build_object('id',r->'id','party_id',r->'party_id','user_id',r->'user_id','role',r->'role')));
 if TG_OP='DELETE' then return OLD; else return NEW; end if;
 end $$;
revoke all on function private.audit_change() from public, anon, authenticated;
do $$ declare t text; read_roles text; write_roles text; begin
 foreach t in array array['branches','parties','party_roles','products','presentations','daily_prices','vehicles','driver_profiles','memberships'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('revoke all on public.%I from anon, authenticated',t);
 execute format('create trigger audit_change after insert or update or delete on public.%I for each row execute function private.audit_change()',t);
 if t='memberships' then continue; end if;
 if t in ('parties','party_roles','driver_profiles','vehicles') then
 read_roles:='ARRAY[''owner'',''admin'',''commercial'',''logistics'',''accountant'']';
 elsif t='daily_prices' then
 read_roles:='ARRAY[''owner'',''admin'',''commercial'',''accountant'']';
 else read_roles:='ARRAY[''owner'',''admin'',''commercial'',''logistics'',''accountant'',''viewer'']'; end if;
 if t in ('branches') then write_roles:='ARRAY[''owner'',''admin'']';
 elsif t in ('vehicles','driver_profiles') then write_roles:='ARRAY[''owner'',''admin'',''logistics'']';
 elsif t in ('parties','party_roles') then write_roles:='ARRAY[''owner'',''admin'',''commercial'',''logistics'']';
 else write_roles:='ARRAY[''owner'',''admin'',''commercial'']'; end if;
 execute format('grant select, insert on public.%I to authenticated',t);
 if t<>'daily_prices' then execute format('grant update on public.%I to authenticated',t); end if;
 execute format('create policy tenant_read on public.%I for select to authenticated using (private.has_role(organization_id,%s))',t,read_roles);
 execute format('create policy tenant_insert on public.%I for insert to authenticated with check (private.has_role(organization_id,%s))',t,write_roles);
 if t<>'daily_prices' then execute format('create policy tenant_update on public.%I for update to authenticated using (private.has_role(organization_id,%s)) with check (private.has_role(organization_id,%s))',t,write_roles,write_roles); end if;
 end loop;
 end $$;
alter table public.organizations enable row level security;
alter table public.audit_events enable row level security;
revoke all on public.organizations,public.audit_events from anon,authenticated;
grant select on public.organizations,public.memberships,public.audit_events to authenticated;
create policy organizations_read on public.organizations for select to authenticated using(private.has_role(id,array['owner','admin','commercial','logistics','accountant','viewer']));
create policy memberships_read on public.memberships for select to authenticated using(user_id=(select auth.uid()) or private.has_role(organization_id,array['owner','admin']));
create policy audit_read on public.audit_events for select to authenticated using(private.has_role(organization_id,array['owner','admin']));
create function private.prevent_tenant_change() returns trigger language plpgsql set search_path='' as $$ begin
 if NEW.organization_id is distinct from OLD.organization_id then raise exception 'organization_id is immutable'; end if; return NEW; end $$;
revoke all on function private.prevent_tenant_change() from public,anon,authenticated;
do $$ declare t text; begin foreach t in array array['branches','parties','party_roles','products','presentations','vehicles','driver_profiles','memberships'] loop
 execute format('create trigger tenant_immutable before update on public.%I for each row execute function private.prevent_tenant_change()',t); end loop; end $$;
