-- Reference imports are isolated from negotiated daily_prices. Source provenance is declared by uploader, not authenticated by DANE.
create table public.sipsa_imports(
 id uuid primary key default gen_random_uuid(),organization_id uuid not null references public.organizations(id),
 source_url text not null check(source_url ~ '^https://(www\.)?dane\.gov\.co/[^[:space:]]+$'),
 source_scope text not null check(source_scope in ('market','city')),
 declared_sha256 text not null check(declared_sha256~'^[0-9a-f]{64}$'),
 source_note text not null check(length(source_note) between 5 and 500),
 status text not null default 'draft' check(status in ('draft','approved','rejected')),
 row_count int not null check(row_count between 1 and 250),created_by uuid not null references auth.users(id),created_at timestamptz not null default now(),
 reviewed_by uuid references auth.users(id),reviewed_at timestamptz,review_note text,
 unique(organization_id,id),unique(organization_id,declared_sha256),
 check((status='draft' and reviewed_by is null and reviewed_at is null) or (status<>'draft' and reviewed_by is not null and reviewed_by<>created_by and reviewed_at is not null))
);
create table public.sipsa_observations(
 id uuid primary key default gen_random_uuid(),organization_id uuid not null,import_id uuid not null,
 product_code text not null check(product_code~'^[A-Za-z0-9_-]{1,40}$'),product_name text not null check(length(product_name) between 1 and 180),
 market_code text not null check(market_code~'^[A-Za-z0-9_-]{1,40}$'),market_name text not null check(length(market_name) between 1 and 180),
 price_date date not null, min_cop_kg numeric, max_cop_kg numeric, avg_cop_kg numeric not null,
 foreign key(organization_id,import_id) references public.sipsa_imports(organization_id,id),
 unique(organization_id,import_id,product_code,market_code,price_date),
 check(avg_cop_kg>0 and avg_cop_kg<=1000000000 and ((min_cop_kg is null and max_cop_kg is null) or (min_cop_kg is not null and max_cop_kg is not null and min_cop_kg>0 and min_cop_kg<=avg_cop_kg and avg_cop_kg<=max_cop_kg and max_cop_kg<=1000000000)))
);
create table public.sipsa_mappings(
 id uuid primary key default gen_random_uuid(),organization_id uuid not null references public.organizations(id),
 source_scope text not null check(source_scope in ('market','city')),product_code text not null check(product_code~'^[A-Za-z0-9_-]{1,40}$'),market_code text not null check(market_code~'^[A-Za-z0-9_-]{1,40}$'),
 product_id uuid not null,local_market text not null check(length(local_market) between 2 and 120),reason text not null check(length(reason) between 5 and 500),
 created_by uuid not null references auth.users(id),created_at timestamptz not null default now(),
 foreign key(organization_id,product_id) references public.products(organization_id,id),unique(organization_id,source_scope,product_code,market_code)
);
create index sipsa_import_actor_idx on public.sipsa_imports(created_by);
create index sipsa_review_actor_idx on public.sipsa_imports(reviewed_by);
create index sipsa_observations_key_idx on public.sipsa_observations(organization_id,product_code,market_code,price_date desc);
create index sipsa_mapping_product_idx on public.sipsa_mappings(organization_id,product_id);
create index sipsa_mapping_actor_idx on public.sipsa_mappings(created_by);
alter table public.sipsa_imports enable row level security;
alter table public.sipsa_observations enable row level security;
alter table public.sipsa_mappings enable row level security;
revoke all on public.sipsa_imports,public.sipsa_observations,public.sipsa_mappings from public,anon,authenticated;
grant select on public.sipsa_imports,public.sipsa_observations,public.sipsa_mappings to authenticated;
create policy sipsa_import_read on public.sipsa_imports for select to authenticated using(private.has_role(organization_id,array['owner','admin','commercial','accountant']));
create policy sipsa_observation_read on public.sipsa_observations for select to authenticated using(private.has_role(organization_id,array['owner','admin','commercial','accountant']));
create policy sipsa_mapping_read on public.sipsa_mappings for select to authenticated using(private.has_role(organization_id,array['owner','admin','commercial','accountant']));
create trigger audit_change after insert or update on public.sipsa_imports for each row execute function private.audit_change();
create trigger audit_change after insert on public.sipsa_mappings for each row execute function private.audit_change();
create function private.sipsa_command(org uuid,req uuid,act text,p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); prior private.command_requests%rowtype; fingerprint jsonb; result jsonb; rid uuid; batch public.sipsa_imports%rowtype; today date; curr char(3); r jsonb; val text; day_value date; lo numeric; hi numeric; av numeric;
begin
 if actor is null or not private.has_role(org,array['owner','admin','commercial','accountant']) then raise exception 'not authorized' using errcode='42501';end if;
 if req is null or act is null or act not in ('sipsa.import','sipsa.approve','sipsa.reject','sipsa.map') or jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>524288 then raise exception 'invalid SIPSA request' using errcode='22023';end if;
 select currency_code,(now() at time zone timezone)::date into strict curr,today from public.organizations where id=org for update;
 if curr<>'COP' or not private.has_role(org,case when act='sipsa.import' then array['owner','admin','commercial'] when act='sipsa.map' then array['owner','admin'] else array['owner','admin','accountant'] end) then raise exception 'not authorized' using errcode='42501';end if;
 fingerprint:=jsonb_build_object('digest',encode(sha256(convert_to(p::text,'UTF8')),'hex'));
 select * into prior from private.command_requests where organization_id=org and request_id=req;
 if found then
  if prior.actor_id<>actor or prior.action<>act or prior.payload<>fingerprint then raise exception 'idempotency key conflict' using errcode='23505';end if;return prior.result;
 end if;
 if act='sipsa.import' then
  if (p-array['source_url','source_scope','declared_sha256','source_note','unit_confirmed','rows'])<>'{}'::jsonb or p->'unit_confirmed' is distinct from 'true'::jsonb or jsonb_typeof(p->'rows') is distinct from 'array' or jsonb_array_length(p->'rows') not between 1 and 250 then raise exception 'confirm COP/kg and valid import rows' using errcode='22023';end if;
  insert into public.sipsa_imports(organization_id,source_url,source_scope,declared_sha256,source_note,row_count,created_by) values(org,private.catalog_text(p->>'source_url',500,true),p->>'source_scope',p->>'declared_sha256',private.catalog_text(p->>'source_note',500,true),jsonb_array_length(p->'rows'),actor) returning id into rid;
  for r in select value from jsonb_array_elements(p->'rows') loop
   if jsonb_typeof(r) is distinct from 'object' or (r-array['product_code','product_name','market_code','market_name','price_date','min_cop_kg','max_cop_kg','avg_cop_kg'])<>'{}'::jsonb or (r->>'price_date') is null or (r->>'price_date')!~'^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then raise exception 'invalid SIPSA row' using errcode='22023';end if;
   day_value:=(r->>'price_date')::date;
   if day_value<'2012-01-01' or day_value>today then raise exception 'invalid SIPSA date' using errcode='22023';end if;
   foreach val in array array[r->>'avg_cop_kg',r->>'min_cop_kg',r->>'max_cop_kg'] loop
    if val is not null and val!~'^[0-9]{1,10}(\.[0-9]{1,40})?$' then raise exception 'invalid SIPSA decimal' using errcode='22023';end if;
   end loop;
   av:=(r->>'avg_cop_kg')::numeric;lo:=(r->>'min_cop_kg')::numeric;hi:=(r->>'max_cop_kg')::numeric;
   insert into public.sipsa_observations(organization_id,import_id,product_code,product_name,market_code,market_name,price_date,min_cop_kg,max_cop_kg,avg_cop_kg) values(org,rid,r->>'product_code',private.catalog_text(r->>'product_name',180,true),r->>'market_code',private.catalog_text(r->>'market_name',180,true),day_value,lo,hi,av);
  end loop;
 elsif act='sipsa.map' then
  if not exists(select 1 from public.sipsa_observations o join public.sipsa_imports b on b.organization_id=o.organization_id and b.id=o.import_id where o.organization_id=org and b.status='approved' and b.source_scope=p->>'source_scope' and o.product_code=p->>'product_code' and o.market_code=p->>'market_code') then raise exception 'approved source required';end if;
  if not exists(select 1 from public.products where organization_id=org and id=(p->>'product_id')::uuid and active) then raise exception 'invalid active product';end if;
  insert into public.sipsa_mappings(organization_id,source_scope,product_code,market_code,product_id,local_market,reason,created_by) values(org,p->>'source_scope',p->>'product_code',p->>'market_code',(p->>'product_id')::uuid,private.catalog_text(p->>'local_market',120,true),private.catalog_text(p->>'reason',500,true),actor) returning id into rid;
 else
  select * into strict batch from public.sipsa_imports where organization_id=org and id=(p->>'id')::uuid and status='draft';
  if batch.created_by=actor then raise exception 'independent review required' using errcode='42501';end if;
  if length(coalesce(trim(p->>'reason'),''))<5 then raise exception 'review reason required' using errcode='22023';end if;
  update public.sipsa_imports set status=case when act='sipsa.approve' then 'approved' else 'rejected' end,reviewed_by=actor,reviewed_at=now(),review_note=private.catalog_text(p->>'reason',500,true) where id=batch.id;rid:=batch.id;
 end if;
 result:=jsonb_build_object('id',rid);insert into private.command_requests(organization_id,request_id,actor_id,action,payload,result) values(org,req,actor,act,fingerprint,result);return result;
