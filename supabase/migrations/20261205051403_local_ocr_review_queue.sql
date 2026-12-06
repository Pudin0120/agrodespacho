create table public.ocr_jobs(
 id uuid primary key default gen_random_uuid(),organization_id uuid not null references public.organizations(id),evidence_id uuid not null,
 category text not null check(category in ('dispatch_photo','delivery_proof','invoice_original','payment_proof','unloading_proof','lot_receipt')),
 status text not null default 'queued' check(status in ('queued','running','review','approved','rejected','failed','cancelled')),
 attempt_count integer not null default 0 check(attempt_count between 0 and 3),available_at timestamptz not null default now(),
 lease_until timestamptz,lease_token uuid,worker_id uuid references auth.users(id),created_by uuid not null references auth.users(id),
 created_at timestamptz not null default now(),finished_at timestamptz,
 failure_code text check(failure_code in ('missing_file','integrity','unsupported','timeout','engine','empty','limits','worker_interrupted')),
 unique(organization_id,id),foreign key(organization_id,evidence_id) references public.evidence_files(organization_id,id),
 check((status='running')=(lease_until is not null and lease_token is not null)),check(status<>'running' or worker_id is not null)
);
create unique index ocr_one_active on public.ocr_jobs(organization_id,evidence_id) where status in ('queued','running','review','approved');
create index ocr_claim_idx on public.ocr_jobs(organization_id,status,available_at,created_at);
create index ocr_evidence_idx on public.ocr_jobs(organization_id,evidence_id);
create index ocr_creator_idx on public.ocr_jobs(created_by);
create index ocr_worker_idx on public.ocr_jobs(worker_id);
create table public.ocr_results(
 id uuid primary key default gen_random_uuid(),organization_id uuid not null references public.organizations(id),job_id uuid not null,
 engine text not null check(engine='tesseract-local'),engine_version text not null check(length(engine_version) between 1 and 100),
 evidence_sha256 text not null check(evidence_sha256 ~ '^[0-9a-f]{64}$'),page_count integer not null check(page_count between 1 and 5),
 mean_word_confidence numeric(5,2) check(mean_word_confidence between 0 and 100),
 raw_text text not null check(octet_length(raw_text) between 1 and 48000),
 proposals jsonb not null check(jsonb_typeof(proposals)='object' and octet_length(proposals::text)<=24000),
 warnings jsonb not null default '[]' check(jsonb_typeof(warnings)='array' and jsonb_array_length(warnings)<=20),
 submitted_by uuid not null references auth.users(id),created_at timestamptz not null default now(),
 unique(organization_id,job_id),unique(organization_id,id),foreign key(organization_id,job_id) references public.ocr_jobs(organization_id,id)
);
create index ocr_result_actor_idx on public.ocr_results(submitted_by);
create table public.ocr_reviews(
 id uuid primary key default gen_random_uuid(),organization_id uuid not null references public.organizations(id),job_id uuid not null,
 decision text not null check(decision in ('approved','rejected')),
 corrected_fields jsonb not null check(jsonb_typeof(corrected_fields)='object' and octet_length(corrected_fields::text)<=12000),
 reason text not null check(length(trim(reason)) between 3 and 500),reviewed_by uuid not null references auth.users(id),reviewed_at timestamptz not null default now(),
 unique(organization_id,job_id),foreign key(organization_id,job_id) references public.ocr_jobs(organization_id,id)
);
create index ocr_review_actor_idx on public.ocr_reviews(reviewed_by);
do $$ declare t text;begin
 foreach t in array array['ocr_jobs','ocr_results','ocr_reviews'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('revoke all on public.%I from public,anon,authenticated',t);
 execute format('grant select on public.%I to authenticated',t);
 execute format('create trigger audit_change after insert or update or delete on public.%I for each row execute function private.audit_change()',t);
 end loop;
end $$;
create policy ocr_job_read on public.ocr_jobs for select to authenticated using(private.evidence_access(organization_id,category));
create policy ocr_result_read on public.ocr_results for select to authenticated using(exists(select 1 from public.ocr_jobs j where j.organization_id=ocr_results.organization_id and j.id=ocr_results.job_id));
create policy ocr_review_read on public.ocr_reviews for select to authenticated using(exists(select 1 from public.ocr_jobs j where j.organization_id=ocr_reviews.organization_id and j.id=ocr_reviews.job_id));
revoke select on public.ocr_jobs from authenticated;
grant select(id,organization_id,evidence_id,category,status,attempt_count,available_at,lease_until,worker_id,created_by,created_at,finished_at,failure_code) on public.ocr_jobs to authenticated;
create function private.ocr_validate_fields(fields jsonb,proposed boolean) returns void language plpgsql immutable set search_path='' as $$
declare k text; v jsonb; val text; conf numeric;
begin
 if jsonb_typeof(fields) is distinct from 'object' or octet_length(fields::text)>24000 then raise exception 'invalid OCR fields';end if;
 for k,v in select key,value from jsonb_each(fields) loop
  if k not in ('document_number','document_date','plate','quantity','weight_kg','unit_price','total_amount','destination','reference') then raise exception 'unsupported OCR field';end if;
  if proposed then
   if jsonb_typeof(v) is distinct from 'object' or (v-array['value','confidence','source'])<>'{}'::jsonb or jsonb_typeof(v->'value') is distinct from 'string' or jsonb_typeof(v->'source') is distinct from 'string' then raise exception 'invalid OCR proposal';end if;
   val:=v->>'value';
   if length(v->>'source') not between 1 and 300 then raise exception 'invalid OCR source excerpt';end if;
   if v->'confidence' is not null and v->'confidence'<>'null'::jsonb then
    if jsonb_typeof(v->'confidence')<>'number' then raise exception 'invalid OCR confidence';end if;
    conf:=(v->>'confidence')::numeric;if conf<0 or conf>100 then raise exception 'invalid OCR confidence';end if;
   end if;
  else
   if jsonb_typeof(v) is distinct from 'string' then raise exception 'reviewed values must be strings';end if;val:=v#>>'{}';
  end if;
  if length(trim(val)) not between 1 and 160 or val~'[[:cntrl:]]' then raise exception 'invalid OCR value';end if;
  if k in ('quantity','weight_kg','unit_price','total_amount') then
   if val!~'^[0-9]{1,12}(\.[0-9]{1,3})?$' then raise exception 'invalid OCR decimal';end if;
  elsif k='document_date' then
   if val!~'^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then raise exception 'invalid OCR date';end if;
   perform val::date;
  elsif k='plate' and val!~'^[A-Z0-9-]{4,12}$' then raise exception 'invalid OCR plate';
  end if;
 end loop;
end $$;
revoke all on function private.ocr_validate_fields(jsonb,boolean) from public,anon,authenticated;
create function private.ocr_command(org uuid,req uuid,act text,p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); prior private.command_requests%rowtype; j public.ocr_jobs%rowtype; e public.evidence_files%rowtype; answer jsonb; rid uuid; note text; code_value text; fields jsonb; request_payload jsonb;
begin
 if actor is null or not private.has_role(org,array['owner','admin','logistics','accountant']) then raise exception 'not authorized' using errcode='42501';end if;
 if req is null or act is null or act not in ('ocr.enqueue','ocr.claim','ocr.complete','ocr.fail','ocr.review','ocr.cancel') or jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>140000 then raise exception 'invalid OCR command' using errcode='22023';end if;
 perform 1 from public.organizations where id=org for update;
 if not found then raise exception 'not authorized' using errcode='42501';end if;
 request_payload:=case when act='ocr.complete' then jsonb_build_object('id',p->'id','digest',encode(sha256(convert_to(p::text,'UTF8')),'hex')) else p end;
 select * into prior from private.command_requests where organization_id=org and request_id=req;
 if found then
  if prior.actor_id<>actor or prior.action<>act or prior.payload<>request_payload then raise exception 'idempotency key conflict' using errcode='23505';end if;
  if prior.result->>'id' is not null and not exists(select 1 from public.ocr_jobs x where x.organization_id=org and x.id=(prior.result->>'id')::uuid and private.evidence_access(org,x.category)) then raise exception 'not authorized' using errcode='42501';end if;
  return prior.result;
 end if;
 if act='ocr.enqueue' then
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
   if actor=j.created_by or actor=j.worker_id then raise exception 'independent OCR review required' using errcode='42501';end if;
   note:=p->>'decision';fields:=p->'corrected_fields';
   perform private.ocr_validate_fields(fields,false);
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
end $$;
revoke all on function private.ocr_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function private.ocr_command(uuid,uuid,text,jsonb) to authenticated;
create function public.ocr_command(org uuid,req uuid,act text,p jsonb) returns jsonb language sql security invoker set search_path='' as $$select private.ocr_command(org,req,act,p)$$;
revoke all on function public.ocr_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.ocr_command(uuid,uuid,text,jsonb) to authenticated;
create view public.ocr_review_queue with(security_invoker=true) as
 select j.id,j.organization_id,j.evidence_id,j.category,j.status,j.attempt_count,j.created_at,j.created_by,j.worker_id,j.failure_code,e.original_name,e.captured_on,r.mean_word_confidence,r.page_count,
 exists(select 1 from public.ocr_reviews v where v.organization_id=j.organization_id and v.job_id=j.id) as reviewed
 from public.ocr_jobs j join public.evidence_files e on e.organization_id=j.organization_id and e.id=j.evidence_id
 left join public.ocr_results r on r.organization_id=j.organization_id and r.job_id=j.id;
revoke all on public.ocr_review_queue from public,anon,authenticated;
grant select on public.ocr_review_queue to authenticated;