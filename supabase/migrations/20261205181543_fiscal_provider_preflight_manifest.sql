create table public.fiscal_preflight_jobs(
 id uuid primary key default gen_random_uuid(),organization_id uuid not null,
 queue_id uuid not null,provider_id uuid not null,provider_revision integer not null check(provider_revision>0),
 payload_sha256 text not null check(payload_sha256~'^[a-f0-9]{64}$'),
 profile_snapshot jsonb not null check(jsonb_typeof(profile_snapshot)='object'),
 manifest jsonb not null check(jsonb_typeof(manifest)='object'),
 manifest_sha256 text not null check(manifest_sha256~'^[a-f0-9]{64}$'),
 status text not null default 'prepared' check(status in ('prepared','reviewed','rejected','cancelled')),
 revision integer not null default 1 check(revision>0),
 created_by uuid not null references auth.users(id),created_at timestamptz not null default clock_timestamp(),
 decided_by uuid references auth.users(id),decided_at timestamptz,decision_reason text,
 foreign key(organization_id,queue_id) references public.document_dispatch_queue(organization_id,id),
 foreign key(organization_id,provider_id) references public.fiscal_provider_profiles(organization_id,id),
 unique(organization_id,id),
 check((status='prepared' and decided_by is null and decided_at is null and decision_reason is null) or (status<>'prepared' and decided_by is not null and decided_at is not null and length(decision_reason) between 10 and 500))
);
create unique index fiscal_preflight_active_queue on public.fiscal_preflight_jobs(organization_id,queue_id) where status in ('prepared','reviewed');
create index fiscal_preflight_provider_idx on public.fiscal_preflight_jobs(organization_id,provider_id);
create index fiscal_preflight_creator_idx on public.fiscal_preflight_jobs(created_by);
create index fiscal_preflight_decider_idx on public.fiscal_preflight_jobs(decided_by);
alter table public.fiscal_preflight_jobs enable row level security;
revoke all on public.fiscal_preflight_jobs from public,anon,authenticated;
grant select on public.fiscal_preflight_jobs to authenticated;
create policy fiscal_preflight_read on public.fiscal_preflight_jobs for select to authenticated using(private.has_role(organization_id,array['owner','admin','accountant']));
create trigger fiscal_preflight_audit after insert or update on public.fiscal_preflight_jobs for each row execute function private.audit_change();

create function private.fiscal_preflight_manifest(org uuid,queue_id_arg uuid,provider_id_arg uuid) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare q public.document_dispatch_queue%rowtype; d public.business_documents%rowtype; v public.fiscal_provider_profiles%rowtype; lines jsonb; doc jsonb; line_count int; base numeric; expected_lines jsonb; snapshot jsonb;
begin
 select * into strict q from public.document_dispatch_queue where organization_id=org and id=queue_id_arg and status='awaiting_adapter' and environment='sandbox';
 select * into strict d from public.business_documents where organization_id=org and id=q.document_id and status='prepared';
 select * into strict v from public.fiscal_provider_profiles where organization_id=org and id=provider_id_arg and status='reviewed' and environment='sandbox';
 if not (d.document_kind=any(v.capabilities)) then raise exception 'provider capability mismatch' using errcode='22023';end if;
 if q.payload->'not_a_fiscal_document' is distinct from 'true'::jsonb or q.payload->>'environment' is distinct from 'sandbox' or q.payload->>'schema_version' is distinct from '1' or encode(sha256(convert_to(q.payload::text,'UTF8')),'hex')<>q.payload_sha256 then raise exception 'invalid sandbox payload' using errcode='22023';end if;
 doc:=q.payload->'document';lines:=q.payload->'lines';
 if jsonb_typeof(doc) is distinct from 'object' or doc is distinct from (to_jsonb(d)-'created_by'-'reviewed_by') or jsonb_typeof(lines) is distinct from 'array' then raise exception 'document snapshot mismatch' using errcode='22023';end if;
 select count(*),coalesce(sum(l.base_amount),0),jsonb_agg(to_jsonb(l) order by l.line_no) into line_count,base,expected_lines from public.document_lines l where l.organization_id=org and l.document_id=d.id;
 if line_count=0 or line_count>1000 or lines is distinct from expected_lines or base<>d.base_amount then raise exception 'document line total mismatch' using errcode='22023';end if;
 if nullif(btrim(d.internal_reference),'') is null or d.currency_code<>'COP' or d.base_amount<=0 then raise exception 'document preflight incomplete' using errcode='22023';end if;
 snapshot:=jsonb_build_object('provider_id',v.id,'provider_code',v.provider_code,'revision',v.revision,'environment',v.environment,'adapter_key',v.adapter_key,'timeout_seconds',v.timeout_seconds,'capabilities',v.capabilities);
 return jsonb_build_object('contract_version',1,'purpose','internal_preflight_only','external_transmission_allowed',false,'organization_id',org,'queue_id',q.id,'document_id',d.id,'document_kind',d.document_kind,'internal_reference',d.internal_reference,'payload_sha256',q.payload_sha256,'line_count',line_count,'base_amount',base::text,'currency','COP','provider',snapshot);
