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
set local role authenticated;
select set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000001',true);
do $$
declare org uuid:='b1000000-0000-4000-8000-000000000001'; other_org uuid:='b1000000-0000-4000-8000-000000000002';
 branch uuid:='c1000000-0000-4000-8000-000000000001'; supplier uuid:='d1000000-0000-4000-8000-000000000001';
 customer uuid:='d1000000-0000-4000-8000-000000000002'; driver uuid:='d1000000-0000-4000-8000-000000000003';
 vehicle uuid:='e1000000-0000-4000-8000-000000000001'; product uuid:='f1000000-0000-4000-8000-000000000001'; presentation uuid:='f2000000-0000-4000-8000-000000000001';
 k uuid:=gen_random_uuid(); p jsonb; r jsonb; purchase uuid; purchase_line uuid; lot uuid; sale uuid; sale_line uuid; trip uuid; item uuid; expected_failure boolean;
begin
 p:=jsonb_build_object('branch_id',branch,'supplier_id',supplier,'modality','direct','pricing','fixed','business_date',current_date,'lines',jsonb_build_array(jsonb_build_object('product_id',product,'presentation_id',presentation,'quantity','100','unit_price','60000')));
 r:=public.execute_operation(org,k,'purchase.create',p);
 purchase:=(r->>'id')::uuid; purchase_line:=(r->'line_ids'->>0)::uuid;
 if public.execute_operation(org,k,'purchase.create',p) is distinct from r then raise exception 'FAIL replay'; end if;
 expected_failure:=false;
 begin perform public.execute_operation(org,k,'purchase.create',p||'{"reference":"different"}'); exception when unique_violation then expected_failure:=true; end;
 if not expected_failure then raise exception 'FAIL changed replay'; end if;
 expected_failure:=false;
 begin perform public.execute_operation(other_org,gen_random_uuid(),'purchase.create',p); exception when insufficient_privilege then expected_failure:=true; end;
 if not expected_failure then raise exception 'FAIL cross tenant command'; end if;
 expected_failure:=false;
 begin insert into public.purchase_lines(organization_id,purchase_id,product_id,presentation_id,ordered_qty) values(org,purchase,product,presentation,1); exception when insufficient_privilege then expected_failure:=true; end;
 if not expected_failure then raise exception 'FAIL direct insert'; end if;
 r:=public.execute_operation(org,gen_random_uuid(),'stock.receive',jsonb_build_object('purchase_line_id',purchase_line,'quantity','100','weight_kg','4900','lot_code','TEST-LOT'));
 lot:=(r->>'id')::uuid;
 expected_failure:=false;
 begin perform public.execute_operation(org,gen_random_uuid(),'stock.receive',jsonb_build_object('purchase_line_id',purchase_line,'quantity','1','weight_kg','50','lot_code','TEST-OVER')); exception when raise_exception then if sqlerrm='receipt exceeds purchase' then expected_failure:=true; else raise; end if; end;
 if not expected_failure then raise exception 'FAIL over receipt'; end if;
 perform public.execute_operation(org,gen_random_uuid(),'purchase.close',jsonb_build_object('id',purchase));
 r:=public.execute_operation(org,gen_random_uuid(),'sale.create',jsonb_build_object('customer_id',customer,'pricing','fixed','business_date',current_date,'lines',jsonb_build_array(jsonb_build_object('product_id',product,'presentation_id',presentation,'quantity','100','unit_price','80000'))));
 sale:=(r->>'id')::uuid; sale_line:=(r->'line_ids'->>0)::uuid;
 perform set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000002',true);
 if (public.operation_context(org)->'pending_sales'->0->>'id') is distinct from sale_line::text or (public.operation_context(org)->'pending_sales'->0 ? 'unit_price') then raise exception 'FAIL price-free projection'; end if;
 if exists(select 1 from public.purchase_lines where organization_id=org) or exists(select 1 from public.sale_lines where organization_id=org) then raise exception 'FAIL logistics price visibility'; end if;
 expected_failure:=false;
 begin perform public.execute_operation(org,k,'purchase.create',p); exception when insufficient_privilege then expected_failure:=true; end;
 if not expected_failure then raise exception 'FAIL logistics purchase command'; end if;
 p:=jsonb_build_object('branch_id',branch,'driver_id',driver,'vehicle_id',vehicle,'scheduled_date',current_date,'stops',jsonb_build_array(jsonb_build_object('customer_id',customer,'destination','Bogotá test','contact_name','Receptor ficticio','contact_phone','000','unloading_rate','800','unloading_unit','bag','items',jsonb_build_array(jsonb_build_object('sale_line_id',sale_line,'lot_id',lot,'quantity','100','weight_kg','4900')))));
 r:=public.execute_operation(org,gen_random_uuid(),'dispatch.create',p);
 trip:=(r->>'id')::uuid;
 if not exists(select 1 from public.stock_lots where id=lot and reserved_qty=100 and reserved_kg=4900 and on_hand_qty=100) then raise exception 'FAIL reserve'; end if;
 expected_failure:=false;
 begin perform public.execute_operation(org,gen_random_uuid(),'dispatch.create',p); exception when unique_violation then expected_failure:=true; when sqlstate '22023' then if sqlerrm='dispatch resource schedule conflict' then expected_failure:=true;else raise;end if; end;
 if not expected_failure then raise exception 'FAIL active assignment'; end if;
 perform public.execute_operation(org,gen_random_uuid(),'dispatch.cancel',jsonb_build_object('id',trip,'reason','test cancellation'));
 if not exists(select 1 from public.stock_lots where id=lot and reserved_qty=0 and on_hand_qty=100) then raise exception 'FAIL release'; end if;
 r:=public.execute_operation(org,gen_random_uuid(),'dispatch.create',p); trip:=(r->>'id')::uuid;
 perform public.execute_operation(org,gen_random_uuid(),'dispatch.depart',jsonb_build_object('id',trip));
 if not exists(select 1 from public.stock_lots where id=lot and reserved_qty=0 and on_hand_qty=0 and on_hand_kg=0) then raise exception 'FAIL shipment'; end if;
 select id into strict item from public.dispatch_items where dispatch_id=trip;
 expected_failure:=false;
 begin perform public.execute_operation(org,gen_random_uuid(),'dispatch.deliver',jsonb_build_object('id',trip,'item_id',item,'accepted_qty','99','rejected_qty','0','missing_qty','0','receiver_name','Test')); exception when raise_exception then if sqlerrm='delivery quantities must reconcile' then expected_failure:=true; else raise; end if; end;
 if not expected_failure then raise exception 'FAIL invalid delivery'; end if;
 perform public.execute_operation(org,gen_random_uuid(),'dispatch.deliver',jsonb_build_object('id',trip,'item_id',item,'accepted_qty','98','rejected_qty','1','missing_qty','1','receiver_name','Test','notes','Diferencias ficticias'));
 if not exists(select 1 from public.dispatches where id=trip and status='delivered_with_exceptions') then raise exception 'FAIL exception status'; end if;
 if (select count(*) from public.stock_movements where lot_id=lot)<>5 then raise exception 'FAIL movement count'; end if;
 perform set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000001',true);
 expected_failure:=false;
 begin perform public.execute_operation(org,gen_random_uuid(),'sale.close',jsonb_build_object('id',sale)); exception when raise_exception then if sqlerrm='sale has undelivered or unresolved quantities' then expected_failure:=true; else raise; end if; end;
 if not expected_failure then raise exception 'FAIL sale closure'; end if;
 perform set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000003',true);
 expected_failure:=false;
 begin perform public.operation_context(org); exception when insufficient_privilege then expected_failure:=true; end;
 if not expected_failure then raise exception 'FAIL cross tenant projection'; end if;
 if exists(select 1 from public.dispatches where organization_id=org) or exists(select 1 from public.stock_lots where organization_id=org) then raise exception 'FAIL cross tenant read'; end if;
