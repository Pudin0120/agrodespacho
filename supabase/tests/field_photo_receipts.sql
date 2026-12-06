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

do $prepare$
declare org uuid:='b1000000-0000-4000-8000-000000000001';actor uuid:=auth.uid();branch uuid:='c1000000-0000-4000-8000-000000000001';product uuid:='f1000000-0000-4000-8000-000000000001';presentation uuid:='f2000000-0000-4000-8000-000000000001';customer uuid:='d1000000-0000-4000-8000-000000000002';supplier uuid:='d1000000-0000-4000-8000-000000000001';driver uuid:='d1000000-0000-4000-8000-000000000003';vehicle uuid:='e1000000-0000-4000-8000-000000000001';lot uuid;line uuid;trip uuid;r jsonb;p jsonb;req uuid:='e7000000-0000-4000-8000-000000000001';req2 uuid:='e7000000-0000-4000-8000-000000000002';
begin
 r:=public.execute_operation(org,gen_random_uuid(),'purchase.create',jsonb_build_object('branch_id',branch,'supplier_id',supplier,'modality','direct','pricing','fixed','business_date',current_date,'lines',jsonb_build_array(jsonb_build_object('product_id',product,'presentation_id',presentation,'quantity','20','unit_price','50000'))));line:=(r->'line_ids'->>0)::uuid;
 r:=public.execute_operation(org,gen_random_uuid(),'stock.receive',jsonb_build_object('purchase_line_id',line,'quantity','20','weight_kg','1000','lot_code','FIELD-PHOTO'));lot:=(r->>'id')::uuid;
 r:=public.quick_dispatch(org,gen_random_uuid(),jsonb_build_object('branch_id',branch,'scheduled_date',current_date,'driver_id',driver,'vehicle_id',vehicle,'reference','FIELD-PHOTO-TEST','stops',jsonb_build_array(jsonb_build_object('customer_id',customer,'destination','Prueba','contact_name','Receptor','contact_phone','000','mode','new','pricing','fixed','items',jsonb_build_array(jsonb_build_object('lot_id',lot,'quantity','2','weight_kg','100','unit_price','80000'))))));trip:=(r->>'id')::uuid;
 if public.field_photo_receipt(org,req,actor,trip,'dispatch_photo',repeat('a',64),100,current_date)->>'status'<>'unknown' then raise exception 'unknown receipt incorrect';end if;
 p:=jsonb_build_object('category','dispatch_photo','target_id',trip,'previous_id',null,'original_name','campo-'||req::text||'.jpg','mime_type','image/jpeg','byte_size',100,'sha256',repeat('a',64),'captured_on',current_date,'expires_on',null,'purpose','Captura de campo');
 r:=public.evidence_command(org,req,'evidence.reserve',p);
 if public.field_photo_receipt(org,req,actor,trip,'dispatch_photo',repeat('a',64),100,current_date)->>'status'<>'reserved' then raise exception 'reservation incorrectly confirmed';end if;
 begin perform public.field_photo_receipt(org,req,actor,trip,'dispatch_photo',repeat('b',64),100,current_date);raise exception 'digest conflict accepted';exception when unique_violation then null;end;
 r:=public.evidence_command(org,req2,'evidence.reserve',p||jsonb_build_object('original_name','campo-'||req2::text||'.jpg','sha256',repeat('b',64)));
 perform public.evidence_command(org,gen_random_uuid(),'evidence.abandon',jsonb_build_object('id',r->>'id'));
 if public.field_photo_receipt(org,req2,actor,trip,'dispatch_photo',repeat('b',64),100,current_date)->>'status'<>'expired' then raise exception 'abandoned receipt incorrect';end if;
end $prepare$;
reset role;
-- Synthetic storage metadata exercises the existing verifier; no actual file is uploaded.
insert into storage.objects(bucket_id,name,metadata)
select 'agro-evidence',object_path,jsonb_build_object('size',byte_size,'mimetype',mime_type) from public.evidence_files where original_name='campo-e7000000-0000-4000-8000-000000000001.jpg';
select public.evidence_verify_upload(organization_id,id,created_by,declared_sha256,byte_size,mime_type) from public.evidence_files where original_name='campo-e7000000-0000-4000-8000-000000000001.jpg';
set local role authenticated;
select set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000001',true);
do $check$
declare org uuid:='b1000000-0000-4000-8000-000000000001';actor uuid:=auth.uid();req uuid:='e7000000-0000-4000-8000-000000000001';trip uuid;photo uuid;r jsonb;
begin
 select id into strict trip from public.dispatches where organization_id=org and reference='FIELD-PHOTO-TEST';
 r:=public.field_photo_receipt(org,req,actor,trip,'dispatch_photo',repeat('a',64),100,current_date);photo:=(r->>'id')::uuid;
 if r->>'status'<>'committed' or r->>'review_status'<>'submitted' then raise exception 'verified upload not confirmed';end if;
 perform set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000004',true);
 perform public.evidence_command(org,gen_random_uuid(),'evidence.approve',jsonb_build_object('id',photo,'reason','Revisión independiente'));
 begin perform public.field_photo_receipt(org,req,auth.uid(),trip,'dispatch_photo',repeat('a',64),100,current_date);raise exception 'another actor recovered receipt';exception when unique_violation then null;end;
 perform set_config('request.jwt.claim.sub',actor::text,true);
 if public.field_photo_receipt(org,req,actor,trip,'dispatch_photo',repeat('a',64),100,current_date)->>'review_status'<>'approved' then raise exception 'review status missing';end if;
 perform set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000003',true);
 begin perform public.field_photo_receipt(org,req,auth.uid(),trip,'dispatch_photo',repeat('a',64),100,current_date);raise exception 'tenant leak';exception when insufficient_privilege then null;end;
end $check$;
reset role;
select 'PASS: field photo receipt distinguishes verified upload, pending reservation, expiry, conflicts and tenant isolation' as result;
rollback;