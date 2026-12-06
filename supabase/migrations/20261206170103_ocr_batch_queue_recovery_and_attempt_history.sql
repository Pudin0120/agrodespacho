create table public.ocr_attempts(
 organization_id uuid not null,job_id uuid not null,attempt_no int not null check(attempt_no between 1 and 3),
 worker_id uuid not null references auth.users(id),started_at timestamptz not null,lease_deadline timestamptz not null,
 finished_at timestamptz,outcome text check(outcome in ('review','retry','failed','interrupted')),failure_code text,
 primary key(organization_id,job_id,attempt_no),
 foreign key(organization_id,job_id) references public.ocr_jobs(organization_id,id),
 check((finished_at is null)=(outcome is null)),check(finished_at is null or finished_at>=started_at)
);
create index ocr_attempt_actor_idx on public.ocr_attempts(worker_id);
alter table public.ocr_attempts enable row level security;
revoke all on public.ocr_attempts from public,anon,authenticated;
grant select on public.ocr_attempts to authenticated;
create policy ocr_attempt_read on public.ocr_attempts for select to authenticated using(exists(select 1 from public.ocr_jobs j where j.organization_id=ocr_attempts.organization_id and j.id=ocr_attempts.job_id));
-- Existing history is not reconstructed from guessed timestamps. Track the active lease if present.
insert into public.ocr_attempts(organization_id,job_id,attempt_no,worker_id,started_at,lease_deadline)
select organization_id,id,attempt_count,worker_id,lease_until-interval '10 minutes',lease_until from public.ocr_jobs where status='running' and attempt_count between 1 and 3;
create function private.track_ocr_attempt() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if old.status='running' and (new.status<>'running' or new.attempt_count<>old.attempt_count) then
  update public.ocr_attempts set finished_at=clock_timestamp(),
   outcome=case when new.attempt_count<>old.attempt_count or new.failure_code='worker_interrupted' then 'interrupted' when new.status='review' then 'review' when new.status='failed' then 'failed' else 'retry' end,
   failure_code=case when new.attempt_count<>old.attempt_count then 'worker_interrupted' else new.failure_code end
  where organization_id=old.organization_id and job_id=old.id and attempt_no=old.attempt_count and finished_at is null;
 end if;
 if new.status='running' and (old.status<>'running' or new.attempt_count<>old.attempt_count) then
  insert into public.ocr_attempts(organization_id,job_id,attempt_no,worker_id,started_at,lease_deadline) values(new.organization_id,new.id,new.attempt_count,new.worker_id,least(clock_timestamp(),new.lease_until),new.lease_until);
 end if;
 return new;
