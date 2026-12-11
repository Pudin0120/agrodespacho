begin;
-- Reviewed external aggregates; never individual company financial records.
-- This pending extension depends on the FI classification foundation.
create table public.fi_sector_references(
 id uuid primary key default gen_random_uuid(),
 organization_id uuid not null references public.organizations(id),
 reference_year integer not null check(reference_year between 2000 and 2100),
 country_code text not null default 'CO' check(country_code='CO'),
 ciiu_code text not null check(ciiu_code~'^[0-9]{4}$'),
 company_size text not null check(company_size in ('micro','small','medium','large','all')),
 geography text not null check(length(trim(geography)) between 2 and 160),
 cohort_definition text not null check(length(trim(cohort_definition)) between 10 and 1000),
 publisher text not null check(length(trim(publisher)) between 2 and 180),
 publication_title text not null check(length(trim(publication_title)) between 3 and 240),
 source_url text not null check(length(source_url)<=1000 and source_url~'^https://[A-Za-z0-9.-]+(:[0-9]{1,5})?([/?#]|$)' and source_url!~'[[:space:]]'),
 source_locator text not null check(length(trim(source_locator)) between 2 and 200),
 publication_date date not null,
 methodology text not null check(length(trim(methodology)) between 10 and 2000),
 metrics jsonb not null check(jsonb_typeof(metrics)='array' and jsonb_array_length(metrics) between 1 and 4),
 proposed_by uuid not null references auth.users(id),
 proposed_at timestamptz not null default clock_timestamp(),
 unique(organization_id,id),
 check(publication_date>=make_date(reference_year+1,1,1))
);
create index fi_sector_reference_scope_idx on public.fi_sector_references(organization_id,reference_year,ciiu_code,company_size,proposed_at desc);
create index fi_sector_reference_proposer_idx on public.fi_sector_references(proposed_by);
create table public.fi_sector_reference_decisions(
 organization_id uuid not null,
 reference_id uuid not null,
 decision text not null check(decision in ('approved','rejected','withdrawn')),
 decided_by uuid not null references auth.users(id),
 decided_at timestamptz not null default clock_timestamp(),
 note text not null check(length(trim(note)) between 5 and 1000),
 primary key(organization_id,reference_id),
 foreign key(organization_id,reference_id) references public.fi_sector_references(organization_id,id)
);
create index fi_sector_reference_decider_idx on public.fi_sector_reference_decisions(decided_by);
alter table public.fi_sector_references enable row level security;
alter table public.fi_sector_reference_decisions enable row level security;
revoke all on public.fi_sector_references,public.fi_sector_reference_decisions from public,anon,authenticated;
grant select on public.fi_sector_references,public.fi_sector_reference_decisions to authenticated;
create policy fi_sector_reference_read on public.fi_sector_references for select to authenticated using(private.has_role(organization_id,array['owner','admin','accountant']));
create policy fi_sector_decision_read on public.fi_sector_reference_decisions for select to authenticated using(private.has_role(organization_id,array['owner','admin','accountant']));
create trigger fi_sector_reference_immutable before update or delete on public.fi_sector_references for each row execute function private.fi_immutable();
create trigger fi_sector_reference_decision_immutable before update or delete on public.fi_sector_reference_decisions for each row execute function private.fi_immutable();
create view public.fi_sector_reference_status with(security_invoker=true) as
select r.*,coalesce(d.decision,'pending') status,d.decided_by,d.decided_at,d.note decision_note
from public.fi_sector_references r
left join public.fi_sector_reference_decisions d on d.organization_id=r.organization_id and d.reference_id=r.id;
revoke all on public.fi_sector_reference_status from public,anon,authenticated;
grant select on public.fi_sector_reference_status to authenticated;

create function private.fi_sector_validate_metrics(items jsonb) returns void
language plpgsql security invoker set search_path='' as $$
declare row_value jsonb; key_value text; seen text[]:=array[]::text[]; med numeric; lower_value numeric; upper_value numeric;
begin
 if jsonb_typeof(items) is distinct from 'array' then raise exception 'invalid reference metrics' using errcode='22023';end if;
 if jsonb_array_length(items) not between 1 and 4 then raise exception 'invalid reference metrics' using errcode='22023';end if;
 for row_value in select value from jsonb_array_elements(items) loop
  if jsonb_typeof(row_value) is distinct from 'object' then raise exception 'invalid metric object' using errcode='22023';end if;
  if (select count(*) from jsonb_object_keys(row_value))<>5 or not(row_value ?& array['key','median','p25','p75','sample_count']) then raise exception 'invalid metric keys' using errcode='22023';end if;
  key_value:=row_value->>'key';
  if jsonb_typeof(row_value->'key') is distinct from 'string' or key_value not in ('direct_margin','operating_margin','net_margin','liabilities_to_assets') or key_value=any(seen) then raise exception 'invalid metric key' using errcode='22023';end if;
  seen:=array_append(seen,key_value);
  if jsonb_typeof(row_value->'sample_count') is distinct from 'number' or coalesce(row_value->>'sample_count','')!~'^[0-9]{1,9}$' then raise exception 'invalid sample count' using errcode='22023';end if;
  if (row_value->>'sample_count')::integer<5 then raise exception 'sample below minimum disclosure threshold' using errcode='22023';end if;
  if jsonb_typeof(row_value->'median') is distinct from 'string' or coalesce(row_value->>'median','')!~'^-?[0-9]{1,8}([.][0-9]{1,4})?$' then raise exception 'invalid median' using errcode='22023';end if;
  med:=(row_value->>'median')::numeric;
  if key_value='liabilities_to_assets' and med<0 then raise exception 'invalid liabilities ratio' using errcode='22023';end if;
  if row_value->'p25'='null'::jsonb and row_value->'p75'='null'::jsonb then continue;end if;
  if jsonb_typeof(row_value->'p25') is distinct from 'string' or jsonb_typeof(row_value->'p75') is distinct from 'string' or coalesce(row_value->>'p25','')!~'^-?[0-9]{1,8}([.][0-9]{1,4})?$' or coalesce(row_value->>'p75','')!~'^-?[0-9]{1,8}([.][0-9]{1,4})?$' then raise exception 'invalid quartiles' using errcode='22023';end if;
  lower_value:=(row_value->>'p25')::numeric;upper_value:=(row_value->>'p75')::numeric;
  if lower_value>med or med>upper_value or (key_value='liabilities_to_assets' and lower_value<0) then raise exception 'inconsistent quartiles' using errcode='22023';end if;
 end loop;