end $$;
reset role;
insert into public.evidence_files(id,organization_id,category,dispatch_id,original_name,mime_type,byte_size,declared_sha256,captured_on,purpose,status,created_by,submitted_at,verified_at,reviewed_by,reviewed_at)
select 'd3000000-0000-4000-8000-000000000001',organization_id,'delivery_proof',id,'fixture.png','image/png',100,repeat('a',64),current_date,'OCR synthetic fixture','approved','a1000000-0000-4000-8000-000000000002',now(),now(),'a1000000-0000-4000-8000-000000000001',now() from public.dispatches where organization_id='b1000000-0000-4000-8000-000000000001' and status='delivered_with_exceptions';
set local role authenticated;
select set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000002',true);
do $$
declare org uuid:='b1000000-0000-4000-8000-000000000001'; eid uuid:='d3000000-0000-4000-8000-000000000001'; job uuid; k uuid:=gen_random_uuid(); r jsonb; claim jsonb; payload jsonb; failed boolean;
begin
 r:=public.ocr_command(org,k,'ocr.enqueue',jsonb_build_object('evidence_id',eid));job:=(r->>'id')::uuid;
 if public.ocr_command(org,k,'ocr.enqueue',jsonb_build_object('evidence_id',eid)) is distinct from r then raise exception 'FAIL enqueue replay';end if;
 failed:=false;begin perform public.ocr_command(org,gen_random_uuid(),'ocr.enqueue',jsonb_build_object('evidence_id',eid));exception when unique_violation then failed:=true;end;if not failed then raise exception 'FAIL duplicate';end if;
 claim:=public.ocr_command(org,gen_random_uuid(),'ocr.claim','{}');
 if claim->>'id'<>job::text or claim->>'lease_token' is null then raise exception 'FAIL claim';end if;
 if public.ocr_command(org,gen_random_uuid(),'ocr.claim','{}')->>'status'<>'empty' then raise exception 'FAIL duplicate claim';end if;
 if has_column_privilege('authenticated','public.ocr_jobs','lease_token','SELECT') then raise exception 'FAIL lease exposure';end if;
 payload:=jsonb_build_object('id',job,'lease_token',claim->>'lease_token','sha256',repeat('a',64),'engine_version','synthetic-test','page_count',1,'mean_word_confidence',88,'raw_text','Cantidad: 98','proposals',jsonb_build_object('quantity',jsonb_build_object('value','98','confidence',88,'source','Cantidad: 98')),'warnings','[]'::jsonb);
 failed:=false;begin perform public.ocr_command(org,gen_random_uuid(),'ocr.complete',payload||jsonb_build_object('lease_token',gen_random_uuid()));exception when insufficient_privilege then failed:=true;end;if not failed then raise exception 'FAIL invalid lease';end if;
 failed:=false;begin perform public.ocr_command(org,gen_random_uuid(),'ocr.complete',payload||jsonb_build_object('sha256',repeat('b',64)));exception when raise_exception then if sqlerrm='OCR evidence digest mismatch' then failed:=true;else raise;end if;end;if not failed then raise exception 'FAIL digest';end if;
 k:=gen_random_uuid();r:=public.ocr_command(org,k,'ocr.complete',payload);
 if public.ocr_command(org,k,'ocr.complete',payload) is distinct from r then raise exception 'FAIL complete replay';end if;
 failed:=false;begin perform public.ocr_command(org,gen_random_uuid(),'ocr.review',jsonb_build_object('id',job,'decision','approved','corrected_fields',jsonb_build_object('quantity','98'),'reason','Synthetic review'));exception when insufficient_privilege then failed:=true;end;if not failed then raise exception 'FAIL self review';end if;
 perform set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000001',true);
 perform public.ocr_command(org,gen_random_uuid(),'ocr.review',jsonb_build_object('id',job,'decision','approved','corrected_fields',jsonb_build_object('quantity','97'),'reason','Correction of synthetic data'));
 if not exists(select 1 from public.ocr_review_queue where id=job and status='approved' and reviewed) or not exists(select 1 from public.ocr_reviews where job_id=job and corrected_fields->>'quantity'='97') or not exists(select 1 from public.ocr_results where job_id=job and proposals->'quantity'->>'value'='98') then raise exception 'FAIL reviewed snapshot';end if;
 if not exists(select 1 from public.delivery_results where organization_id=org and accepted_qty=98) then raise exception 'FAIL operational mutation';end if;
 perform set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000003',true);
 if exists(select 1 from public.ocr_review_queue where organization_id=org) or exists(select 1 from public.ocr_results where organization_id=org) then raise exception 'FAIL isolation';end if;
end $$;
reset role;
select 'PASS: OCR queue, duplicate prevention, lease secrecy, digest mismatch, idempotency, independent correction, unchanged delivery and isolation' as result;
rollback;