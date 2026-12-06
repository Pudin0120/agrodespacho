CREATE OR REPLACE FUNCTION private.driver_document_command(org uuid, req uuid, act text, p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid:=auth.uid();prior private.command_requests%rowtype;j public.driver_document_checks%rowtype;e public.evidence_files%rowtype;
 a public.parties%rowtype;d public.driver_profiles%rowtype;rid uuid;answer jsonb;stored jsonb;digest_value jsonb;outcome text;field_name text;
begin
 if actor is null or not private.has_role(org,array['owner','admin']) then raise exception 'not authorized' using errcode='42501';end if;
 if req is null or coalesce(act,'') not in ('identity.enqueue','identity.claim','identity.complete','identity.fail','identity.review','identity.cancel') or jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>2048 then raise exception 'invalid identity command' using errcode='22023';end if;
 perform 1 from public.organizations where id=org for update;
 if not private.has_role(org,array['owner','admin']) then raise exception 'not authorized' using errcode='42501';end if;
 -- Store only enumerated outcomes and request IDs. Never persist expected identity numbers in receipts.
 digest_value:=jsonb_build_object('digest',encode(sha256(convert_to(p::text,'UTF8')),'hex'));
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
    if (p-array['id','decision','original_checked','number_confirmed','license_confirmed'])<>'{}'::jsonb or coalesce(p->>'decision','') not in ('approved','rejected') or p->'original_checked' is distinct from 'true'::jsonb or jsonb_typeof(p->'number_confirmed') is distinct from 'boolean' or jsonb_typeof(p->'license_confirmed') is distinct from 'boolean' then raise exception 'invalid identity review' using errcode='22023';end if;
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
 if act is not null and (r.action is distinct from act or r.payload is distinct from case when r.action in ('destination.create','destination.edit','destination.archive','route.create','route.from_dispatch','route.edit','route.archive','dispatch.quick','opening.stage','opening.review','opening.cancel','opening.apply_cash','import.stage','import.commit','import.cancel','party.create','party.add_role','driver.configure','vehicle.create','presentation.create') then jsonb_build_object('digest',encode(sha256(convert_to(p::text,'UTF8')),'hex')) when r.action like 'identity.%' then jsonb_build_object('digest',encode(sha256(convert_to(p::text,'UTF8')),'hex')) when r.action='ocr.complete' then jsonb_build_object('id',p->'id','digest',encode(sha256(convert_to(p::text,'UTF8')),'hex')) else p end) then return jsonb_build_object('status','conflict');end if;
 if jsonb_typeof(r.result->'id')='string' then result_id:=r.result->>'id';end if;
 return jsonb_build_object('status','confirmed','request_id',r.request_id,'action',r.action,'result_id',result_id,'recorded_at',r.created_at);
end $function$;
