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
set local role authenticated;
select set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000001',true);

do $check$
declare org uuid:='b1000000-0000-4000-8000-000000000001';owner_id uuid:='a1000000-0000-4000-8000-000000000001';outsider uuid:='a1000000-0000-4000-8000-000000000003';branch uuid:='c1000000-0000-4000-8000-000000000001';product uuid:='f1000000-0000-4000-8000-000000000001';presentation uuid:='f2000000-0000-4000-8000-000000000001';customer uuid:='d1000000-0000-4000-8000-000000000002';supplier uuid:='d1000000-0000-4000-8000-000000000001';driver uuid:='d1000000-0000-4000-8000-000000000003';vehicle uuid:='e1000000-0000-4000-8000-000000000001';today date:=(now() at time zone 'America/Bogota')::date;lot_key uuid;line_key uuid;t1 uuid;t2 uuid;block_key uuid;r jsonb;p jsonb;req uuid;i record;reviewer uuid:='a1000000-0000-4000-8000-000000000004';packet uuid;closure uuid;stop_key uuid;item_key uuid;mapping jsonb;second_mapping jsonb;initial_req uuid:=gen_random_uuid(); incident uuid; report_id uuid; started timestamptz:=clock_timestamp()-interval '3 hours'; recovered timestamptz:=clock_timestamp()-interval '1 hour'; report_payload jsonb; report_result jsonb; report_req uuid:=gen_random_uuid();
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

 mapping:=mapping||'{"mode":"public_municipal"}';
 begin perform public.transport_compliance_command(org,gen_random_uuid(),'rndc.prepare',jsonb_build_object('dispatch_id',t1,'mapping',jsonb_set(mapping,'{stops,0,destination_code}','"15238"')));raise exception 'municipal outside origin accepted';exception when sqlstate '22023' then if sqlerrm<>'municipal destination outside origin' then raise;end if;end;
 r:=public.transport_compliance_command(org,gen_random_uuid(),'rndc.prepare',jsonb_build_object('dispatch_id',t1,'mapping',mapping));packet:=(r->>'id')::uuid;
 if not exists(select 1 from public.transport_compliance_packets where id=packet and mode='public_municipal' and contingency_id is null and payload->'official_document'='false'::jsonb) then raise exception 'municipal packet mismatch';end if;
 perform set_config('request.jwt.claim.sub',reviewer::text,true);
 perform public.transport_compliance_command(org,gen_random_uuid(),'rndc.review',jsonb_build_object('id',packet,'decision','approved','note','Municipal revisado'));
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 r:=public.quick_dispatch(org,gen_random_uuid(),p||jsonb_build_object('scheduled_date',today+1));t2:=(r->>'id')::uuid;
 select id into strict stop_key from public.dispatch_stops where dispatch_id=t2;
 second_mapping:=jsonb_set(jsonb_set(mapping,'{stops,0,stop_id}',to_jsonb(stop_key)),'{stops,0,destination_code}','"15238"')||'{"mode":"public_intermunicipal"}';
 begin perform public.transport_compliance_command(org,gen_random_uuid(),'rndc.prepare',jsonb_build_object('dispatch_id',t2,'mapping',second_mapping));raise exception 'duplicate across modes accepted';exception when unique_violation then null;end;
 begin perform public.transport_compliance_command(org,gen_random_uuid(),'rndc.prepare',jsonb_build_object('dispatch_id',t2,'mapping',second_mapping||'{"manifest_reference":"TEST-OTHER"}'));raise exception 'duplicate remesa across modes accepted';exception when unique_violation then null;end;
 perform public.transport_compliance_command(org,gen_random_uuid(),'rndc.supersede',jsonb_build_object('id',packet,'note','Cambio a contingencia verificado'));
 begin perform public.rndc_contingency_command(org,gen_random_uuid(),'rndc_contingency.open',jsonb_build_object('started_at',to_char(started at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS')||'Z','cause','company_network','portal_unavailable',true,'webservice_unavailable',true,'source_reference','Prueba interna','evidence_reference','Soporte ficticio'));raise exception 'internal outage accepted';exception when sqlstate '22023' then null;end;
 begin perform public.rndc_contingency_command(org,gen_random_uuid(),'rndc_contingency.open',jsonb_build_object('started_at',to_char(started at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS')||'Z','cause','ministry_infrastructure','portal_unavailable',false,'webservice_unavailable',true,'source_reference','Prueba interna','evidence_reference','Soporte ficticio'));raise exception 'alternative channel ignored';exception when sqlstate '22023' then null;end;
 r:=public.rndc_contingency_command(org,gen_random_uuid(),'rndc_contingency.open',jsonb_build_object('started_at',to_char(started at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS')||'Z','cause','ministry_infrastructure','portal_unavailable',true,'webservice_unavailable',true,'source_reference','Comunicado sintético','evidence_reference','Soporte sintético'));incident:=(r->>'id')::uuid;
 mapping:=mapping||jsonb_build_object('contingency_id',incident,'manifest_reference','PROV-MAN-001');
 begin perform public.transport_compliance_command(org,gen_random_uuid(),'rndc.prepare',jsonb_build_object('dispatch_id',t1,'mapping',mapping));raise exception 'draft contingency accepted';exception when sqlstate '22023' then if sqlerrm<>'reviewed ministry contingency required' then raise;end if;end;
 begin perform public.rndc_contingency_command(org,gen_random_uuid(),'rndc_contingency.review',jsonb_build_object('id',incident,'decision','active','note','Revisión propia'));raise exception 'self activation accepted';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub',reviewer::text,true);
 perform public.rndc_contingency_command(org,gen_random_uuid(),'rndc_contingency.review',jsonb_build_object('id',incident,'decision','active','note','Ambos canales comprobados'));
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 r:=public.transport_compliance_command(org,gen_random_uuid(),'rndc.prepare',jsonb_build_object('dispatch_id',t1,'mapping',mapping));packet:=(r->>'id')::uuid;
 if not exists(select 1 from public.transport_compliance_packets where id=packet and contingency_id=incident) then raise exception 'contingency link missing';end if;
 perform set_config('request.jwt.claim.sub',reviewer::text,true);
 perform public.transport_compliance_command(org,gen_random_uuid(),'rndc.review',jsonb_build_object('id',packet,'decision','approved','note','Soportes provisionales revisados'));
 perform public.rndc_contingency_command(org,gen_random_uuid(),'rndc_contingency.restore',jsonb_build_object('id',incident,'restored_at',to_char(recovered at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS')||'Z','evidence_reference','Restablecimiento sintético'));
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 begin perform public.execute_operation(org,gen_random_uuid(),'dispatch.depart',jsonb_build_object('id',t1));raise exception 'departure without regularization accepted';exception when sqlstate '22023' then if sqlerrm<>'contingency restored; regularize before departure' then raise;end if;end;
 select id into strict stop_key from public.dispatch_stops where dispatch_id=t1;
 report_payload:=jsonb_build_object('packet_id',packet,'submitted_at',to_char(clock_timestamp() at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS')||'Z','official_manifest_reference','OFF-MAN-001','evidence_reference','Reporte sintético','official_stops',jsonb_build_array(jsonb_build_object('stop_id',stop_key,'official_reference','OFF-REM-001','evidence_reference','Remesa sintética')));
 report_result:=public.rndc_contingency_command(org,report_req,'rndc_contingency.report',report_payload);report_id:=(report_result->>'id')::uuid;
 if public.rndc_contingency_command(org,report_req,'rndc_contingency.report',report_payload)<>report_result then raise exception 'report replay failed';end if;
 begin perform public.rndc_contingency_command(org,gen_random_uuid(),'rndc_contingency.report_review',jsonb_build_object('id',report_id,'decision','approved','note','Revisión propia'));raise exception 'self report approval accepted';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub',reviewer::text,true);
 perform public.rndc_contingency_command(org,gen_random_uuid(),'rndc_contingency.report_review',jsonb_build_object('id',report_id,'decision','approved','note','Constancia revisada'));
 if not exists(select 1 from public.rndc_contingency_worklist where packet_id=packet and readiness='reported_on_time' and deadline_at=restored_at+interval '48 hours') then raise exception 'deadline mismatch';end if;
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 begin perform public.transport_compliance_command(org,gen_random_uuid(),'rndc.prepare',jsonb_build_object('dispatch_id',t2,'mapping',second_mapping||'{"manifest_reference":"OFF-MAN-001"}'));raise exception 'official manifest reused';exception when unique_violation then null;end;
 perform public.execute_operation(org,gen_random_uuid(),'dispatch.depart',jsonb_build_object('id',t1));
 select id into strict item_key from public.dispatch_items where dispatch_id=t1;
 perform public.execute_operation(org,gen_random_uuid(),'dispatch.deliver',jsonb_build_object('id',t1,'item_id',item_key,'accepted_qty','2','rejected_qty','0','missing_qty','0','receiver_name','Receptor ficticio','notes','Entrega completa'));
 r:=public.transport_compliance_command(org,gen_random_uuid(),'rndc.close_prepare',jsonb_build_object('packet_id',packet,'mapping',jsonb_build_object('closure_reference','OFF-CUMP-001','evidence_reference','Soporte cierre ficticio','stops',jsonb_build_array(jsonb_build_object('stop_id',stop_key,'completion_reference','OFF-CUMP-REM-001','evidence_reference','Entrega ficticia')))));closure:=(r->>'id')::uuid;
 perform set_config('request.jwt.claim.sub',reviewer::text,true);
 perform public.transport_compliance_command(org,gen_random_uuid(),'rndc.close_review',jsonb_build_object('id',closure,'decision','approved','note','Cierre comprobado'));
 perform set_config('request.jwt.claim.sub',outsider::text,true);
 if exists(select 1 from public.rndc_contingencies where id=incident) or exists(select 1 from public.rndc_regularizations where id=report_id) or exists(select 1 from public.rndc_contingency_worklist where packet_id=packet) then raise exception 'tenant leak';end if;
 begin perform public.rndc_contingency_command(org,gen_random_uuid(),'rndc_contingency.restore',jsonb_build_object('id',incident,'restored_at',report_payload->>'submitted_at','evidence_reference','Intento externo'));raise exception 'cross tenant mutation';exception when insufficient_privilege then null;end;
end $check$;
rollback;
