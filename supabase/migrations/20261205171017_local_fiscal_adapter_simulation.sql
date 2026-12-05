-- Local contract simulator only. No external endpoint, credentials, XML signature or fiscal identifiers.
create table public.fiscal_simulation_jobs(
 id uuid primary key default gen_random_uuid(),organization_id uuid not null,queue_id uuid not null,
 adapter text not null default 'local-contract-v1' check(adapter='local-contract-v1'),
 scenario text not null check(scenario in ('accept','reject','retry_then_accept','uncertain','retry_exhausted')),
 status text not null default 'ready' check(status in ('ready','retry_wait','needs_reconciliation','simulated_accepted','simulated_rejected','exhausted','cancelled')),
 payload_sha256 text not null check(payload_sha256~'^[a-f0-9]{64}$'),
 attempt_count integer not null default 0 check(attempt_count between 0 and 3),
 next_attempt_at timestamptz not null default clock_timestamp(),
 created_by uuid not null references auth.users(id),created_at timestamptz not null default clock_timestamp(),
 updated_at timestamptz not null default clock_timestamp(),
 unique(organization_id,id),unique(organization_id,queue_id),
 foreign key(organization_id,queue_id) references public.document_dispatch_queue(organization_id,id)
);
create table public.fiscal_simulation_events(
 id bigint generated always as identity primary key,organization_id uuid not null,job_id uuid not null,
 event_kind text not null check(event_kind in ('created','attempt','reconciled','cancelled')),
 attempt_no int not null check(attempt_no between 0 and 3),
 outcome text not null check(outcome in ('ready','simulated_accepted','simulated_rejected','retry_wait','needs_reconciliation','exhausted','cancelled')),
 code text not null check(code in ('LOCAL_CREATED','LOCAL_ACCEPT','LOCAL_REJECT','LOCAL_TRANSIENT','LOCAL_UNKNOWN','LOCAL_RETRY_LIMIT','LOCAL_RECONCILED_ACCEPT','LOCAL_RECONCILED_REJECT','LOCAL_CANCELLED')),
 actor_id uuid not null references auth.users(id),reason text check(length(reason) between 5 and 500),occurred_at timestamptz not null default clock_timestamp(),
 foreign key(organization_id,job_id) references public.fiscal_simulation_jobs(organization_id,id)
);
create unique index fiscal_simulation_attempt_unique on public.fiscal_simulation_events(organization_id,job_id,attempt_no) where event_kind='attempt';
create index fiscal_simulation_job_actor_idx on public.fiscal_simulation_jobs(created_by);
create index fiscal_simulation_event_actor_idx on public.fiscal_simulation_events(actor_id);
create index fiscal_simulation_event_job_idx on public.fiscal_simulation_events(organization_id,job_id,id);
alter table public.fiscal_simulation_jobs enable row level security;
alter table public.fiscal_simulation_events enable row level security;
revoke all on public.fiscal_simulation_jobs,public.fiscal_simulation_events from public,anon,authenticated;
grant select on public.fiscal_simulation_jobs,public.fiscal_simulation_events to authenticated;
create policy fiscal_simulation_read on public.fiscal_simulation_jobs for select to authenticated using(private.has_role(organization_id,array['owner','admin','accountant']));
create policy fiscal_simulation_event_read on public.fiscal_simulation_events for select to authenticated using(private.has_role(organization_id,array['owner','admin','accountant']));
create trigger fiscal_simulation_audit after insert or update on public.fiscal_simulation_jobs for each row execute function private.audit_change();
create function private.fiscal_simulation_command(org uuid,req uuid,act text,p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); prior private.command_requests%rowtype; j public.fiscal_simulation_jobs%rowtype; q public.document_dispatch_queue%rowtype; rid uuid; result jsonb; state text; event_code text; event_type text; note text; attempts int; next_at timestamptz; stamp timestamptz:=clock_timestamp();
begin
 if actor is null or not private.has_role(org,array['owner','admin','accountant']) then raise exception 'not authorized' using errcode='42501';end if;
 if req is null or act is null or act not in ('simulation.create','simulation.run','simulation.reconcile','simulation.cancel') or jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>4096 then raise exception 'invalid simulation request' using errcode='22023';end if;
 perform 1 from public.organizations where id=org for update;
 if not private.has_role(org,array['owner','admin','accountant']) then raise exception 'not authorized' using errcode='42501';end if;
 select * into prior from private.command_requests where organization_id=org and request_id=req;
 if found then
  if prior.actor_id<>actor or prior.action<>act or prior.payload<>p then raise exception 'idempotency key conflict' using errcode='23505';end if;
  return prior.result;
 end if;
 if act='simulation.create' then
  if (p-array['queue_id','scenario'])<>'{}'::jsonb or coalesce(p->>'scenario','') not in ('accept','reject','retry_then_accept','uncertain','retry_exhausted') then raise exception 'invalid simulation scenario' using errcode='22023';end if;
  select * into strict q from public.document_dispatch_queue where organization_id=org and id=(p->>'queue_id')::uuid and status='awaiting_adapter' and environment='sandbox';
  if q.payload->'not_a_fiscal_document' is distinct from 'true'::jsonb or q.payload->>'environment' is distinct from 'sandbox' or q.payload->>'schema_version' is distinct from '1' or encode(sha256(convert_to(q.payload::text,'UTF8')),'hex')<>q.payload_sha256 then raise exception 'invalid sandbox payload';end if;
  if jsonb_typeof(q.payload->'lines') is distinct from 'array' or jsonb_array_length(q.payload->'lines')=0 then raise exception 'invalid sandbox payload';end if;
  insert into public.fiscal_simulation_jobs(organization_id,queue_id,scenario,payload_sha256,created_by) values(org,q.id,p->>'scenario',q.payload_sha256,actor) returning * into j;
  rid:=j.id;state:='ready';event_code:='LOCAL_CREATED';event_type:='created';attempts:=0;next_at:=j.next_attempt_at;
 else
  rid:=(p->>'id')::uuid;
  select * into strict j from public.fiscal_simulation_jobs where organization_id=org and id=rid;
  select * into strict q from public.document_dispatch_queue where organization_id=org and id=j.queue_id;
  attempts:=j.attempt_count;next_at:=j.next_attempt_at;
  if act='simulation.run' then
   if (p-array['id'])<>'{}'::jsonb or q.status<>'awaiting_adapter' or q.environment<>'sandbox' or j.status not in ('ready','retry_wait') or attempts>=3 then raise exception 'simulation not runnable';end if;
   if j.status='retry_wait' and stamp<next_at then raise exception 'simulation retry not due';end if;
   if q.payload_sha256<>j.payload_sha256 or encode(sha256(convert_to(q.payload::text,'UTF8')),'hex')<>j.payload_sha256 then raise exception 'invalid sandbox payload';end if;
   attempts:=attempts+1;event_type:='attempt';
   if j.scenario='accept' or (j.scenario='retry_then_accept' and attempts>1) then state:='simulated_accepted';event_code:='LOCAL_ACCEPT';
   elsif j.scenario='reject' then state:='simulated_rejected';event_code:='LOCAL_REJECT';
   elsif j.scenario='uncertain' then state:='needs_reconciliation';event_code:='LOCAL_UNKNOWN';
   elsif attempts>=3 then state:='exhausted';event_code:='LOCAL_RETRY_LIMIT';
   else state:='retry_wait';event_code:='LOCAL_TRANSIENT';next_at:=stamp+make_interval(secs=>30*attempts);
   end if;
  elsif act='simulation.reconcile' then
   if (p-array['id','decision','reason'])<>'{}'::jsonb or j.status<>'needs_reconciliation' or q.status<>'awaiting_adapter' or q.environment<>'sandbox' or coalesce(p->>'decision','') not in ('accept','reject') then raise exception 'simulation not reconcilable';end if;
   if exists(select 1 from public.fiscal_simulation_events e where e.organization_id=org and e.job_id=j.id and e.event_kind='attempt' and e.actor_id=actor) then raise exception 'independent simulation reconciliation required' using errcode='42501';end if;
   note:=private.catalog_text(p->>'reason',500,true);if length(note)<5 then raise exception 'review reason required' using errcode='22023';end if;
   event_type:='reconciled';state:=case when p->>'decision'='accept' then 'simulated_accepted' else 'simulated_rejected' end;event_code:=case when p->>'decision'='accept' then 'LOCAL_RECONCILED_ACCEPT' else 'LOCAL_RECONCILED_REJECT' end;
  else
   if (p-array['id','reason'])<>'{}'::jsonb or j.status not in ('ready','retry_wait') then raise exception 'simulation not cancellable';end if;
   note:=private.catalog_text(p->>'reason',500,true);if length(note)<5 then raise exception 'review reason required' using errcode='22023';end if;
   event_type:='cancelled';state:='cancelled';event_code:='LOCAL_CANCELLED';
  end if;
  update public.fiscal_simulation_jobs set status=state,attempt_count=attempts,next_attempt_at=next_at,updated_at=stamp where organization_id=org and id=rid;
 end if;
 insert into public.fiscal_simulation_events(organization_id,job_id,event_kind,attempt_no,outcome,code,actor_id,reason) values(org,rid,event_type,attempts,state,event_code,actor,note);
 result:=jsonb_build_object('id',rid,'status',state,'attempt_count',attempts);
 insert into private.command_requests(organization_id,request_id,actor_id,action,payload,result) values(org,req,actor,act,p,result);
 return result;
end $$;
revoke all on function private.fiscal_simulation_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function private.fiscal_simulation_command(uuid,uuid,text,jsonb) to authenticated;
create function public.fiscal_simulation_command(org uuid,req uuid,act text,p jsonb) returns jsonb language sql security invoker set search_path='' as $$select private.fiscal_simulation_command(org,req,act,p)$$;
revoke all on function public.fiscal_simulation_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.fiscal_simulation_command(uuid,uuid,text,jsonb) to authenticated;
create view public.fiscal_simulation_status with(security_invoker=true) as
select j.*,q.status as source_status,d.internal_reference,d.document_kind,
 case when q.status<>'awaiting_adapter' and j.status in ('ready','retry_wait','needs_reconciliation') then 'source_cancelled' else j.status end effective_status
 from public.fiscal_simulation_jobs j join public.document_dispatch_queue q on q.organization_id=j.organization_id and q.id=j.queue_id
 join public.business_documents d on d.organization_id=q.organization_id and d.id=q.document_id;
revoke all on public.fiscal_simulation_status from public,anon,authenticated;
grant select on public.fiscal_simulation_status to authenticated;
