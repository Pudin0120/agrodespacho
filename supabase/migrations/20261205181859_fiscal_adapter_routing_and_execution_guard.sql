create table public.fiscal_adapter_routes(
 id uuid primary key default gen_random_uuid(),
 organization_id uuid not null references public.organizations(id),
 preflight_id uuid not null,
 simulation_id uuid not null,
 manifest_sha256 text not null check(manifest_sha256~'^[a-f0-9]{64}$'),
 adapter_key text not null check(adapter_key='local-contract-v1'),
 created_by uuid not null references auth.users(id),
 created_at timestamptz not null default clock_timestamp(),
 foreign key(organization_id,preflight_id) references public.fiscal_preflight_jobs(organization_id,id),
 foreign key(organization_id,simulation_id) references public.fiscal_simulation_jobs(organization_id,id),
 unique(organization_id,preflight_id),unique(organization_id,simulation_id)
);
create index fiscal_adapter_routes_actor_idx on public.fiscal_adapter_routes(created_by);
alter table public.fiscal_adapter_routes enable row level security;
revoke all on public.fiscal_adapter_routes from public,anon,authenticated;
grant select on public.fiscal_adapter_routes to authenticated;
create policy fiscal_adapter_route_read on public.fiscal_adapter_routes for select to authenticated using(private.has_role(organization_id,array['owner','admin','accountant']));
create trigger fiscal_adapter_route_audit after insert on public.fiscal_adapter_routes for each row execute function private.audit_change();

create function private.fiscal_adapter_route_command(org uuid,req uuid,act text,p jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); prior private.command_requests%rowtype; j public.fiscal_preflight_jobs%rowtype; m jsonb; s jsonb; r public.fiscal_adapter_routes%rowtype; result jsonb;
begin
 if actor is null or not private.has_role(org,array['owner','admin','accountant']) then raise exception 'not authorized' using errcode='42501';end if;
 if req is null or act is distinct from 'adapter.route' or jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>4096 or (p-array['id','revision','scenario'])<>'{}'::jsonb or coalesce(p->>'revision','')!~'^[1-9][0-9]{0,8}$' or coalesce(p->>'scenario','') not in ('accept','reject','retry_then_accept','uncertain','retry_exhausted') then raise exception 'invalid adapter route' using errcode='22023';end if;
 perform 1 from public.organizations where id=org for update;
 if not private.has_role(org,array['owner','admin','accountant']) then raise exception 'not authorized' using errcode='42501';end if;
 select * into prior from private.command_requests where organization_id=org and request_id=req;
 if found then
  if prior.actor_id<>actor or prior.action<>act or prior.payload<>p then raise exception 'idempotency key conflict' using errcode='23505';end if;
  return prior.result;
 end if;
 select * into strict j from public.fiscal_preflight_jobs where organization_id=org and id=(p->>'id')::uuid for update;
 if j.status<>'reviewed' or j.revision<>(p->>'revision')::int then raise exception 'reviewed manifest required' using errcode='22023';end if;
 if j.profile_snapshot->>'adapter_key' is distinct from 'local-contract-v1' then raise exception 'adapter not installed' using errcode='22023';end if;
 m:=private.fiscal_preflight_manifest(org,j.queue_id,j.provider_id);
 if m is distinct from j.manifest or encode(sha256(convert_to(m::text,'UTF8')),'hex')<>j.manifest_sha256 then raise exception 'preflight snapshot changed' using errcode='22023';end if;
 if exists(select 1 from public.fiscal_simulation_jobs x where x.organization_id=org and x.queue_id=j.queue_id) then raise exception 'queue already has simulation' using errcode='23505';end if;
 s:=private.fiscal_simulation_command(org,gen_random_uuid(),'simulation.create',jsonb_build_object('queue_id',j.queue_id,'scenario',p->>'scenario'));
 insert into public.fiscal_adapter_routes(organization_id,preflight_id,simulation_id,manifest_sha256,adapter_key,created_by)
 values(org,j.id,(s->>'id')::uuid,j.manifest_sha256,'local-contract-v1',actor) returning * into r;
 result:=jsonb_build_object('id',r.id,'simulation_id',r.simulation_id);
 insert into private.command_requests(organization_id,request_id,actor_id,action,payload,result) values(org,req,actor,act,p,result);
 return result;
