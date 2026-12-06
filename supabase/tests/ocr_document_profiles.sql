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
set local role authenticated;
select set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000002',true);
do $check$
declare org uuid:='b1000000-0000-4000-8000-000000000001';admin_id uuid:='a1000000-0000-4000-8000-000000000004';proof uuid:='e7000000-0000-4000-8000-000000000001';lot uuid;ticket uuid;job uuid;r jsonb;p jsonb;lease text;proposals jsonb;reviewed jsonb;
begin
 select id into strict lot from public.stock_lots where organization_id=org and lot_code='OCR-WEIGH-FIXTURE';
 r:=public.weighing_command(org,gen_random_uuid(),'weighing.record',jsonb_build_object('source_kind','receipt','source_id',lot,'measured_on',current_date,'scale_name','Báscula de prueba','ticket_reference','OCR-01','gross_kg','1100','tare_kg','100','evidence_id',proof,'note','Pesaje de prueba'));ticket:=(r->>'id')::uuid;
 r:=public.ocr_command(org,gen_random_uuid(),'ocr.enqueue',jsonb_build_object('evidence_id',proof));job:=(r->>'id')::uuid;
 r:=public.ocr_command(org,gen_random_uuid(),'ocr.claim','{}');lease:=r->>'lease_token';
 if r->>'id'<>job::text then raise exception 'wrong claim';end if;
 proposals:='{"gross_kg":{"value":"1100","confidence":97,"source":"Peso bruto: 1100"},"tare_kg":{"value":"100","confidence":96,"source":"Tara: 100"},"net_kg":{"value":"1000","confidence":95,"source":"Peso neto: 1000"}}';
 p:=jsonb_build_object('id',job,'lease_token',lease,'sha256',repeat('a',64),'engine_version','synthetic fixture','page_count',1,'mean_word_confidence',96,'raw_text','Peso bruto: 1100; Tara: 100; Peso neto: 1000','proposals',proposals,'warnings','[]'::jsonb);
 begin perform public.ocr_command(org,gen_random_uuid(),'ocr.complete',p||jsonb_build_object('proposals',proposals||'{"tax_amount":{"value":"20","source":"IVA: 20"}}'::jsonb));raise exception 'wrong category accepted';exception when sqlstate '22023' then if sqlerrm<>'OCR field not allowed for document category' then raise;end if;end;
 perform public.ocr_command(org,gen_random_uuid(),'ocr.complete',p);
 reviewed:='{"gross_kg":"1100","tare_kg":"100","net_kg":"1000"}';
 begin perform public.ocr_command(org,gen_random_uuid(),'ocr.review',jsonb_build_object('id',job,'decision','approved','corrected_fields',reviewed,'reason','Revisión propia'));raise exception 'self review accepted';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub',admin_id::text,true);
 begin perform public.ocr_command(org,gen_random_uuid(),'ocr.review',jsonb_build_object('id',job,'decision','approved','corrected_fields',reviewed||'{"net_kg":"1001"}','reason','Peso incoherente'));raise exception 'inconsistent reviewed weight accepted';exception when sqlstate '22023' then if sqlerrm<>'OCR reviewed weight arithmetic inconsistent' then raise;end if;end;
 perform public.ocr_command(org,gen_random_uuid(),'ocr.review',jsonb_build_object('id',job,'decision','approved','corrected_fields',reviewed,'reason','Original revisado'));
 if not exists(select 1 from public.ocr_weighing_comparison where ticket_id=ticket and job_id=job and extracted_net_kg=1000 and net_difference_kg=0 and comparison_status='within_tolerance') then raise exception 'comparison missing';end if;
 if (select on_hand_kg from public.stock_lots where id=lot)<>1000 then raise exception 'OCR changed inventory';end if;
 perform set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000003',true);
 if exists(select 1 from public.ocr_weighing_comparison where organization_id=org) then raise exception 'tenant leak';end if;
end $check$;
reset role;
select 'PASS: OCR profiles, independent weight review, evidence-linked comparison and tenant isolation' as result;
rollback;