end $$;
revoke all on function private.fi_sector_validate_metrics(jsonb) from public,anon,authenticated;

create function private.fi_sector_reference_command(org uuid,req uuid,act text,p jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();prior private.command_requests%rowtype;reference_row public.fi_sector_reference_status%rowtype;reference_key uuid;yr integer;published date;decision_value text;answer jsonb;
begin
 if actor is null or not private.has_role(org,array['owner','admin','accountant']) then raise exception 'not authorized' using errcode='42501';end if;
 if req is null or coalesce(act,'') not in ('fi.sector.propose','fi.sector.decide') or jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>16000 then raise exception 'invalid command' using errcode='22023';end if;
 perform 1 from public.organizations where id=org for update;
 if not found or not private.has_role(org,array['owner','admin','accountant']) then raise exception 'not authorized' using errcode='42501';end if;
 select * into prior from private.command_requests where organization_id=org and request_id=req;
 if found then
  if prior.actor_id<>actor or prior.action<>act or prior.payload<>p then raise exception 'idempotency key conflict' using errcode='23505';end if;
  return prior.result;
 end if;
 if act='fi.sector.propose' then
  perform private.fi_event_keys(p,array['reference_year','ciiu_code','company_size','geography','cohort_definition','publisher','publication_title','source_url','source_locator','publication_date','methodology','metrics']);
  if jsonb_typeof(p->'reference_year') is distinct from 'number' or coalesce(p->>'reference_year','')!~'^[0-9]{4}$' then raise exception 'invalid reference year' using errcode='22023';end if;
  yr:=(p->>'reference_year')::integer;
  if yr not between 2000 and 2100 then raise exception 'invalid reference year' using errcode='22023';end if;
  if exists(select 1 from unnest(array['ciiu_code','company_size','geography','cohort_definition','publisher','publication_title','source_url','source_locator','publication_date','methodology']) k where jsonb_typeof(p->k) is distinct from 'string') then raise exception 'invalid reference fields' using errcode='22023';end if;
  if coalesce(p->>'publication_date','')!~'^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then raise exception 'invalid publication date' using errcode='22023';end if;
  published:=(p->>'publication_date')::date;
  if published<make_date(yr+1,1,1) or published>current_date then raise exception 'invalid publication date' using errcode='22023';end if;
  perform private.fi_sector_validate_metrics(p->'metrics');
  insert into public.fi_sector_references(organization_id,reference_year,ciiu_code,company_size,geography,cohort_definition,publisher,publication_title,source_url,source_locator,publication_date,methodology,metrics,proposed_by)
  values(org,yr,trim(p->>'ciiu_code'),p->>'company_size',trim(p->>'geography'),trim(p->>'cohort_definition'),trim(p->>'publisher'),trim(p->>'publication_title'),trim(p->>'source_url'),trim(p->>'source_locator'),published,trim(p->>'methodology'),p->'metrics',actor)
  returning id into reference_key;
  answer:=jsonb_build_object('id',reference_key,'status','pending');
 else
  perform private.fi_event_keys(p,array['id','decision','note']);
  reference_key:=(p->>'id')::uuid;
  decision_value:=private.fi_event_choice(p,'decision',array['approved','rejected','withdrawn']);
  if jsonb_typeof(p->'note') is distinct from 'string' or length(trim(p->>'note')) not between 5 and 1000 then raise exception 'review reason required' using errcode='22023';end if;
  select * into strict reference_row from public.fi_sector_reference_status where organization_id=org and id=reference_key;
  if reference_row.status<>'pending' then raise exception 'decision already recorded' using errcode='40001';end if;
  if decision_value='withdrawn' then
   if actor<>reference_row.proposed_by then raise exception 'only proposer may withdraw' using errcode='42501';end if;
  elsif actor=reference_row.proposed_by or not private.has_role(org,array['owner','admin']) then
   raise exception 'independent review required' using errcode='42501';
  end if;
  insert into public.fi_sector_reference_decisions(organization_id,reference_id,decision,decided_by,note) values(org,reference_key,decision_value,actor,trim(p->>'note'));
  answer:=jsonb_build_object('id',reference_key,'status',decision_value);
 end if;
 insert into private.command_requests(organization_id,request_id,actor_id,action,payload,result) values(org,req,actor,act,p,answer);
 return answer;
end $$;
revoke all on function private.fi_sector_reference_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function private.fi_sector_reference_command(uuid,uuid,text,jsonb) to authenticated;
create function public.fi_sector_reference_command(org uuid,req uuid,act text,p jsonb) returns jsonb
language sql security invoker set search_path='' as $$select private.fi_sector_reference_command(org,req,act,p)$$;
revoke all on function public.fi_sector_reference_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.fi_sector_reference_command(uuid,uuid,text,jsonb) to authenticated;
commit;
