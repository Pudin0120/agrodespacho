begin;
insert into auth.users(id,email) values ('a2000000-0000-4000-8000-000000000001','evidence-owner@example.invalid'),('a2000000-0000-4000-8000-000000000002','evidence-logistics@example.invalid'),('a2000000-0000-4000-8000-000000000003','evidence-accounting@example.invalid'),('a2000000-0000-4000-8000-000000000004','evidence-other@example.invalid');
insert into public.organizations(id,name) values ('b2000000-0000-4000-8000-000000000001','Evidence A'),('b2000000-0000-4000-8000-000000000002','Evidence B');
insert into public.memberships(organization_id,user_id,role) values ('b2000000-0000-4000-8000-000000000001','a2000000-0000-4000-8000-000000000001','owner'),('b2000000-0000-4000-8000-000000000001','a2000000-0000-4000-8000-000000000002','logistics'),('b2000000-0000-4000-8000-000000000001','a2000000-0000-4000-8000-000000000003','accountant'),('b2000000-0000-4000-8000-000000000002','a2000000-0000-4000-8000-000000000004','owner');
insert into public.vehicles(id,organization_id,plate,vehicle_type) values ('c2000000-0000-4000-8000-000000000001','b2000000-0000-4000-8000-000000000001','EVID001','Camión'),('c2000000-0000-4000-8000-000000000002','b2000000-0000-4000-8000-000000000002','EVID002','Camión');
-- Synthetic verified metadata only; no real files or storage.objects writes.
insert into public.evidence_files(id,organization_id,category,vehicle_id,original_name,mime_type,byte_size,declared_sha256,captured_on,expires_on,purpose,status,created_by,submitted_at,verified_at)
values('d2000000-0000-4000-8000-000000000001','b2000000-0000-4000-8000-000000000001','vehicle_insurance','c2000000-0000-4000-8000-000000000001','fixture.pdf','application/pdf',100,repeat('a',64),current_date-365,current_date-2,'Synthetic verified metadata','submitted','a2000000-0000-4000-8000-000000000002',now(),now());
set local role authenticated;
select set_config('request.jwt.claim.sub','a2000000-0000-4000-8000-000000000002',true);
do $$
declare org uuid:='b2000000-0000-4000-8000-000000000001'; vehicle uuid:='c2000000-0000-4000-8000-000000000001'; other_vehicle uuid:='c2000000-0000-4000-8000-000000000002'; fixture uuid:='d2000000-0000-4000-8000-000000000001'; owner_id uuid:='a2000000-0000-4000-8000-000000000001'; req uuid:=gen_random_uuid(); payload jsonb; r jsonb; eid uuid; failed boolean; day_value date;
begin
 select (now() at time zone timezone)::date into day_value from public.organizations where id=org;
 if has_function_privilege('authenticated','public.evidence_verify_upload(uuid,uuid,uuid,text,integer,text)','EXECUTE') then raise exception 'FAIL untrusted verification';end if;
 payload:=jsonb_build_object('category','vehicle_insurance','target_id',vehicle,'original_name','test.pdf','mime_type','application/pdf','byte_size',100,'sha256',repeat('b',64),'captured_on',day_value,'expires_on',day_value+365,'purpose','Prueba de reserva');
 r:=public.evidence_command(org,req,'evidence.reserve',payload);eid:=(r->>'id')::uuid;
 if public.evidence_command(org,req,'evidence.reserve',payload) is distinct from r or r->>'object_path'<>org::text||'/'||eid::text then raise exception 'FAIL reserve replay';end if;
 failed:=false;begin perform public.evidence_command(org,gen_random_uuid(),'evidence.reserve',payload);exception when unique_violation then failed:=true;end;if not failed then raise exception 'FAIL duplicate hash';end if;
 failed:=false;begin perform public.evidence_command(org,gen_random_uuid(),'evidence.reserve',payload||jsonb_build_object('target_id',other_vehicle,'sha256',repeat('c',64)));exception when foreign_key_violation then failed:=true;end;if not failed then raise exception 'FAIL tenant FK';end if;
 failed:=false;begin perform public.evidence_command(org,gen_random_uuid(),'evidence.reserve',payload||jsonb_build_object('category','payment_proof','sha256',repeat('c',64)));exception when insufficient_privilege then failed:=true;end;if not failed then raise exception 'FAIL category';end if;
 failed:=false;begin perform public.evidence_command(org,gen_random_uuid(),'evidence.approve',jsonb_build_object('id',eid));exception when raise_exception then if sqlerrm='verified upload required' then failed:=true;else raise;end if;end;if not failed then raise exception 'FAIL verification gate';end if;
 failed:=false;begin perform public.evidence_command(org,gen_random_uuid(),'evidence.approve',jsonb_build_object('id',fixture));exception when insufficient_privilege then failed:=true;end;if not failed then raise exception 'FAIL independent review';end if;
 perform public.evidence_command(org,gen_random_uuid(),'evidence.abandon',jsonb_build_object('id',eid));
 if not exists(select 1 from public.evidence_files where id=eid and status='abandoned') then raise exception 'FAIL abandon';end if;
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 perform public.evidence_command(org,gen_random_uuid(),'evidence.approve',jsonb_build_object('id',fixture));
 if not exists(select 1 from public.evidence_expiration_queue where id=fixture and validity='expired') then raise exception 'FAIL expiry';end if;
 r:=public.evidence_command(org,gen_random_uuid(),'evidence.reserve',payload||jsonb_build_object('previous_id',fixture));eid:=(r->>'id')::uuid;
 perform set_config('test.evidence_id',eid::text,true);
 if not exists(select 1 from public.evidence_files where id=eid and previous_id=fixture and status='reserved') or not exists(select 1 from public.evidence_current where id=fixture) then raise exception 'FAIL replacement';end if;
 failed:=false;begin update public.evidence_files set status='submitted' where id=eid;exception when insufficient_privilege then failed:=true;end;if not failed then raise exception 'FAIL direct mutation';end if;
 perform set_config('request.jwt.claim.sub','a2000000-0000-4000-8000-000000000003',true);
 if exists(select 1 from public.evidence_files where organization_id=org) then raise exception 'FAIL accountant access';end if;
 perform set_config('request.jwt.claim.sub','a2000000-0000-4000-8000-000000000004',true);
 if exists(select 1 from public.evidence_files where organization_id=org) or exists(select 1 from public.evidence_current where organization_id=org) then raise exception 'FAIL tenant isolation';end if;
end $$;
reset role;
set local role service_role;
do $$ declare failed boolean:=false;begin
 begin perform public.evidence_verify_upload('b2000000-0000-4000-8000-000000000001',current_setting('test.evidence_id')::uuid,'a2000000-0000-4000-8000-000000000001',repeat('b',64),100,'application/pdf');exception when no_data_found then failed:=true;end;
 if not failed then raise exception 'FAIL missing object accepted';end if;
end $$;
reset role;
do $$ begin
 if not exists(select 1 from storage.buckets where id='agro-evidence' and not public and file_size_limit=5242880) then raise exception 'FAIL private bucket';end if;
 if not exists(select 1 from pg_policies where schemaname='storage' and policyname='agro_evidence_no_update' and permissive='RESTRICTIVE') then raise exception 'FAIL overwrite guard';end if;
end $$;
select 'PASS: private vault, category isolation, tenant FK, idempotency, duplicate digest, verification privilege, missing object rejection, review, expiry and version reservation (synthetic metadata only)' as result;
rollback;