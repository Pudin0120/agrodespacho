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
update public.branches set address='Bodega ficticia',municipality='Tunja' where id='c1000000-0000-4000-8000-000000000001';
update public.driver_profiles set license_expires_on=current_date+365 where party_id='d1000000-0000-4000-8000-000000000003';
update public.vehicles set owner_party_id='d1000000-0000-4000-8000-000000000003' where id='e1000000-0000-4000-8000-000000000001';
set local role authenticated;
select set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000001',true);

do $check$
declare org uuid:='b1000000-0000-4000-8000-000000000001';owner_id uuid:='a1000000-0000-4000-8000-000000000001';outsider uuid:='a1000000-0000-4000-8000-000000000003';branch uuid:='c1000000-0000-4000-8000-000000000001';product uuid:='f1000000-0000-4000-8000-000000000001';presentation uuid:='f2000000-0000-4000-8000-000000000001';customer uuid:='d1000000-0000-4000-8000-000000000002';supplier uuid:='d1000000-0000-4000-8000-000000000001';driver uuid:='d1000000-0000-4000-8000-000000000003';vehicle uuid:='e1000000-0000-4000-8000-000000000001';today date:=(now() at time zone 'America/Bogota')::date;lot_key uuid;line_key uuid;t1 uuid;t2 uuid;block_key uuid;r jsonb;p jsonb;req uuid;i record;reviewer uuid:='a1000000-0000-4000-8000-000000000004';packet uuid;closure uuid;stop_key uuid;item_key uuid;mapping jsonb;second_mapping jsonb;initial_req uuid:=gen_random_uuid(); m jsonb; direct_info jsonb;
begin
 r:=public.execute_operation(org,gen_random_uuid(),'purchase.create',jsonb_build_object('branch_id',branch,'supplier_id',supplier,'modality','direct','pricing','fixed','business_date',today,'lines',jsonb_build_array(jsonb_build_object('product_id',product,'presentation_id',presentation,'quantity','20','unit_price','50000'))));line_key:=(r->'line_ids'->>0)::uuid;
 r:=public.execute_operation(org,gen_random_uuid(),'stock.receive',jsonb_build_object('purchase_line_id',line_key,'quantity','20','weight_kg','1000','lot_code','AGENDA-TEST'));lot_key:=(r->>'id')::uuid;
 p:=jsonb_build_object('branch_id',branch,'scheduled_date',today,'driver_id',driver,'vehicle_id',vehicle,'stops',jsonb_build_array(jsonb_build_object('customer_id',customer,'destination','Prueba','contact_name','Receptor','contact_phone','000','mode','new','pricing','fixed','items',jsonb_build_array(jsonb_build_object('lot_id',lot_key,'quantity','2','weight_kg','100','unit_price','80000')))));
 r:=public.quick_dispatch(org,gen_random_uuid(),p);t1:=(r->>'id')::uuid;

 perform public.transport_compliance_command(org,gen_random_uuid(),'rndc.configure','{"revision":0,"require_review":true,"reason":"Requisito de prueba"}');
 begin perform public.execute_operation(org,gen_random_uuid(),'dispatch.depart',jsonb_build_object('id',t1));raise exception 'unreviewed departure accepted';exception when sqlstate '22023' then if sqlerrm<>'reviewed transport packet required' then raise;end if;end;
 select id into strict stop_key from public.dispatch_stops where dispatch_id=t1;
 mapping:=jsonb_build_object('mode','public_intermunicipal','origin_code','15001','carrier_nit','900000000','carrier_name','Transportadora ficticia','carrier_authorization','Habilitación ficticia','manifest_reference','TEST-MAN-001','manifest_evidence','Soporte ficticio','stops',jsonb_build_array(jsonb_build_object('stop_id',stop_key,'destination_code','15001','document_reference','TEST-REM-001','evidence_reference','Remesa ficticia')));
 begin perform public.transport_compliance_command(org,gen_random_uuid(),'rndc.prepare',jsonb_build_object('dispatch_id',t1,'mapping',mapping));raise exception 'municipal scope accepted';exception when sqlstate '22023' then if sqlerrm<>'municipal transport requires separate regulatory workflow' then raise;end if;end;

 direct_info:=jsonb_build_object('reference','DIRECT-TEST-001','evidence_reference','Registro sintético','soat_evidence','SOAT sintético','rtm_evidence','RTM sintética','eligibility_evidence','Origen rural y destino urbano sintéticos','rural_origin',true,'urban_destination',true,'fresh_unprocessed',true,'public_vehicle',true,'reported_at',to_char((clock_timestamp()-interval '2 hours') at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS')||'Z','first_loading_at',to_char((clock_timestamp()-interval '1 hour') at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS')||'Z','products',jsonb_build_array(jsonb_build_object('product_id',product,'hs_code','070190','evidence_reference','Clasificación sintética papa fresca')));
 m:=jsonb_build_object('mode','direct_agro','origin_code','15001','direct',direct_info,'stops',jsonb_build_array(jsonb_build_object('stop_id',stop_key,'destination_code','15238','document_reference','DIRECT-TEST-001','evidence_reference','Soporte de registro')));
 begin perform public.transport_compliance_command(org,gen_random_uuid(),'rndc.prepare',jsonb_build_object('dispatch_id',t1,'mapping',jsonb_set(m,'{direct,rural_origin}','false')));raise exception 'urban origin accepted';exception when sqlstate '22023' then if sqlerrm<>'direct agro eligibility evidence required' then raise;end if;end;
 begin perform public.transport_compliance_command(org,gen_random_uuid(),'rndc.prepare',jsonb_build_object('dispatch_id',t1,'mapping',jsonb_set(m,'{direct,products,0,hs_code}','"071010"')));raise exception 'nonfresh code accepted';exception when sqlstate '22023' then if sqlerrm<>'direct agro limited to reviewed fresh vegetable classifications' then raise;end if;end;
 begin perform public.transport_compliance_command(org,gen_random_uuid(),'rndc.prepare',jsonb_build_object('dispatch_id',t1,'mapping',jsonb_set(m,'{direct,reported_at}',direct_info->'first_loading_at')));raise exception 'late registry accepted';exception when sqlstate '22023' then if sqlerrm<>'direct registration must precede first loading' then raise;end if;end;
 r:=public.transport_compliance_command(org,gen_random_uuid(),'rndc.prepare',jsonb_build_object('dispatch_id',t1,'mapping',m));packet:=(r->>'id')::uuid;
 if not exists(select 1 from public.transport_compliance_packets where id=packet and mode='direct_agro' and direct_reference='DIRECT-TEST-001' and manifest_reference is null and carrier_nit is null and contingency_id is null and payload->'official_document'='false'::jsonb) then raise exception 'direct packet mismatch';end if;
 perform set_config('request.jwt.claim.sub',reviewer::text,true);
 perform public.transport_compliance_command(org,gen_random_uuid(),'rndc.review',jsonb_build_object('id',packet,'decision','approved','note','Soportes directos revisados'));
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 r:=public.quick_dispatch(org,gen_random_uuid(),p||jsonb_build_object('scheduled_date',today+1));t2:=(r->>'id')::uuid;
 select id into strict stop_key from public.dispatch_stops where dispatch_id=t2;
 begin perform public.transport_compliance_command(org,gen_random_uuid(),'rndc.prepare',jsonb_build_object('dispatch_id',t2,'mapping',jsonb_set(m,'{stops,0,stop_id}',to_jsonb(stop_key))));raise exception 'direct registration reused';exception when unique_violation then null;end;
 perform public.execute_operation(org,gen_random_uuid(),'dispatch.depart',jsonb_build_object('id',t1));
 select id into strict item_key from public.dispatch_items where dispatch_id=t1;
 perform public.execute_operation(org,gen_random_uuid(),'dispatch.deliver',jsonb_build_object('id',t1,'item_id',item_key,'accepted_qty','2','rejected_qty','0','missing_qty','0','receiver_name','Receptor ficticio','notes','Entrega completa'));
 select id into strict stop_key from public.dispatch_stops where dispatch_id=t1;
 r:=public.transport_compliance_command(org,gen_random_uuid(),'rndc.close_prepare',jsonb_build_object('packet_id',packet,'mapping',jsonb_build_object('closure_reference','DIRECT-CLOSE-001','evidence_reference','Finalización sintética','stops',jsonb_build_array(jsonb_build_object('stop_id',stop_key,'completion_reference','DIRECT-CLOSE-001','evidence_reference','Sitio de descargue sintético')))));closure:=(r->>'id')::uuid;
 perform set_config('request.jwt.claim.sub',reviewer::text,true);
 perform public.transport_compliance_command(org,gen_random_uuid(),'rndc.close_review',jsonb_build_object('id',closure,'decision','approved','note','Finalización revisada'));
 if not exists(select 1 from public.transport_compliance_status where dispatch_id=t1 and readiness='completion_reviewed') then raise exception 'direct closure mismatch';end if;
 perform set_config('request.jwt.claim.sub',outsider::text,true);
 if exists(select 1 from public.transport_compliance_packets where id=packet) then raise exception 'direct tenant leak';end if;
end $check$;
select 'PASS: direct agricultural eligibility, dates, duplicate prevention, departure and closure' as result;
rollback;
