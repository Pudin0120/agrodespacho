-- Run only against development/test. All fixtures rolled back.
begin;
set local time zone 'America/Bogota';
insert into auth.users(id,email) values
('a1000000-0000-4000-8000-000000000001','erp-owner@example.invalid'),
('a1000000-0000-4000-8000-000000000002','erp-logistics@example.invalid'),
('a1000000-0000-4000-8000-000000000003','erp-other@example.invalid');
insert into public.organizations(id,name) values
('b1000000-0000-4000-8000-000000000001','ERP test A'),('b1000000-0000-4000-8000-000000000002','ERP test B');
insert into public.memberships(organization_id,user_id,role) values
('b1000000-0000-4000-8000-000000000001','a1000000-0000-4000-8000-000000000001','owner'),
('b1000000-0000-4000-8000-000000000001','a1000000-0000-4000-8000-000000000002','logistics'),
('b1000000-0000-4000-8000-000000000002','a1000000-0000-4000-8000-000000000003','owner');
insert into public.branches(id,organization_id,name) values('c1000000-0000-4000-8000-000000000001','b1000000-0000-4000-8000-000000000001','Bodega prueba');
insert into public.parties(id,organization_id,display_name,person_type) values
('d1000000-0000-4000-8000-000000000001','b1000000-0000-4000-8000-000000000001','Proveedor ficticio','natural'),
('d1000000-0000-4000-8000-000000000002','b1000000-0000-4000-8000-000000000001','Comprador ficticio','legal'),
('d1000000-0000-4000-8000-000000000003','b1000000-0000-4000-8000-000000000001','Conductor ficticio','natural');
insert into public.party_roles(organization_id,party_id,role) values
('b1000000-0000-4000-8000-000000000001','d1000000-0000-4000-8000-000000000001','producer'),
('b1000000-0000-4000-8000-000000000001','d1000000-0000-4000-8000-000000000002','customer'),
('b1000000-0000-4000-8000-000000000001','d1000000-0000-4000-8000-000000000003','driver');
insert into public.driver_profiles(organization_id,party_id,license_category) values('b1000000-0000-4000-8000-000000000001','d1000000-0000-4000-8000-000000000003','C2');
insert into public.vehicles(id,organization_id,plate,vehicle_type,capacity_kg) values('e1000000-0000-4000-8000-000000000001','b1000000-0000-4000-8000-000000000001','TEST123','Camión',5000);
insert into public.products(id,organization_id,sku,name,family) values('f1000000-0000-4000-8000-000000000001','b1000000-0000-4000-8000-000000000001','TEST','Papa','Tubérculos');
insert into public.presentations(id,organization_id,product_id,name,unit,nominal_kg) values('f2000000-0000-4000-8000-000000000001','b1000000-0000-4000-8000-000000000001','f1000000-0000-4000-8000-000000000001','Bulto','bag',50);
insert into auth.users(id,email) values ('a1000000-0000-4000-8000-000000000004','erp-accountant@example.invalid');
insert into public.memberships(organization_id,user_id,role) values ('b1000000-0000-4000-8000-000000000001','a1000000-0000-4000-8000-000000000004','accountant');
insert into public.party_roles(organization_id,party_id,role) values ('b1000000-0000-4000-8000-000000000001','d1000000-0000-4000-8000-000000000003','unloader');
update public.parties set document_type='CC',document_number='TEST-'||right(id::text,3) where organization_id='b1000000-0000-4000-8000-000000000001';
update public.memberships set role='admin' where user_id='a1000000-0000-4000-8000-000000000004';
update public.parties set document_number='0000000042' where id='d1000000-0000-4000-8000-000000000003';
update public.driver_profiles set license_expires_on=current_date+365 where party_id='d1000000-0000-4000-8000-000000000003';
-- Synthetic metadata; no real identity document is uploaded.
insert into public.evidence_files(id,organization_id,category,driver_id,original_name,mime_type,byte_size,declared_sha256,captured_on,expires_on,purpose,status,created_by,upload_until,submitted_at,verified_at,reviewed_by,reviewed_at,review_note)
values('e7000000-0000-4000-8000-000000000001','b1000000-0000-4000-8000-000000000001','driver_license','d1000000-0000-4000-8000-000000000003','synthetic.pdf','application/pdf',100,repeat('a',64),current_date,current_date+365,'Comprobación sintética','approved','a1000000-0000-4000-8000-000000000002',now()+interval '10 minutes',now(),now(),'a1000000-0000-4000-8000-000000000001',now(),'Aprobación sintética');
set local role authenticated;
select set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000001',true);
do $check$
declare org uuid:='b1000000-0000-4000-8000-000000000001';proof uuid:='e7000000-0000-4000-8000-000000000001';j uuid;req uuid:=gen_random_uuid();claim_req uuid:=gen_random_uuid();r jsonb;p jsonb;review jsonb;
begin
 begin perform public.ocr_command(org,gen_random_uuid(),'ocr.enqueue',jsonb_build_object('evidence_id',proof));raise exception 'commercial OCR accepted license';exception when insufficient_privilege then null;end;
 begin perform public.driver_document_command(org,gen_random_uuid(),'identity.enqueue',jsonb_build_object('evidence_id',proof,'authorized',false));raise exception 'missing authorization accepted';exception when sqlstate '22023' then if sqlerrm<>'identity authorization required' then raise;end if;end;
 p:=jsonb_build_object('evidence_id',proof,'authorized',true);
 r:=public.driver_document_command(org,req,'identity.enqueue',p);j:=(r->>'id')::uuid;
 if public.driver_document_command(org,req,'identity.enqueue',p)<>r or public.command_receipt(org,req,'identity.enqueue',p)->>'status'<>'confirmed' then raise exception 'identity enqueue replay failed';end if;
 perform set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000002',true);
 if exists(select 1 from public.driver_document_check_status where organization_id=org) then raise exception 'logistics can see protected results';end if;
 begin perform public.driver_document_command(org,gen_random_uuid(),'identity.claim','{}');raise exception 'unauthorized claim';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000001',true);
 r:=public.driver_document_command(org,claim_req,'identity.claim','{}');
 if r->>'expected_number'<>'0000000042' or r->>'expected_license_category'<>'C2' or r->>'id'<>j::text or public.driver_document_command(org,claim_req,'identity.claim','{}')<>r then raise exception 'claim reference or replay mismatch';end if;
 p:=jsonb_build_object('id',j,'lease_token',r->>'lease_token','sha256',r->>'sha256','classification','license','number_match','match','category_match','match','expiry_match','uncertain');
 begin perform public.driver_document_command(org,gen_random_uuid(),'identity.complete',p||'{"raw_text":"synthetic text"}');raise exception 'raw OCR accepted';exception when sqlstate '22023' then if sqlerrm<>'invalid identity result' then raise;end if;end;
 perform public.driver_document_command(org,gen_random_uuid(),'identity.complete',p);
 begin perform public.driver_document_command(org,claim_req,'identity.claim','{}');raise exception 'stale claim accepted';exception when insufficient_privilege then null;end;
 review:=jsonb_build_object('id',j,'decision','approved','original_checked',true,'number_confirmed',true,'license_confirmed',true);
 begin perform public.driver_document_command(org,gen_random_uuid(),'identity.review',review);raise exception 'self review accepted';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000004',true);
 begin perform public.driver_document_command(org,gen_random_uuid(),'identity.review',review||'{"license_confirmed":false}');raise exception 'missing manual license confirmation accepted';exception when sqlstate '22023' then if sqlerrm<>'manual identity confirmation required' then raise;end if;end;
 perform public.driver_document_command(org,gen_random_uuid(),'identity.review',review);
 if not exists(select 1 from public.driver_document_check_status where id=j and status='approved' and source_current and masked_number='••••0042' and expiry_match='uncertain') then raise exception 'masked review state incorrect';end if;
 if exists(select 1 from public.ocr_jobs where organization_id=org) then raise exception 'identity mixed with commercial OCR';end if;
 perform set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000003',true);
 if exists(select 1 from public.driver_document_check_status where organization_id=org) then raise exception 'tenant leak';end if;
end $check$;
reset role;
do $$begin
 if exists(select 1 from private.command_requests where action like 'identity.%' and (result::text like '%0000000042%' or payload::text like '%0000000042%')) then raise exception 'identity reference stored in receipt';end if;
end $$;
update public.driver_profiles set revision=revision+1 where party_id='d1000000-0000-4000-8000-000000000003';
set local role authenticated;
select set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000001',true);
do $$begin if exists(select 1 from public.driver_document_check_status where source_current) then raise exception 'outdated source considered current';end if;end $$;
reset role;
select 'PASS: protected identity comparison, minimized receipts, independent review, stale source and tenant isolation' as result;
rollback;