end $$;
revoke all on function private.sipsa_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function private.sipsa_command(uuid,uuid,text,jsonb) to authenticated;
create function public.sipsa_command(org uuid,req uuid,act text,p jsonb) returns jsonb language sql security invoker set search_path='' as $$select private.sipsa_command(org,req,act,p)$$;
revoke all on function public.sipsa_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.sipsa_command(uuid,uuid,text,jsonb) to authenticated;
create view public.sipsa_latest with(security_invoker=true) as
 select distinct on(o.organization_id,b.source_scope,o.product_code,o.market_code,o.price_date)
 o.*,b.source_scope,b.source_url,b.declared_sha256,b.reviewed_at
 from public.sipsa_observations o join public.sipsa_imports b on b.organization_id=o.organization_id and b.id=o.import_id
 where b.status='approved' order by o.organization_id,b.source_scope,o.product_code,o.market_code,o.price_date,b.reviewed_at desc,b.created_at desc,b.id desc;
create view public.sipsa_comparison with(security_invoker=true) as
 select s.organization_id,s.id observation_id,s.source_scope,s.product_code,s.product_name,s.market_code,s.market_name,s.price_date,s.avg_cop_kg,
 m.product_id,m.local_market,h.presentation_id,ps.name presentation_name,ps.nominal_kg,
 case when ps.nominal_kg>0 then round(h.purchase_price/ps.nominal_kg,4) end purchase_cop_kg,
 case when ps.nominal_kg>0 then round(h.sale_price/ps.nominal_kg,4) end sale_cop_kg,
 case when ps.nominal_kg>0 and h.sale_price is not null then round((h.sale_price/ps.nominal_kg/s.avg_cop_kg-1)*100,2) end sale_difference_pct,
 case when m.id is null then 'unmapped' when h.presentation_id is null then 'no_same_day_price' when ps.nominal_kg is null then 'unknown_weight' else 'comparable' end comparison_status
 from public.sipsa_latest s left join public.sipsa_mappings m on m.organization_id=s.organization_id and m.source_scope=s.source_scope and m.product_code=s.product_code and m.market_code=s.market_code
 left join public.bi_price_history h on h.organization_id=m.organization_id and h.product_id=m.product_id and h.market=m.local_market and h.price_date=s.price_date and h.currency_code='COP' and (h.purchase_price is not null or h.sale_price is not null)
 left join public.presentations ps on ps.organization_id=h.organization_id and ps.id=h.presentation_id;
revoke all on public.sipsa_latest,public.sipsa_comparison from public,anon,authenticated;
grant select on public.sipsa_latest,public.sipsa_comparison to authenticated;
