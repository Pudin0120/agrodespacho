create table public.fiscal_provider_profiles(
 id uuid primary key default gen_random_uuid(),
 organization_id uuid not null references public.organizations(id),
 provider_code text not null check(provider_code~'^[a-z][a-z0-9_-]{2,39}$'),
 display_name text not null check(length(btrim(display_name)) between 3 and 120),
 environment text not null check(environment in ('sandbox','production')),
 capabilities text[] not null check(cardinality(capabilities) between 1 and 6 and capabilities <@ array['sale_invoice','commission_invoice','support_document','credit_note','debit_note','support_adjustment']::text[] and array_position(capabilities,null) is null),
 contract_reference text not null check(length(btrim(contract_reference)) between 3 and 160),
 adapter_key text not null check(adapter_key~'^[a-z][a-z0-9_-]{2,63}$'),
 timeout_seconds int not null check(timeout_seconds between 5 and 120),
 status text not null default 'draft' check(status in ('draft','reviewed','rejected','retired')),
 revision int not null default 1 check(revision>0),
 created_by uuid not null references auth.users(id),created_at timestamptz not null default clock_timestamp(),
 updated_at timestamptz not null default clock_timestamp(),
 reviewed_by uuid references auth.users(id),reviewed_at timestamptz,review_note text,
 retired_by uuid references auth.users(id),retired_at timestamptz,retirement_reason text,
 unique(organization_id,id),
 check((reviewed_by is null)=(reviewed_at is null)),
 check((retired_by is null)=(retired_at is null))
);
create unique index fiscal_provider_active_code on public.fiscal_provider_profiles(organization_id,provider_code,environment) where status in ('draft','reviewed');
create index fiscal_provider_created_by_idx on public.fiscal_provider_profiles(created_by);
create index fiscal_provider_reviewed_by_idx on public.fiscal_provider_profiles(reviewed_by);
create index fiscal_provider_retired_by_idx on public.fiscal_provider_profiles(retired_by);
alter table public.fiscal_provider_profiles enable row level security;
revoke all on public.fiscal_provider_profiles from public,anon,authenticated;
grant select on public.fiscal_provider_profiles to authenticated;
create policy fiscal_provider_read on public.fiscal_provider_profiles for select to authenticated using(private.has_role(organization_id,array['owner','admin','accountant']));
create trigger fiscal_provider_audit after insert or update on public.fiscal_provider_profiles for each row execute function private.audit_change();

