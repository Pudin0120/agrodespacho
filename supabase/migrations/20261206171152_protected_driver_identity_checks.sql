create table public.driver_document_checks(
 id uuid primary key default gen_random_uuid(),organization_id uuid not null,evidence_id uuid not null,driver_id uuid not null,
 category text not null check(category in ('driver_identity','driver_license')),
 party_revision bigint not null,driver_revision bigint not null,
 status text not null default 'queued' check(status in ('queued','running','review','approved','rejected','failed','cancelled')),
 created_by uuid not null references auth.users(id),created_at timestamptz not null default clock_timestamp(),
 worker_id uuid references auth.users(id),lease_token uuid,lease_until timestamptz,started_at timestamptz,
 classification text check(classification in ('identity','license','uncertain','conflict')),
 number_match text check(number_match in ('match','mismatch','uncertain')),
 category_match text check(category_match in ('match','mismatch','uncertain','not_applicable')),
 expiry_match text check(expiry_match in ('match','mismatch','uncertain','not_applicable')),
 processed_at timestamptz,failure_code text check(failure_code in ('missing_file','integrity','unsupported','timeout','engine','empty','limits','worker_interrupted','source_changed')),
 reviewed_by uuid references auth.users(id),reviewed_at timestamptz,
 unique(organization_id,id),
 foreign key(organization_id,evidence_id) references public.evidence_files(organization_id,id),
 foreign key(organization_id,driver_id) references public.parties(organization_id,id),
 check((status='running')=(lease_token is not null and lease_until is not null)),
 check(status<>'running' or worker_id is not null),
 check((status in ('review','approved','rejected'))=(processed_at is not null and classification is not null and number_match is not null and category_match is not null and expiry_match is not null)),
 check((status in ('approved','rejected'))=(reviewed_by is not null and reviewed_at is not null)),
 check(reviewed_by is null or (reviewed_by<>created_by and reviewed_by<>worker_id))
);
create unique index driver_document_one_pending on public.driver_document_checks(organization_id,evidence_id) where status in ('queued','running','review');
create index driver_document_claim_idx on public.driver_document_checks(organization_id,status,created_at,id);
create index driver_document_evidence_idx on public.driver_document_checks(organization_id,evidence_id);
create index driver_document_driver_idx on public.driver_document_checks(organization_id,driver_id);
create index driver_document_creator_idx on public.driver_document_checks(created_by);
create index driver_document_worker_idx on public.driver_document_checks(worker_id);
create index driver_document_reviewer_idx on public.driver_document_checks(reviewed_by);
alter table public.driver_document_checks enable row level security;
revoke all on public.driver_document_checks from public,anon,authenticated;
grant select(id,organization_id,evidence_id,driver_id,category,party_revision,driver_revision,status,created_by,created_at,worker_id,lease_until,started_at,classification,number_match,category_match,expiry_match,processed_at,failure_code,reviewed_by,reviewed_at) on public.driver_document_checks to authenticated;
create policy driver_document_check_read on public.driver_document_checks for select to authenticated using(private.has_role(organization_id,array['owner','admin']));
create trigger driver_document_check_audit after insert or update on public.driver_document_checks for each row execute function private.audit_change();
create function private.driver_document_current(org uuid,proof uuid,driver uuid,party_rev bigint,driver_rev bigint) returns boolean language sql stable security invoker set search_path='' as $$
 select exists(select 1 from public.evidence_current e join public.parties p on p.organization_id=e.organization_id and p.id=e.driver_id join public.driver_profiles d on d.organization_id=p.organization_id and d.party_id=p.id where e.organization_id=org and e.id=proof and e.driver_id=driver and e.category in ('driver_identity','driver_license') and p.active and d.active and p.revision=party_rev and d.revision=driver_rev)
$$;
revoke all on function private.driver_document_current(uuid,uuid,uuid,bigint,bigint) from public,anon,authenticated;
grant execute on function private.driver_document_current(uuid,uuid,uuid,bigint,bigint) to authenticated;

