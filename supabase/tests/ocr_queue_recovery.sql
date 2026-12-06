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
set local role authenticated;
select set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000001',true);

do $setup$
declare org uuid:='b1000000-0000-4000-8000-000000000001';r jsonb;line_key uuid;
begin
 r:=public.execute_operation(org,gen_random_uuid(),'purchase.create',jsonb_build_object('branch_id','c1000000-0000-4000-8000-000000000001','supplier_id','d1000000-0000-4000-8000-000000000001','modality','direct','pricing','fixed','business_date',current_date,'lines',jsonb_build_array(jsonb_build_object('product_id','f1000000-0000-4000-8000-000000000001','presentation_id','f2000000-0000-4000-8000-000000000001','quantity','20','unit_price','50000'))));line_key:=(r->'line_ids'->>0)::uuid;
 perform public.execute_operation(org,gen_random_uuid(),'stock.receive',jsonb_build_object('purchase_line_id',line_key,'quantity','20','weight_kg','1000','lot_code','OCR-WEIGH-FIXTURE'));
end $setup$;
reset role;
-- Synthetic verified metadata only; this test never uploads or reads an actual document.
insert into public.evidence_files(id,organization_id,category,lot_id,original_name,mime_type,byte_size,declared_sha256,captured_on,purpose,status,created_by,upload_until,submitted_at,verified_at,reviewed_by,reviewed_at,review_note)
select 'e7000000-0000-4000-8000-000000000001',l.organization_id,'lot_receipt',l.id,'fixture.pdf','application/pdf',100,repeat('a',64),current_date,'Comprobante sintético','approved','a1000000-0000-4000-8000-000000000002',now()+interval '10 minutes',now(),now(),'a1000000-0000-4000-8000-000000000001',now(),'Aprobación sintética'
from public.stock_lots l where l.organization_id='b1000000-0000-4000-8000-000000000001' and l.lot_code='OCR-WEIGH-FIXTURE';
insert into public.evidence_files(id,organization_id,category,lot_id,original_name,mime_type,byte_size,declared_sha256,captured_on,purpose,status,created_by,upload_until,submitted_at,verified_at,reviewed_by,reviewed_at,review_note)
select 'e7000000-0000-4000-8000-000000000002',organization_id,category,lot_id,'fixture2.pdf',mime_type,byte_size,repeat('b',64),captured_on,purpose,status,created_by,upload_until,submitted_at,verified_at,reviewed_by,reviewed_at,review_note from public.evidence_files where id='e7000000-0000-4000-8000-000000000001';
set local role authenticated;
select set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000002',true);
do $batch$
declare org uuid:='b1000000-0000-4000-8000-000000000001';a uuid:='e7000000-0000-4000-8000-000000000001';b uuid:='e7000000-0000-4000-8000-000000000002';r jsonb;p jsonb;req uuid:=gen_random_uuid();
begin
 begin perform public.ocr_command(org,gen_random_uuid(),'ocr.enqueue_batch',jsonb_build_object('evidence_ids',jsonb_build_array(a,a)));raise exception 'duplicate accepted';exception when sqlstate '22023' then if sqlerrm<>'duplicate OCR batch evidence' then raise;end if;end;
 begin perform public.ocr_command(org,gen_random_uuid(),'ocr.enqueue_batch',jsonb_build_object('evidence_ids',jsonb_build_array(a,gen_random_uuid())));raise exception 'missing evidence accepted';exception when no_data_found then null;end;
 if exists(select 1 from public.ocr_jobs where organization_id=org) then raise exception 'partial batch persisted';end if;
 p:=jsonb_build_object('evidence_ids',jsonb_build_array(a,b));r:=public.ocr_command(org,req,'ocr.enqueue_batch',p);
 if (r->>'count')::int<>2 or public.ocr_command(org,req,'ocr.enqueue_batch',p)<>r or (select count(*) from public.ocr_jobs where organization_id=org)<>2 then raise exception 'batch replay failed';end if;
 begin perform public.ocr_command(org,gen_random_uuid(),'ocr.recover','{}');raise exception 'operator recovery accepted';exception when insufficient_privilege then null;end;
end $batch$;
select set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000001',true);
select public.ocr_command('b1000000-0000-4000-8000-000000000001','e7100000-0000-4000-8000-000000000001','ocr.claim','{}');
reset role;
update public.ocr_jobs set lease_until=now()-interval '1 second' where organization_id='b1000000-0000-4000-8000-000000000001' and status='running';
set local role authenticated;
select set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000001',true);
do $recover$
declare org uuid:='b1000000-0000-4000-8000-000000000001';r jsonb;j uuid;req uuid;p jsonb;i int;
begin
 select id into strict j from public.ocr_queue_health where organization_id=org and queue_state='expired';
 r:=public.ocr_command(org,gen_random_uuid(),'ocr.recover','{}');
 if r->>'count'<>'1' or not exists(select 1 from public.ocr_attempts where job_id=j and attempt_no=1 and outcome='interrupted' and finished_at is not null) then raise exception 'recovery history missing';end if;
 begin perform public.ocr_command(org,'e7100000-0000-4000-8000-000000000001','ocr.claim','{}');raise exception 'stale claim replay accepted';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000002',true);
 for i in 1..2 loop
  r:=public.ocr_command(org,gen_random_uuid(),'ocr.claim','{}');
  if r->>'status' is distinct from 'running' then raise exception 'ready job not claimable';end if;
  p:=jsonb_build_object('id',r->>'id','lease_token',r->>'lease_token','sha256',r->>'sha256','engine_version','synthetic fixture','page_count',1,'mean_word_confidence',90,'raw_text','Cantidad: 20','proposals','{"quantity":{"value":"20","source":"Cantidad: 20"}}'::jsonb,'warnings','[]'::jsonb);
  req:=gen_random_uuid();perform public.ocr_command(org,req,'ocr.complete',p);
  if public.command_receipt(org,req,'ocr.complete',p)->>'status' is distinct from 'confirmed' then raise exception 'completion receipt mismatch';end if;
 end loop;
 if not exists(select 1 from public.ocr_attempts where job_id=j and attempt_no=2 and outcome='review') then raise exception 'second attempt missing';end if;
 perform set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000001',true);
 begin perform public.ocr_command(org,gen_random_uuid(),'ocr.review',jsonb_build_object('id',j,'decision','approved','corrected_fields','{"quantity":"20"}'::jsonb,'reason','Revisión por trabajador anterior'));raise exception 'prior worker review accepted';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000004',true);
 perform public.ocr_command(org,gen_random_uuid(),'ocr.review',jsonb_build_object('id',j,'decision','approved','corrected_fields','{"quantity":"20"}'::jsonb,'reason','Revisión independiente'));
 perform set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000003',true);
 if exists(select 1 from public.ocr_attempts where organization_id=org) or exists(select 1 from public.ocr_queue_health where organization_id=org) then raise exception 'tenant leak';end if;
end $recover$;
reset role;
select 'PASS: atomic OCR batches, expired recovery, attempt histories and independent review' as result;
rollback;