end $$;
revoke all on function private.fiscal_preflight_manifest(uuid,uuid,uuid) from public,anon,authenticated;

create function private.fiscal_preflight_command(org uuid,req uuid,act text,p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); prior private.command_requests%rowtype; j public.fiscal_preflight_jobs%rowtype; m jsonb; result jsonb; note text; expected int; decision text;
begin
 if actor is null or not private.has_role(org,array['owner','admin','accountant']) then raise exception 'not authorized' using errcode='42501';end if;
 if req is null or act is null or act not in ('preflight.create','preflight.decide','preflight.cancel') or jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>4096 then raise exception 'invalid preflight request' using errcode='22023';end if;
 perform 1 from public.organizations where id=org for update;
 if not private.has_role(org,array['owner','admin','accountant']) then raise exception 'not authorized' using errcode='42501';end if;
 select * into prior from private.command_requests where organization_id=org and request_id=req;
 if found then
  if prior.actor_id<>actor or prior.action<>act or prior.payload<>p then raise exception 'idempotency key conflict' using errcode='23505';end if;
  return prior.result;
 end if;
 if act='preflight.create' then
  if (p-array['queue_id','provider_id'])<>'{}'::jsonb then raise exception 'invalid preflight request' using errcode='22023';end if;
  m:=private.fiscal_preflight_manifest(org,(p->>'queue_id')::uuid,(p->>'provider_id')::uuid);
  insert into public.fiscal_preflight_jobs(organization_id,queue_id,provider_id,provider_revision,payload_sha256,profile_snapshot,manifest,manifest_sha256,created_by)
  values(org,(p->>'queue_id')::uuid,(p->>'provider_id')::uuid,(m->'provider'->>'revision')::int,m->>'payload_sha256',m->'provider',m,encode(sha256(convert_to(m::text,'UTF8')),'hex'),actor) returning * into j;
 else
  if coalesce(p->>'revision','')!~'^[1-9][0-9]{0,8}$' then raise exception 'invalid preflight revision' using errcode='22023';end if;
  expected:=(p->>'revision')::int;
  select * into strict j from public.fiscal_preflight_jobs where organization_id=org and id=(p->>'id')::uuid for update;
  if j.revision<>expected then raise exception 'preflight revision changed' using errcode='22023';end if;
  note:=private.catalog_text(p->>'reason',500,true);if length(note)<10 then raise exception 'preflight reason required' using errcode='22023';end if;
  if act='preflight.decide' then
   if (p-array['id','revision','decision','reason'])<>'{}'::jsonb or j.status<>'prepared' or coalesce(p->>'decision','') not in ('reviewed','rejected') then raise exception 'invalid preflight decision' using errcode='22023';end if;
   if j.created_by=actor then raise exception 'independent preflight review required' using errcode='42501';end if;
   decision:=p->>'decision';
   if decision='reviewed' then
    m:=private.fiscal_preflight_manifest(org,j.queue_id,j.provider_id);
    if m is distinct from j.manifest or encode(sha256(convert_to(j.manifest::text,'UTF8')),'hex')<>j.manifest_sha256 then raise exception 'preflight snapshot changed' using errcode='22023';end if;
   end if;
  else
   if (p-array['id','revision','reason'])<>'{}'::jsonb or j.status not in ('prepared','reviewed') then raise exception 'invalid preflight cancellation' using errcode='22023';end if;
   decision:='cancelled';
  end if;
  update public.fiscal_preflight_jobs set status=decision,revision=revision+1,decided_by=actor,decided_at=clock_timestamp(),decision_reason=note where organization_id=org and id=j.id returning * into j;
 end if;
 result:=jsonb_build_object('id',j.id,'status',j.status,'revision',j.revision);
 insert into private.command_requests(organization_id,request_id,actor_id,action,payload,result) values(org,req,actor,act,p,result);
 return result;
end $$;
revoke all on function private.fiscal_preflight_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function private.fiscal_preflight_command(uuid,uuid,text,jsonb) to authenticated;
create function public.fiscal_preflight_command(org uuid,req uuid,act text,p jsonb) returns jsonb language sql security invoker set search_path='' as $$select private.fiscal_preflight_command(org,req,act,p)$$;
revoke all on function public.fiscal_preflight_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.fiscal_preflight_command(uuid,uuid,text,jsonb) to authenticated;
create view public.fiscal_preflight_status with(security_invoker=true) as
select j.*,d.internal_reference,d.document_kind,
case when j.status in ('prepared','reviewed') and (q.status<>'awaiting_adapter' or v.status<>'reviewed' or v.revision<>j.provider_revision or q.payload_sha256<>j.payload_sha256) then 'invalidated' else j.status end as effective_status
from public.fiscal_preflight_jobs j join public.document_dispatch_queue q on q.organization_id=j.organization_id and q.id=j.queue_id
join public.business_documents d on d.organization_id=q.organization_id and d.id=q.document_id
join public.fiscal_provider_profiles v on v.organization_id=j.organization_id and v.id=j.provider_id;
revoke all on public.fiscal_preflight_status from public,anon,authenticated;
grant select on public.fiscal_preflight_status to authenticated;
