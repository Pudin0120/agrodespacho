create table public.factus_sandbox_checks(
 id uuid primary key default gen_random_uuid(),organization_id uuid not null,provider_id uuid not null,provider_revision integer not null,
 requested_by uuid not null references auth.users(id),requested_at timestamptz not null default clock_timestamp(),
 state text not null default 'running' check(state in ('running','reachable','authentication_failed','rate_limited','remote_unavailable','contract_mismatch','uncertain')),
 finished_at timestamptz,http_status integer check(http_status between 100 and 599),range_count integer check(range_count between 0 and 500),eligible_count integer check(eligible_count between 0 and 500),
 response_sha256 text check(response_sha256~'^[0-9a-f]{64}$'),
 unique(organization_id,id),foreign key(organization_id,provider_id) references public.fiscal_provider_profiles(organization_id,id),
 check((state='running')=(finished_at is null)),check(state<>'reachable' or (http_status=200 and range_count is not null and eligible_count is not null and response_sha256 is not null)),check(eligible_count<=range_count)
);
create index factus_checks_provider_idx on public.factus_sandbox_checks(organization_id,provider_id,requested_at desc);
create index factus_checks_actor_idx on public.factus_sandbox_checks(requested_by);
alter table public.factus_sandbox_checks enable row level security;
revoke all on public.factus_sandbox_checks from public,anon,authenticated;
grant select on public.factus_sandbox_checks to authenticated;
create policy factus_checks_read on public.factus_sandbox_checks for select to authenticated using(private.has_role(organization_id,array['owner','admin','accountant']));
create trigger factus_checks_audit after insert or update on public.factus_sandbox_checks for each row execute function private.audit_change();
create function private.factus_check_claim(org uuid,provider uuid,expected_revision integer) returns uuid language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();rid uuid;
begin
 if actor is null or not private.has_role(org,array['owner','admin']) then raise exception 'not authorized' using errcode='42501';end if;
 perform 1 from public.organizations where id=org for update;
 if not private.has_role(org,array['owner','admin']) then raise exception 'not authorized' using errcode='42501';end if;
 if not exists(select 1 from public.fiscal_provider_profiles p where p.organization_id=org and p.id=provider and p.revision=expected_revision and p.status='reviewed' and p.environment='sandbox' and p.adapter_key='factus-sandbox-v2') then raise exception 'factus sandbox profile unavailable' using errcode='22023';end if;
 if exists(select 1 from public.factus_sandbox_checks where organization_id=org and requested_at>clock_timestamp()-interval '60 seconds') then raise exception 'factus check cooldown' using errcode='22023';end if;
 update public.factus_sandbox_checks set state='uncertain',finished_at=clock_timestamp() where organization_id=org and state='running' and requested_at<clock_timestamp()-interval '2 minutes';
 if exists(select 1 from public.factus_sandbox_checks where organization_id=org and state='running') then raise exception 'factus check already running' using errcode='22023';end if;
 insert into public.factus_sandbox_checks(organization_id,provider_id,provider_revision,requested_by) values(org,provider,expected_revision,actor) returning id into rid;
 return rid;
end $$;
revoke all on function private.factus_check_claim(uuid,uuid,integer) from public,anon,authenticated;
grant execute on function private.factus_check_claim(uuid,uuid,integer) to authenticated;
create function public.factus_check_claim(org uuid,provider uuid,expected_revision integer) returns uuid language sql security invoker set search_path='' as $$select private.factus_check_claim(org,provider,expected_revision)$$;
revoke all on function public.factus_check_claim(uuid,uuid,integer) from public,anon,authenticated;
grant execute on function public.factus_check_claim(uuid,uuid,integer) to authenticated;
create function public.factus_check_finish(org uuid,check_id uuid,actor uuid,outcome text,status_code integer,ranges integer,eligible integer,digest_value text) returns void language plpgsql security invoker set search_path='' as $$
begin
 if current_user<>'service_role' then raise exception 'server verification required' using errcode='42501';end if;
 if outcome is null or outcome not in ('reachable','authentication_failed','rate_limited','remote_unavailable','contract_mismatch','uncertain') then raise exception 'invalid factus check result' using errcode='22023';end if;
 update public.factus_sandbox_checks set state=outcome,finished_at=clock_timestamp(),http_status=status_code,range_count=ranges,eligible_count=eligible,response_sha256=digest_value where organization_id=org and id=check_id and requested_by=actor and state='running' and requested_at>clock_timestamp()-interval '2 minutes';
 if not found then raise exception 'factus check expired or unavailable' using errcode='22023';end if;
end $$;
grant select,update on public.factus_sandbox_checks to service_role;
revoke all on function public.factus_check_finish(uuid,uuid,uuid,text,integer,integer,integer,text) from public,anon,authenticated;
grant execute on function public.factus_check_finish(uuid,uuid,uuid,text,integer,integer,integer,text) to service_role;