create function private.fiscal_provider_command(org uuid,req uuid,act text,p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); prior private.command_requests%rowtype; profile public.fiscal_provider_profiles%rowtype; result jsonb; caps text[]; code text; env text; title text; contract text; adapter text; timeout_value int; note text; expected int;
begin
 if actor is null or not private.has_role(org,array['owner','admin']) then raise exception 'not authorized' using errcode='42501';end if;
 if req is null or act is null or act not in ('provider.create','provider.revise','provider.review','provider.retire') or jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>8192 then raise exception 'invalid provider request' using errcode='22023';end if;
 perform 1 from public.organizations where id=org for update;
 if not private.has_role(org,array['owner','admin']) then raise exception 'not authorized' using errcode='42501';end if;
 select * into prior from private.command_requests where organization_id=org and request_id=req;
 if found then
  if prior.actor_id<>actor or prior.action<>act or prior.payload<>p then raise exception 'idempotency key conflict' using errcode='23505';end if;
  return prior.result;
 end if;
 if act<>'provider.create' then
  if coalesce(p->>'revision','')!~'^[1-9][0-9]{0,8}$' then raise exception 'invalid provider revision' using errcode='22023';end if;
  expected:=(p->>'revision')::int;
  select * into strict profile from public.fiscal_provider_profiles where organization_id=org and id=(p->>'id')::uuid for update;
  if profile.revision<>expected then raise exception 'provider revision changed' using errcode='22023';end if;
 end if;
 if act in ('provider.create','provider.revise') then
  if (p-array['id','revision','provider_code','display_name','environment','capabilities','contract_reference','adapter_key','timeout_seconds'])<>'{}'::jsonb or jsonb_typeof(p->'capabilities') is distinct from 'array' then raise exception 'invalid provider configuration' using errcode='22023';end if;
  if jsonb_array_length(p->'capabilities') not between 1 and 6 then raise exception 'invalid provider capabilities' using errcode='22023';end if;
  select array_agg(distinct value order by value) into caps from jsonb_array_elements_text(p->'capabilities');
  if cardinality(caps)<>jsonb_array_length(p->'capabilities') or array_position(caps,null) is not null or not (caps <@ array['sale_invoice','commission_invoice','support_document','credit_note','debit_note','support_adjustment']::text[]) then raise exception 'invalid provider capabilities' using errcode='22023';end if;
  code:=private.catalog_text(p->>'provider_code',40,true);title:=private.catalog_text(p->>'display_name',120,true);env:=p->>'environment';contract:=private.catalog_text(p->>'contract_reference',160,true);adapter:=private.catalog_text(p->>'adapter_key',64,true);
  if coalesce(p->>'timeout_seconds','')!~'^[0-9]{1,3}$' then raise exception 'invalid timeout' using errcode='22023';end if;
  timeout_value:=(p->>'timeout_seconds')::int;
  if act='provider.create' then
   if p ? 'id' or p ? 'revision' then raise exception 'invalid provider request' using errcode='22023';end if;
   insert into public.fiscal_provider_profiles(organization_id,provider_code,display_name,environment,capabilities,contract_reference,adapter_key,timeout_seconds,created_by)
   values(org,code,title,env,caps,contract,adapter,timeout_value,actor) returning * into profile;
  else
   if profile.status<>'draft' then raise exception 'only draft provider may be revised' using errcode='22023';end if;
   update public.fiscal_provider_profiles set provider_code=code,display_name=title,environment=env,capabilities=caps,contract_reference=contract,adapter_key=adapter,timeout_seconds=timeout_value,created_by=actor,revision=revision+1,updated_at=clock_timestamp() where organization_id=org and id=profile.id returning * into profile;
  end if;
 elsif act='provider.review' then
  if (p-array['id','revision','decision','reason'])<>'{}'::jsonb or profile.status<>'draft' or coalesce(p->>'decision','') not in ('reviewed','rejected') then raise exception 'invalid provider review' using errcode='22023';end if;
  if profile.created_by=actor then raise exception 'independent provider review required' using errcode='42501';end if;
  note:=private.catalog_text(p->>'reason',500,true);if length(note)<10 then raise exception 'review reason required' using errcode='22023';end if;
  update public.fiscal_provider_profiles set status=p->>'decision',reviewed_by=actor,reviewed_at=clock_timestamp(),review_note=note,revision=revision+1,updated_at=clock_timestamp() where organization_id=org and id=profile.id returning * into profile;
 else
  if (p-array['id','revision','reason'])<>'{}'::jsonb or profile.status not in ('draft','reviewed') then raise exception 'invalid provider retirement' using errcode='22023';end if;
  note:=private.catalog_text(p->>'reason',500,true);if length(note)<10 then raise exception 'retirement reason required' using errcode='22023';end if;
  update public.fiscal_provider_profiles set status='retired',retired_by=actor,retired_at=clock_timestamp(),retirement_reason=note,revision=revision+1,updated_at=clock_timestamp() where organization_id=org and id=profile.id returning * into profile;
 end if;
 result:=jsonb_build_object('id',profile.id,'status',profile.status,'revision',profile.revision);
 insert into private.command_requests(organization_id,request_id,actor_id,action,payload,result) values(org,req,actor,act,p,result);
 return result;
end $$;
revoke all on function private.fiscal_provider_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function private.fiscal_provider_command(uuid,uuid,text,jsonb) to authenticated;
create function public.fiscal_provider_command(org uuid,req uuid,act text,p jsonb) returns jsonb language sql security invoker set search_path='' as $$select private.fiscal_provider_command(org,req,act,p)$$;
revoke all on function public.fiscal_provider_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.fiscal_provider_command(uuid,uuid,text,jsonb) to authenticated;
