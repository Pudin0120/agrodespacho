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

do $check$
declare org uuid:='b1000000-0000-4000-8000-000000000001';owner_id uuid:='a1000000-0000-4000-8000-000000000001';logistics_id uuid:='a1000000-0000-4000-8000-000000000002';admin_id uuid:='a1000000-0000-4000-8000-000000000004';outsider uuid:='a1000000-0000-4000-8000-000000000003';branch uuid:='c1000000-0000-4000-8000-000000000001';product uuid:='f1000000-0000-4000-8000-000000000001';presentation uuid:='f2000000-0000-4000-8000-000000000001';customer uuid:='d1000000-0000-4000-8000-000000000002';supplier uuid:='d1000000-0000-4000-8000-000000000001';driver uuid:='d1000000-0000-4000-8000-000000000003';vehicle uuid:='e1000000-0000-4000-8000-000000000001';today date:=current_date;lot_key uuid;line_key uuid;count_key uuid;trip_key uuid;item_key uuid;delivery_key uuid;t1 uuid;t2 uuid;req uuid;r jsonb;w jsonb;
begin
 perform public.weighing_command(org,gen_random_uuid(),'weighing.configure','{"revision":0,"tolerance_kg":"2.5"}');
 r:=public.execute_operation(org,gen_random_uuid(),'purchase.create',jsonb_build_object('branch_id',branch,'supplier_id',supplier,'modality','direct','pricing','fixed','business_date',today,'lines',jsonb_build_array(jsonb_build_object('product_id',product,'presentation_id',presentation,'quantity','20','unit_price','50000'))));line_key:=(r->'line_ids'->>0)::uuid;
 r:=public.execute_operation(org,gen_random_uuid(),'stock.receive',jsonb_build_object('purchase_line_id',line_key,'quantity','20','weight_kg','1000','lot_code','WEIGH-TEST'));lot_key:=(r->>'id')::uuid;
 w:=jsonb_build_object('source_kind','receipt','source_id',lot_key,'previous_id',null,'measured_on',today,'scale_name','Báscula de prueba','ticket_reference','TEST-001','gross_kg','1102.125','tare_kg','100','note','Medición física de prueba');
 perform set_config('request.jwt.claim.sub',logistics_id::text,true);
 begin perform public.weighing_command(org,gen_random_uuid(),'weighing.record',w||'{"tare_kg":"1200"}');raise exception 'invalid tare accepted';exception when sqlstate '22023' then if sqlerrm<>'invalid weighing measurement' then raise;end if;end;
 begin perform public.weighing_command(org,gen_random_uuid(),'weighing.record',w||jsonb_build_object('evidence_id',gen_random_uuid()));raise exception 'unapproved evidence accepted';exception when sqlstate '22023' then if sqlerrm<>'weighing evidence not approved or mismatched' then raise;end if;end;
 req:=gen_random_uuid();r:=public.weighing_command(org,req,'weighing.record',w);t1:=(r->>'id')::uuid;
 if public.weighing_command(org,req,'weighing.record',w)<>r or public.command_receipt(org,req,'weighing.record',w)->>'status'<>'confirmed' then raise exception 'weighing replay failed';end if;
 if not exists(select 1 from public.weighing_ticket_status where id=t1 and net_kg=1002.125 and difference_kg=2.125 and within_tolerance and review_status='pending') then raise exception 'net or tolerance incorrect';end if;
 begin perform public.weighing_command(org,gen_random_uuid(),'weighing.record',w||jsonb_build_object('previous_id',t1));raise exception 'pending review bypassed';exception when sqlstate '22023' then if sqlerrm<>'weighing review pending' then raise;end if;end;
 begin perform public.weighing_command(org,gen_random_uuid(),'weighing.review',jsonb_build_object('id',t1,'decision','matched','note','Revisión sin autorización'));raise exception 'unauthorized review';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 perform public.weighing_command(org,gen_random_uuid(),'weighing.configure','{"revision":1,"tolerance_kg":"1"}');
 if not exists(select 1 from public.audit_events where organization_id=org and entity='weighing_policies' and record_key->>'revision'='2' and record_key->>'tolerance_kg'='1.000') then raise exception 'tolerance audit missing';end if;
 perform public.weighing_command(org,gen_random_uuid(),'weighing.review',jsonb_build_object('id',t1,'decision','matched','note','Tolerancia original verificada'));
 r:=public.weighing_command(org,gen_random_uuid(),'weighing.record',w||jsonb_build_object('previous_id',t1,'ticket_reference','TEST-002'));t2:=(r->>'id')::uuid;
 if not exists(select 1 from public.weighing_ticket_status where id=t1 and not current_ticket and tolerance_kg=2.5 and review_status='matched') or not exists(select 1 from public.weighing_ticket_status where id=t2 and current_ticket and tolerance_kg=1 and not within_tolerance) then raise exception 'history or policy snapshot incorrect';end if;
 begin perform public.weighing_command(org,gen_random_uuid(),'weighing.review',jsonb_build_object('id',t2,'decision','exception','note','Revisión propia'));raise exception 'self review accepted';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub',admin_id::text,true);
 begin perform public.weighing_command(org,gen_random_uuid(),'weighing.review',jsonb_build_object('id',t2,'decision','matched','note','Diferencia no conciliable'));raise exception 'out of tolerance matched';exception when sqlstate '22023' then if sqlerrm<>'weighing difference exceeds tolerance' then raise;end if;end;
 perform public.weighing_command(org,gen_random_uuid(),'weighing.review',jsonb_build_object('id',t2,'decision','exception','note','Diferencia para investigación'));
 perform set_config('request.jwt.claim.sub',logistics_id::text,true);
 r:=public.warehouse_command(org,gen_random_uuid(),'warehouse.count_record',jsonb_build_object('lot_id',lot_key,'counted_qty','20','counted_kg','999','note','Conteo físico de prueba'));count_key:=(r->>'id')::uuid;
 r:=public.weighing_command(org,gen_random_uuid(),'weighing.record',w||jsonb_build_object('source_kind','count','source_id',count_key,'gross_kg','1099','ticket_reference','COUNT-1'));
 if not exists(select 1 from public.weighing_ticket_status where id=(r->>'id')::uuid and expected_kg=999 and net_kg=999) then raise exception 'count reference wrong';end if;
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 r:=public.quick_dispatch(org,gen_random_uuid(),jsonb_build_object('branch_id',branch,'scheduled_date',today,'driver_id',driver,'vehicle_id',vehicle,'stops',jsonb_build_array(jsonb_build_object('customer_id',customer,'destination','Prueba','contact_name','Receptor','contact_phone','000','mode','new','pricing','fixed','items',jsonb_build_array(jsonb_build_object('lot_id',lot_key,'quantity','2','weight_kg','100','unit_price','80000'))))));trip_key:=(r->>'id')::uuid;
 r:=public.weighing_command(org,gen_random_uuid(),'weighing.record',w||jsonb_build_object('source_kind','dispatch','source_id',trip_key,'gross_kg','200','ticket_reference','DISPATCH-1'));
 if not exists(select 1 from public.weighing_ticket_status where id=(r->>'id')::uuid and expected_kg=100 and net_kg=100) then raise exception 'dispatch reference wrong';end if;
 perform public.execute_operation(org,gen_random_uuid(),'dispatch.depart',jsonb_build_object('id',trip_key));
 select id into strict item_key from public.dispatch_items where dispatch_id=trip_key;
 perform public.execute_operation(org,gen_random_uuid(),'dispatch.deliver',jsonb_build_object('id',trip_key,'item_id',item_key,'accepted_qty','1','rejected_qty','0','missing_qty','1','receiver_name','Receptor','notes','Faltante de una unidad observado'));
 select id into strict delivery_key from public.delivery_results where item_id=item_key;
 r:=public.weighing_command(org,gen_random_uuid(),'weighing.record',w||jsonb_build_object('source_kind','delivery','source_id',delivery_key,'gross_kg','150','ticket_reference','DELIVERY-1'));
 if not exists(select 1 from public.weighing_ticket_status where id=(r->>'id')::uuid and expected_kg=100 and net_kg=50 and difference_kg=-50 and not within_tolerance) then raise exception 'delivery reference wrong';end if;
 if not exists(select 1 from public.stock_lots where id=lot_key and on_hand_qty=18 and on_hand_kg=900 and reserved_qty=0) or exists(select 1 from public.stock_corrections where organization_id=org) or exists(select 1 from public.integrity_findings where organization_id=org) then raise exception 'weighing changed stock or integrity';end if;
 perform set_config('request.jwt.claim.sub',outsider::text,true);
 if exists(select 1 from public.weighing_tickets where organization_id=org) or exists(select 1 from public.weighing_ticket_status where organization_id=org) or exists(select 1 from public.weighing_sources where organization_id=org) then raise exception 'tenant leak';end if;
 begin perform public.weighing_command(org,gen_random_uuid(),'weighing.record',w);raise exception 'unauthorized measurement';exception when insufficient_privilege then null;end;
end $check$;
reset role;
select 'PASS: weighing precision, policy snapshot, independent review, source reconciliation, stock and tenant isolation' as result;
rollback;