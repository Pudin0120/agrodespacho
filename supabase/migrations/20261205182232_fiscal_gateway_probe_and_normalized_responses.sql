create table public.fiscal_gateway_probe_requests(
 id uuid primary key default gen_random_uuid(),
 organization_id uuid not null,
 provider_id uuid not null,
 provider_revision int not null check(provider_revision>0),
 requested_by uuid not null references auth.users(id),
 requested_at timestamptz not null default clock_timestamp(),
 foreign key(organization_id,provider_id) references public.fiscal_provider_profiles(organization_id,id)
);
create index fiscal_gateway_probe_org_time_idx on public.fiscal_gateway_probe_requests(organization_id,requested_at desc);
create index fiscal_gateway_probe_provider_idx on public.fiscal_gateway_probe_requests(organization_id,provider_id,requested_at desc);
create index fiscal_gateway_probe_actor_idx on public.fiscal_gateway_probe_requests(requested_by);
alter table public.fiscal_gateway_probe_requests enable row level security;
revoke all on public.fiscal_gateway_probe_requests from public,anon,authenticated;
grant select on public.fiscal_gateway_probe_requests to authenticated;
create policy fiscal_gateway_probe_read on public.fiscal_gateway_probe_requests for select to authenticated using(private.has_role(organization_id,array['owner','admin']));
create function private.fiscal_gateway_probe_claim(org uuid,provider uuid,expected_revision int) returns uuid
language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); rid uuid; stamp timestamptz;
begin
 if actor is null or not private.has_role(org,array['owner','admin']) then raise exception 'not authorized' using errcode='42501';end if;
 perform 1 from public.organizations where id=org for update;
 if not private.has_role(org,array['owner','admin']) then raise exception 'not authorized' using errcode='42501';end if;
 if not exists(select 1 from public.fiscal_provider_profiles p where p.organization_id=org and p.id=provider and p.revision=expected_revision and p.status='reviewed' and p.environment='sandbox' and p.adapter_key='gateway-contract-v1') then raise exception 'gateway profile unavailable' using errcode='22023';end if;
 stamp:=clock_timestamp();
 if exists(select 1 from public.fiscal_gateway_probe_requests r where r.organization_id=org and r.requested_at>stamp-interval '30 seconds') then raise exception 'gateway probe cooldown' using errcode='22023';end if;
 insert into public.fiscal_gateway_probe_requests(organization_id,provider_id,provider_revision,requested_by,requested_at) values(org,provider,expected_revision,actor,stamp) returning id into rid;
 return rid;
end $$;
revoke all on function private.fiscal_gateway_probe_claim(uuid,uuid,int) from public,anon,authenticated;
grant execute on function private.fiscal_gateway_probe_claim(uuid,uuid,int) to authenticated;
create function public.fiscal_gateway_probe_claim(org uuid,provider uuid,expected_revision int) returns uuid
language sql security invoker set search_path='' as $$select private.fiscal_gateway_probe_claim(org,provider,expected_revision)$$;
revoke all on function public.fiscal_gateway_probe_claim(uuid,uuid,int) from public,anon,authenticated;
grant execute on function public.fiscal_gateway_probe_claim(uuid,uuid,int) to authenticated;

create view public.fiscal_normalized_responses with(security_invoker=true) as
select e.organization_id,e.id as event_id,e.job_id,r.id as route_id,r.preflight_id,j.queue_id,d.internal_reference,d.document_kind,e.attempt_no,e.event_kind,
 'local-contract-v1'::text as adapter_key,'simulation'::text as provenance,
 case e.outcome when 'simulated_accepted' then 'accepted_simulated'
 when 'simulated_rejected' then 'rejected_simulated' when 'retry_wait' then 'transient_failure'
 when 'needs_reconciliation' then 'unknown' when 'exhausted' then 'retry_exhausted'
 when 'cancelled' then 'cancelled' else 'prepared' end as normalized_status,
 e.code as result_code,e.occurred_at,false as fiscal_validity,
 case when e.outcome='retry_wait' then true else false end as retry_possible,
 case when e.outcome='needs_reconciliation' then true else false end as reconciliation_required
from public.fiscal_simulation_events e join public.fiscal_simulation_jobs j on j.organization_id=e.organization_id and j.id=e.job_id
join public.document_dispatch_queue q on q.organization_id=j.organization_id and q.id=j.queue_id
join public.business_documents d on d.organization_id=q.organization_id and d.id=q.document_id
left join public.fiscal_adapter_routes r on r.organization_id=j.organization_id and r.simulation_id=j.id
where private.has_role(e.organization_id,array['owner','admin','accountant']);
revoke all on public.fiscal_normalized_responses from public,anon,authenticated;
grant select on public.fiscal_normalized_responses to authenticated;