end $$;
revoke all on function private.fiscal_adapter_route_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function private.fiscal_adapter_route_command(uuid,uuid,text,jsonb) to authenticated;
create function public.fiscal_adapter_route_command(org uuid,req uuid,act text,p jsonb) returns jsonb language sql security invoker set search_path='' as $$select private.fiscal_adapter_route_command(org,req,act,p)$$;
revoke all on function public.fiscal_adapter_route_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.fiscal_adapter_route_command(uuid,uuid,text,jsonb) to authenticated;

create function private.fiscal_routed_simulation_guard() returns trigger language plpgsql security invoker set search_path='' as $$
declare j public.fiscal_preflight_jobs%rowtype; m jsonb; r public.fiscal_adapter_routes%rowtype;
begin
 if new.status='cancelled' then return new;end if;
 select * into r from public.fiscal_adapter_routes where organization_id=old.organization_id and simulation_id=old.id;
 if not found then return new;end if;
 select * into strict j from public.fiscal_preflight_jobs where organization_id=r.organization_id and id=r.preflight_id;
 if j.status<>'reviewed' or j.manifest_sha256<>r.manifest_sha256 then raise exception 'adapter route invalidated' using errcode='22023';end if;
 m:=private.fiscal_preflight_manifest(j.organization_id,j.queue_id,j.provider_id);
 if m is distinct from j.manifest or encode(sha256(convert_to(m::text,'UTF8')),'hex')<>r.manifest_sha256 then raise exception 'adapter route invalidated' using errcode='22023';end if;
 return new;
end $$;
revoke all on function private.fiscal_routed_simulation_guard() from public,anon,authenticated;
create trigger fiscal_routed_simulation_guard before update on public.fiscal_simulation_jobs for each row execute function private.fiscal_routed_simulation_guard();

create view public.fiscal_adapter_route_status with(security_invoker=true) as
select r.*,j.queue_id,j.internal_reference,j.document_kind,j.effective_status as manifest_status,s.status as simulation_status,s.attempt_count,
case when j.effective_status<>'reviewed' then 'invalidated' else s.status end as effective_status
from public.fiscal_adapter_routes r join public.fiscal_preflight_status j on j.organization_id=r.organization_id and j.id=r.preflight_id
join public.fiscal_simulation_jobs s on s.organization_id=r.organization_id and s.id=r.simulation_id;
revoke all on public.fiscal_adapter_route_status from public,anon,authenticated;
grant select on public.fiscal_adapter_route_status to authenticated;

create or replace view public.fiscal_simulation_status with(security_invoker=true) as
select j.*,q.status as source_status,d.internal_reference,d.document_kind,
case when q.status<>'awaiting_adapter' and j.status in ('ready','retry_wait','needs_reconciliation') then 'source_cancelled'
 when r.effective_status='invalidated' and j.status in ('ready','retry_wait','needs_reconciliation') then 'route_invalidated'
 else j.status end effective_status
from public.fiscal_simulation_jobs j join public.document_dispatch_queue q on q.organization_id=j.organization_id and q.id=j.queue_id
join public.business_documents d on d.organization_id=q.organization_id and d.id=q.document_id
left join public.fiscal_adapter_route_status r on r.organization_id=j.organization_id and r.simulation_id=j.id;
create or replace view public.fiscal_simulation_worklist with(security_invoker=true) as
select q.organization_id,q.id as queue_id,q.document_id,d.internal_reference,d.document_kind,q.created_at,
 j.id as job_id,j.scenario,j.attempt_count,j.next_attempt_at,
 case when q.status<>'awaiting_adapter' then 'source_cancelled'
 when j.id is null then 'not_started'
 when j.effective_status='route_invalidated' then 'route_invalidated'
 when j.status='retry_wait' and j.next_attempt_at<=statement_timestamp() then 'retry_due'
 else j.status end as work_status,
 case when q.status<>'awaiting_adapter' then 90
 when j.effective_status='route_invalidated' then 15
 when j.status='needs_reconciliation' then 10
 when j.status='retry_wait' and j.next_attempt_at<=statement_timestamp() then 20
 when j.status='ready' then 30
 when j.id is null then 40
 when j.status in ('simulated_rejected','exhausted') then 50
 when j.status='retry_wait' then 60 else 90 end as priority
from public.document_dispatch_queue q join public.business_documents d on d.organization_id=q.organization_id and d.id=q.document_id
left join public.fiscal_simulation_status j on j.organization_id=q.organization_id and j.queue_id=q.id
where q.environment='sandbox' and private.has_role(q.organization_id,array['owner','admin','accountant']);