create function private.driver_document_command(org uuid,req uuid,act text,p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();prior private.command_requests%rowtype;j public.driver_document_checks%rowtype;e public.evidence_files%rowtype;
 a public.parties%rowtype;d public.driver_profiles%rowtype;rid uuid;answer jsonb;stored jsonb;digest_value jsonb;outcome text;field_name text;
begin
 if actor is null or not private.has_role(org,array['owner','admin']) then raise exception 'not authorized' using errcode='42501';end if;
 if req is null or coalesce(act,'') not in ('identity.enqueue','identity.claim','identity.complete','identity.fail','identity.review','identity.cancel') or jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>2048 then raise exception 'invalid identity command' using errcode='22023';end if;
 perform 1 from public.organizations where id=org for update;
 if not private.has_role(org,array['owner','admin']) then raise exception 'not authorized' using errcode='42501';end if;
 -- Store only enumerated outcomes and request IDs. Never persist expected identity numbers in receipts.
 digest_value:=p;
 select * into prior from private.command_requests where organization_id=org and request_id=req;
 if found then
  if prior.actor_id<>actor or prior.action<>act or prior.payload<>digest_value then raise exception 'idempotency key conflict' using errcode='23505';end if;
  if act<>'identity.claim' then return prior.result;end if;
  select * into strict j from public.driver_document_checks where organization_id=org and id=(prior.result->>'id')::uuid;
  if j.status<>'running' or j.worker_id<>actor or j.lease_until<=clock_timestamp() or j.lease_token is distinct from (prior.result->>'lease_token')::uuid or not private.driver_document_current(org,j.evidence_id,j.driver_id,j.party_revision,j.driver_revision) then raise exception 'invalid or expired identity lease' using errcode='42501';end if;
 else
  if act='identity.enqueue' then
   if (p-array['evidence_id','authorized'])<>'{}'::jsonb or p->'authorized' is distinct from 'true'::jsonb then raise exception 'identity authorization required' using errcode='22023';end if;
   select ef.* into strict e from public.evidence_files ef where ef.organization_id=org and ef.id=(p->>'evidence_id')::uuid and ef.category in ('driver_identity','driver_license') and ef.status='approved' and ef.verified_at is not null and exists(select 1 from public.evidence_current c where c.organization_id=org and c.id=ef.id);
   select * into strict a from public.parties where organization_id=org and id=e.driver_id and active;
   select * into strict d from public.driver_profiles where organization_id=org and party_id=e.driver_id and active;
   if a.document_number is null or a.person_type<>'natural' then raise exception 'driver identity reference incomplete' using errcode='22023';end if;
   if e.category='driver_license' and (d.license_category is null or d.license_expires_on is null) then raise exception 'driver license reference incomplete' using errcode='22023';end if;
   if (select count(*) from public.driver_document_checks where organization_id=org and status in ('queued','running','review'))>=50 then raise exception 'identity queue limit reached' using errcode='22023';end if;
   if exists(select 1 from public.driver_document_checks x where x.organization_id=org and x.evidence_id=e.id and (x.status in ('queued','running','review') or x.status='approved' and x.party_revision=a.revision and x.driver_revision=d.revision)) then raise exception 'identity check already exists' using errcode='22023';end if;
   insert into public.driver_document_checks(organization_id,evidence_id,driver_id,category,party_revision,driver_revision,created_by) values(org,e.id,e.driver_id,e.category,a.revision,d.revision,actor) returning id into rid;
   answer:=jsonb_build_object('id',rid,'status','queued');
  elsif act='identity.claim' then
   if p<>'{}'::jsonb then raise exception 'invalid identity command' using errcode='22023';end if;
   update public.driver_document_checks x set status='failed',failure_code=case when x.status='running' and x.lease_until<=clock_timestamp() then 'worker_interrupted' else 'source_changed' end,lease_token=null,lease_until=null where x.organization_id=org and ((x.status='running' and x.lease_until<=clock_timestamp()) or (x.status='queued' and not private.driver_document_current(org,x.evidence_id,x.driver_id,x.party_revision,x.driver_revision)));
   select * into j from public.driver_document_checks x where x.organization_id=org and x.status='queued' order by x.created_at,x.id limit 1 for update skip locked;
   if not found then return jsonb_build_object('status','empty');end if;
   update public.driver_document_checks set status='running',worker_id=actor,started_at=clock_timestamp(),lease_token=gen_random_uuid(),lease_until=clock_timestamp()+interval '10 minutes' where id=j.id returning * into j;
   answer:=jsonb_build_object('id',j.id,'status','running','lease_token',j.lease_token);
  else
   select * into strict j from public.driver_document_checks where organization_id=org and id=(p->>'id')::uuid for update;
   rid:=j.id;
   if act in ('identity.complete','identity.fail') then
    if j.status<>'running' or j.worker_id<>actor or j.lease_until<=clock_timestamp() or j.lease_token is distinct from (p->>'lease_token')::uuid then raise exception 'invalid or expired identity lease' using errcode='42501';end if;
    if act='identity.complete' then
     if (p-array['id','lease_token','sha256','classification','number_match','category_match','expiry_match'])<>'{}'::jsonb or coalesce(p->>'classification','') not in ('identity','license','uncertain','conflict') or coalesce(p->>'number_match','') not in ('match','mismatch','uncertain') or coalesce(p->>'category_match','') not in ('match','mismatch','uncertain','not_applicable') or coalesce(p->>'expiry_match','') not in ('match','mismatch','uncertain','not_applicable') then raise exception 'invalid identity result' using errcode='22023';end if;
     if (j.category='driver_identity' and (p->>'category_match'<>'not_applicable' or p->>'expiry_match'<>'not_applicable')) or (j.category='driver_license' and (p->>'category_match'='not_applicable' or p->>'expiry_match'='not_applicable')) then raise exception 'invalid identity result' using errcode='22023';end if;
     if not private.driver_document_current(org,j.evidence_id,j.driver_id,j.party_revision,j.driver_revision) then raise exception 'identity source changed' using errcode='22023';end if;
     if not exists(select 1 from public.evidence_files ef where ef.organization_id=org and ef.id=j.evidence_id and ef.declared_sha256=p->>'sha256') then raise exception 'identity evidence digest mismatch' using errcode='22023';end if;
     update public.driver_document_checks set status='review',classification=p->>'classification',number_match=p->>'number_match',category_match=p->>'category_match',expiry_match=p->>'expiry_match',processed_at=clock_timestamp(),lease_token=null,lease_until=null where id=j.id;
     outcome:='review';
    else
     if (p-array['id','lease_token','failure_code'])<>'{}'::jsonb or coalesce(p->>'failure_code','') not in ('missing_file','integrity','unsupported','timeout','engine','empty','limits','worker_interrupted','source_changed') then raise exception 'invalid identity failure' using errcode='22023';end if;
     update public.driver_document_checks set status='failed',failure_code=p->>'failure_code',lease_token=null,lease_until=null where id=j.id;outcome:='failed';
    end if;
   elsif act='identity.review' then
    if (p-array['id','decision','original_checked','number_confirmed','license_confirmed'])<>'{}'::jsonb or coalesce(p->>'decision','') not in ('approved','rejected') or p->'original_checked' is distinct from 'true'::jsonb then raise exception 'invalid identity review' using errcode='22023';end if;
    if j.status<>'review' then raise exception 'identity result not ready' using errcode='22023';end if;
    if actor=j.created_by or actor=j.worker_id then raise exception 'independent identity reviewer required' using errcode='42501';end if;
    outcome:=p->>'decision';
    if outcome='approved' then
     if p->'number_confirmed' is distinct from 'true'::jsonb or (j.category='driver_license' and p->'license_confirmed' is distinct from 'true'::jsonb) then raise exception 'manual identity confirmation required' using errcode='22023';end if;
     if not private.driver_document_current(org,j.evidence_id,j.driver_id,j.party_revision,j.driver_revision) then raise exception 'identity source changed' using errcode='22023';end if;
    end if;
    update public.driver_document_checks set status=outcome,reviewed_by=actor,reviewed_at=clock_timestamp() where id=j.id;
   else
    if (p-array['id'])<>'{}'::jsonb or j.status<>'queued' then raise exception 'identity cancellation not allowed' using errcode='22023';end if;
    update public.driver_document_checks set status='cancelled' where id=j.id;outcome:='cancelled';
   end if;
   answer:=jsonb_build_object('id',rid,'status',outcome);
  end if;
  insert into private.command_requests(organization_id,request_id,actor_id,action,payload,result) values(org,req,actor,act,digest_value,answer);
  if act<>'identity.claim' then return answer;end if;
 end if;
 -- Build the short-lived response only after the lease has been validated; no reference number is persisted in the command result.
 select * into strict e from public.evidence_files where organization_id=org and id=j.evidence_id;
 select * into strict a from public.parties where organization_id=org and id=j.driver_id;
 select * into strict d from public.driver_profiles where organization_id=org and party_id=j.driver_id;
 return jsonb_build_object('id',j.id,'status','running','lease_token',j.lease_token,'lease_until',j.lease_until,'object_path',e.object_path,'mime_type',e.mime_type,'byte_size',e.byte_size,'sha256',e.declared_sha256,'category',e.category,'expected_number',a.document_number,'expected_license_category',case when j.category='driver_license' then d.license_category end,'expected_expiry',case when j.category='driver_license' then d.license_expires_on end);
end $$;
revoke all on function private.driver_document_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function private.driver_document_command(uuid,uuid,text,jsonb) to authenticated;
create function public.driver_document_command(org uuid,req uuid,act text,p jsonb) returns jsonb language sql security invoker set search_path='' as $$select private.driver_document_command(org,req,act,p)$$;
revoke all on function public.driver_document_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.driver_document_command(uuid,uuid,text,jsonb) to authenticated;
create view public.driver_document_check_status with(security_invoker=true) as
select j.id,j.organization_id,j.evidence_id,j.driver_id,j.category,j.status,j.created_by,j.created_at,j.worker_id,j.lease_until,j.classification,j.number_match,j.category_match,j.expiry_match,j.processed_at,j.failure_code,j.reviewed_by,j.reviewed_at,
 a.display_name,case when length(a.document_number)>4 then '••••'||right(a.document_number,4) else '••••' end masked_number,
 private.driver_document_current(j.organization_id,j.evidence_id,j.driver_id,j.party_revision,j.driver_revision) source_current
from public.driver_document_checks j join public.parties a on a.organization_id=j.organization_id and a.id=j.driver_id;
revoke all on public.driver_document_check_status from public,anon,authenticated;
grant select on public.driver_document_check_status to authenticated;