end $$;
revoke all on function private.track_ocr_attempt() from public,anon,authenticated;
create trigger track_ocr_attempt after update on public.ocr_jobs for each row execute function private.track_ocr_attempt();
CREATE OR REPLACE FUNCTION private.ocr_command(org uuid, req uuid, act text, p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid:=auth.uid(); prior private.command_requests%rowtype; j public.ocr_jobs%rowtype; e public.evidence_files%rowtype; answer jsonb; rid uuid; note text; code_value text; fields jsonb; request_payload jsonb; batch_item jsonb; batch_ids uuid[]:='{}'; batch_jobs uuid[]:='{}'; batch_limit int; recovered int; recovered_job uuid;
begin
 if actor is null or not private.has_role(org,array['owner','admin','logistics','accountant']) then raise exception 'not authorized' using errcode='42501';end if;
 if req is null or act is null or act not in ('ocr.enqueue','ocr.claim','ocr.complete','ocr.fail','ocr.review','ocr.cancel','ocr.enqueue_batch','ocr.recover') or jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>140000 then raise exception 'invalid OCR command' using errcode='22023';end if;
 perform 1 from public.organizations where id=org for update;
 if not found then raise exception 'not authorized' using errcode='42501';end if;
 if not private.has_role(org,array['owner','admin','logistics','accountant']) then raise exception 'not authorized' using errcode='42501';end if;
 if act='ocr.recover' and not private.has_role(org,array['owner','admin']) then raise exception 'not authorized' using errcode='42501';end if;
 request_payload:=case when act='ocr.complete' then jsonb_build_object('id',p->'id','digest',encode(sha256(convert_to(p::text,'UTF8')),'hex')) else p end;
 select * into prior from private.command_requests where organization_id=org and request_id=req;
 if found then
  if prior.actor_id<>actor or prior.action<>act or prior.payload<>request_payload then raise exception 'idempotency key conflict' using errcode='23505';end if;
  if prior.result->>'id' is not null and not exists(select 1 from public.ocr_jobs x where x.organization_id=org and x.id=(prior.result->>'id')::uuid and private.evidence_access(org,x.category)) then raise exception 'not authorized' using errcode='42501';end if;
  if act='ocr.enqueue_batch' and exists(select 1 from jsonb_array_elements_text(prior.result->'job_ids') b(id) where not exists(select 1 from public.ocr_jobs x where x.organization_id=org and x.id=b.id::uuid and private.evidence_access(org,x.category))) then raise exception 'not authorized' using errcode='42501';end if;
  -- Claim replay is usable only while the same lease is current.
  if act='ocr.claim' and prior.result->>'status'='running' and not exists(select 1 from public.ocr_jobs x where x.organization_id=org and x.id=(prior.result->>'id')::uuid and x.status='running' and x.worker_id=actor and x.lease_token=(prior.result->>'lease_token')::uuid and x.lease_until>clock_timestamp()) then raise exception 'invalid or expired OCR lease' using errcode='42501';end if;
  return prior.result;
 end if;
 if act='ocr.enqueue_batch' then
  if (p-array['evidence_ids'])<>'{}'::jsonb or jsonb_typeof(p->'evidence_ids') is distinct from 'array' or jsonb_array_length(p->'evidence_ids') not between 1 and 25 then raise exception 'invalid OCR batch' using errcode='22023';end if;
  for batch_item in select value from jsonb_array_elements(p->'evidence_ids') loop
   if jsonb_typeof(batch_item)<>'string' then raise exception 'invalid OCR batch' using errcode='22023';end if;
   rid:=(batch_item#>>'{}')::uuid;
   if rid=any(batch_ids) then raise exception 'duplicate OCR batch evidence' using errcode='22023';end if;
   batch_ids:=array_append(batch_ids,rid);
   select * into strict e from public.evidence_files where organization_id=org and id=rid and status='approved' and verified_at is not null;
   if not private.evidence_access(org,e.category) or e.category not in ('dispatch_photo','delivery_proof','invoice_original','payment_proof','unloading_proof','lot_receipt') then raise exception 'OCR category not permitted' using errcode='42501';end if;
   if exists(select 1 from public.ocr_jobs x where x.organization_id=org and x.evidence_id=rid and x.status in ('queued','running','review','approved')) then raise exception 'OCR batch evidence already active' using errcode='22023';end if;
  end loop;
  if (select count(*) from public.ocr_jobs where organization_id=org and status in ('queued','running','review'))+cardinality(batch_ids)>100 then raise exception 'OCR queue limit reached' using errcode='22023';end if;
  foreach rid in array batch_ids loop
   insert into public.ocr_jobs(organization_id,evidence_id,category,created_by) select org,ef.id,ef.category,actor from public.evidence_files ef where ef.organization_id=org and ef.id=rid returning id into recovered_job;
   batch_jobs:=array_append(batch_jobs,recovered_job);
  end loop;
  answer:=jsonb_build_object('status','queued','job_ids',to_jsonb(batch_jobs),'count',cardinality(batch_jobs));
 elsif act='ocr.recover' then
  if p<>'{}'::jsonb then raise exception 'invalid OCR recovery request' using errcode='22023';end if;
  update public.ocr_jobs x set status=case when attempt_count>=3 then 'failed' else 'queued' end,available_at=clock_timestamp(),finished_at=case when attempt_count>=3 then clock_timestamp() end,lease_until=null,lease_token=null,failure_code='worker_interrupted'
  where x.organization_id=org and x.status='running' and x.lease_until<=clock_timestamp();
  get diagnostics recovered=row_count;
  answer:=jsonb_build_object('status','recovered','count',recovered);
 elsif act='ocr.enqueue' then
  select * into strict e from public.evidence_files where organization_id=org and id=(p->>'evidence_id')::uuid and status='approved' and verified_at is not null;
  if not private.evidence_access(org,e.category) or e.category not in ('dispatch_photo','delivery_proof','invoice_original','payment_proof','unloading_proof','lot_receipt') then raise exception 'OCR category not permitted' using errcode='42501';end if;
  if (select count(*) from public.ocr_jobs where organization_id=org and status in ('queued','running','review'))>=100 then raise exception 'OCR queue limit reached';end if;
  insert into public.ocr_jobs(organization_id,evidence_id,category,created_by) values(org,e.id,e.category,actor) returning id into rid;
  answer:=jsonb_build_object('id',rid,'status','queued');
 elsif act='ocr.claim' then
  update public.ocr_jobs x set status='failed',finished_at=now(),lease_until=null,lease_token=null,failure_code='worker_interrupted'
  where x.organization_id=org and x.status='running' and x.lease_until<=now() and x.attempt_count>=3 and private.evidence_access(org,x.category);
  select x.* into j from public.ocr_jobs x where x.organization_id=org and private.evidence_access(org,x.category)
  and x.attempt_count<3 and ((x.status='queued' and x.available_at<=now()) or (x.status='running' and x.lease_until<=now()))
  order by x.created_at,x.id limit 1 for update skip locked;
  if not found then return jsonb_build_object('status','empty');end if;
  update public.ocr_jobs set status='running',worker_id=actor,attempt_count=attempt_count+1,lease_until=now()+interval '10 minutes',lease_token=gen_random_uuid(),failure_code=null where id=j.id returning * into j;
  select * into strict e from public.evidence_files where organization_id=org and id=j.evidence_id;
  rid:=j.id;answer:=jsonb_build_object('id',rid,'status','running','lease_token',j.lease_token,'lease_until',j.lease_until,'object_path',e.object_path,'mime_type',e.mime_type,'byte_size',e.byte_size,'sha256',e.declared_sha256,'category',e.category);
 else
  select * into strict j from public.ocr_jobs where organization_id=org and id=(p->>'id')::uuid for update;
  if not private.evidence_access(org,j.category) then raise exception 'not authorized' using errcode='42501';end if;
  rid:=j.id;
  if act in ('ocr.complete','ocr.fail') then
   if j.status<>'running' or j.worker_id<>actor or j.lease_until<=now() or j.lease_token is distinct from (p->>'lease_token')::uuid then raise exception 'invalid or expired OCR lease' using errcode='42501';end if;
   if act='ocr.complete' then
    select * into strict e from public.evidence_files where organization_id=org and id=j.evidence_id and status='approved';
    if p->>'sha256' is distinct from e.declared_sha256 then raise exception 'OCR evidence digest mismatch';end if;
    perform private.ocr_validate_fields(p->'proposals',true);
    perform private.ocr_validate_profile(j.category,p->'proposals',true);
    if jsonb_typeof(p->'warnings') is distinct from 'array' or exists(select 1 from jsonb_array_elements(p->'warnings') w where jsonb_typeof(w)<>'string' or length(w#>>'{}')>200) then raise exception 'invalid OCR warnings';end if;
    insert into public.ocr_results(organization_id,job_id,engine,engine_version,evidence_sha256,page_count,mean_word_confidence,raw_text,proposals,warnings,submitted_by)
    values(org,j.id,'tesseract-local',p->>'engine_version',e.declared_sha256,(p->>'page_count')::integer,(p->>'mean_word_confidence')::numeric,p->>'raw_text',p->'proposals',p->'warnings',actor);
    update public.ocr_jobs set status='review',lease_until=null,lease_token=null,finished_at=now() where id=j.id;
    answer:=jsonb_build_object('id',rid,'status','review');
   else
    code_value:=p->>'failure_code';if code_value is null or code_value not in ('missing_file','integrity','unsupported','timeout','engine','empty','limits','worker_interrupted') then raise exception 'invalid failure code';end if;
    update public.ocr_jobs set status=case when attempt_count>=3 or code_value in ('integrity','unsupported','limits') then 'failed' else 'queued' end,
     available_at=now()+interval '2 minutes'*attempt_count,lease_until=null,lease_token=null,failure_code=code_value,
     finished_at=case when attempt_count>=3 or code_value in ('integrity','unsupported','limits') then now() end where id=j.id returning status into note;
    answer:=jsonb_build_object('id',rid,'status',note);
   end if;
  elsif act='ocr.review' then
   if j.status<>'review' then raise exception 'OCR result not ready';end if;
   if actor=j.created_by or actor=j.worker_id or exists(select 1 from public.ocr_attempts a where a.organization_id=org and a.job_id=j.id and a.worker_id=actor) then raise exception 'independent OCR review required' using errcode='42501';end if;
   note:=p->>'decision';fields:=p->'corrected_fields';
   perform private.ocr_validate_fields(fields,false);
   perform private.ocr_validate_profile(j.category,fields,false);
   if note is null or note not in ('approved','rejected') or (note='approved' and fields='{}'::jsonb) or (note='rejected' and fields<>'{}'::jsonb) then raise exception 'invalid OCR review decision';end if;
   insert into public.ocr_reviews(organization_id,job_id,decision,corrected_fields,reason,reviewed_by) values(org,j.id,note,fields,trim(p->>'reason'),actor);
   update public.ocr_jobs set status=note,finished_at=now() where id=j.id;answer:=jsonb_build_object('id',rid,'status',note);
  else
   if j.status<>'queued' or (j.created_by<>actor and not private.has_role(org,array['owner','admin'])) then raise exception 'OCR cancellation not allowed' using errcode='42501';end if;
   update public.ocr_jobs set status='cancelled',finished_at=now() where id=j.id;answer:=jsonb_build_object('id',rid,'status','cancelled');
  end if;
 end if;
 insert into private.command_requests(organization_id,request_id,actor_id,action,payload,result) values(org,req,actor,act,request_payload,answer);
 return answer;
end $function$;
CREATE OR REPLACE FUNCTION private.command_receipt(org uuid, req uuid, act text DEFAULT NULL::text, p jsonb DEFAULT NULL::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid:=auth.uid();r private.command_requests%rowtype;result_id text;
begin
 if actor is null or not private.has_role(org,array['owner','admin','commercial','logistics','accountant']) then raise exception 'not authorized' using errcode='42501';end if;
 if req is null or ((act is null)<>(p is null)) or (act is not null and (length(act)>120 or jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>1000000)) then raise exception 'invalid command receipt request' using errcode='22023';end if;
 select * into r from private.command_requests c where c.organization_id=org and c.request_id=req and c.actor_id=actor;
 if not found or r.result is null then return jsonb_build_object('status','not_confirmed');end if;
 if act is not null and (r.action is distinct from act or r.payload is distinct from case when r.action in ('destination.create','destination.edit','destination.archive','route.create','route.from_dispatch','route.edit','route.archive','dispatch.quick','opening.stage','opening.review','opening.cancel','opening.apply_cash','import.stage','import.commit','import.cancel','party.create','party.add_role','driver.configure','vehicle.create','presentation.create') then jsonb_build_object('digest',encode(sha256(convert_to(p::text,'UTF8')),'hex')) when r.action='ocr.complete' then jsonb_build_object('id',p->'id','digest',encode(sha256(convert_to(p::text,'UTF8')),'hex')) else p end) then return jsonb_build_object('status','conflict');end if;
 if jsonb_typeof(r.result->'id')='string' then result_id:=r.result->>'id';end if;
 return jsonb_build_object('status','confirmed','request_id',r.request_id,'action',r.action,'result_id',result_id,'recorded_at',r.created_at);
end $function$;
create view public.ocr_queue_health with(security_invoker=true) as
select j.organization_id,j.id,j.category,j.status,j.attempt_count,j.available_at,j.lease_until,j.created_at,j.finished_at,
 case when j.status='running' and j.lease_until<=statement_timestamp() then 'expired'
 when j.status='running' then 'processing' when j.status='queued' and j.available_at>statement_timestamp() then 'backoff'
 when j.status='queued' then 'ready' else j.status end queue_state
from public.ocr_jobs j;
revoke all on public.ocr_queue_health from public,anon,authenticated;
grant select on public.ocr_queue_health to authenticated;
