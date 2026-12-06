CREATE OR REPLACE FUNCTION private.ocr_validate_fields(fields jsonb, proposed boolean)
 RETURNS void
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
declare k text; v jsonb; val text; conf numeric;
begin
 if jsonb_typeof(fields) is distinct from 'object' or octet_length(fields::text)>24000 then raise exception 'invalid OCR fields';end if;
 for k,v in select key,value from jsonb_each(fields) loop
  if k not in ('document_number','document_date','plate','quantity','weight_kg','unit_price','total_amount','destination','reference','gross_kg','tare_kg','net_kg','scale_name','ticket_reference','subtotal_amount','tax_amount','discount_amount','freight_amount','unloading_amount','transport_reference') then raise exception 'unsupported OCR field';end if;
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
  if k in ('quantity','weight_kg','unit_price','total_amount','gross_kg','tare_kg','net_kg','subtotal_amount','tax_amount','discount_amount','freight_amount','unloading_amount') then
   if val!~'^[0-9]{1,12}(\.[0-9]{1,3})?$' then raise exception 'invalid OCR decimal';end if;
  elsif k='document_date' then
   if val!~'^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then raise exception 'invalid OCR date';end if;
   perform val::date;
  elsif k='plate' and val!~'^[A-Z0-9-]{4,12}$' then raise exception 'invalid OCR plate';
  end if;
 end loop;
end $function$;
create function private.ocr_validate_profile(category_value text,fields jsonb,proposed boolean) returns void language plpgsql immutable set search_path='' as $$
declare k text;allowed text[];gross numeric;tare numeric;net numeric;
begin
 allowed:=array['document_number','document_date','plate','quantity','weight_kg','unit_price','total_amount','destination','reference'];
 if category_value in ('lot_receipt','dispatch_photo','delivery_proof','unloading_proof') then
  allowed:=allowed||array['gross_kg','tare_kg','net_kg','scale_name','ticket_reference'];
 end if;
 if category_value='invoice_original' then allowed:=allowed||array['subtotal_amount','tax_amount','discount_amount','freight_amount','unloading_amount'];end if;
 if category_value in ('dispatch_photo','delivery_proof','unloading_proof') then allowed:=allowed||array['transport_reference','freight_amount','unloading_amount'];end if;
 if exists(select 1 from jsonb_object_keys(fields) x(key) where not x.key=any(allowed)) then raise exception 'OCR field not allowed for document category' using errcode='22023';end if;
 if not proposed then
  gross:=(fields->>'gross_kg')::numeric;tare:=(fields->>'tare_kg')::numeric;net:=(fields->>'net_kg')::numeric;
  if (gross is not null and gross<=0) or (gross is not null and tare is not null and tare>gross) or (gross is not null and net is not null and net>gross) or (gross is not null and tare is not null and net is not null and gross-tare<>net) then raise exception 'OCR reviewed weight arithmetic inconsistent' using errcode='22023';end if;
 end if;
end $$;
revoke all on function private.ocr_validate_profile(text,jsonb,boolean) from public,anon,authenticated;
CREATE OR REPLACE FUNCTION private.ocr_command(org uuid, req uuid, act text, p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
   if actor=j.created_by or actor=j.worker_id then raise exception 'independent OCR review required' using errcode='42501';end if;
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
create view public.ocr_weighing_comparison with(security_invoker=true) as
select w.organization_id,w.id ticket_id,w.source_kind,w.source_id,w.evidence_id,j.id job_id,r.id review_id,
 w.gross_kg,w.tare_kg,w.net_kg,w.tolerance_kg,
 (r.corrected_fields->>'gross_kg')::numeric extracted_gross_kg,(r.corrected_fields->>'tare_kg')::numeric extracted_tare_kg,
 (r.corrected_fields->>'net_kg')::numeric extracted_net_kg,
 (r.corrected_fields->>'net_kg')::numeric-w.net_kg net_difference_kg,
 case when not (r.corrected_fields ? 'net_kg') then 'missing_net'
 when abs((r.corrected_fields->>'net_kg')::numeric-w.net_kg)<=w.tolerance_kg then 'within_tolerance' else 'difference' end comparison_status
from public.weighing_tickets w join public.ocr_jobs j on j.organization_id=w.organization_id and j.evidence_id=w.evidence_id and j.status='approved'
join public.ocr_reviews r on r.organization_id=j.organization_id and r.job_id=j.id and r.decision='approved'
where private.has_role(w.organization_id,array['owner','admin','logistics']);
revoke all on public.ocr_weighing_comparison from public,anon,authenticated;
grant select on public.ocr_weighing_comparison to authenticated;
