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
declare org uuid:='b1000000-0000-4000-8000-000000000001';owner_id uuid:='a1000000-0000-4000-8000-000000000001';outsider uuid:='a1000000-0000-4000-8000-000000000003';branch uuid:='c1000000-0000-4000-8000-000000000001';product uuid:='f1000000-0000-4000-8000-000000000001';presentation uuid:='f2000000-0000-4000-8000-000000000001';customer uuid:='d1000000-0000-4000-8000-000000000002';supplier uuid:='d1000000-0000-4000-8000-000000000001';driver uuid:='d1000000-0000-4000-8000-000000000003';vehicle uuid:='e1000000-0000-4000-8000-000000000001';today date:=(now() at time zone 'America/Bogota')::date;lot_key uuid;line_key uuid;t1 uuid;t2 uuid;block_key uuid;r jsonb;p jsonb;req uuid;i record;reviewer uuid:='a1000000-0000-4000-8000-000000000004';packet uuid;closure uuid;stop_key uuid;item_key uuid;mapping jsonb;second_mapping jsonb;initial_req uuid:=gen_random_uuid(); cost_id uuid; cost_req uuid:=gen_random_uuid(); cost_payload jsonb; cost_result jsonb; contract_key uuid;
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
 mapping:=jsonb_set(mapping,'{stops,0,destination_code}','"15238"');
 r:=public.transport_compliance_command(org,initial_req,'rndc.prepare',jsonb_build_object('dispatch_id',t1,'mapping',mapping));packet:=(r->>'id')::uuid;
 if public.transport_compliance_command(org,initial_req,'rndc.prepare',jsonb_build_object('dispatch_id',t1,'mapping',mapping))<>r then raise exception 'replay mismatch';end if;
 begin perform public.transport_compliance_command(org,gen_random_uuid(),'rndc.review',jsonb_build_object('id',packet,'decision','approved','note','Revisión propia'));raise exception 'self review accepted';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub',reviewer::text,true);
 perform public.transport_compliance_command(org,gen_random_uuid(),'rndc.review',jsonb_build_object('id',packet,'decision','approved','note','Soportes comprobados'));
 perform set_config('request.jwt.claim.sub',owner_id::text,true);

 cost_payload:=jsonb_build_object('packet_id',packet,'phase','planned','consulted_on',today,'source_reference','Consulta sintética SICE-TAC','evidence_reference','Soporte sintético sin transmisión','efficient_cost','1000000.00','freight_amount','950000.00','vehicle_payment','1000000.00','loading_minutes','120','unloading_minutes','90','loading_wait_minutes','30','unloading_wait_minutes','15','note','Prueba de referencia aplicable');
 cost_result:=public.transport_cost_command(org,cost_req,'transport_cost.prepare',cost_payload);cost_id:=(cost_result->>'id')::uuid;
 if public.transport_cost_command(org,cost_req,'transport_cost.prepare',cost_payload)<>cost_result then raise exception 'cost replay mismatch';end if;
 begin perform public.transport_cost_command(org,cost_req,'transport_cost.prepare',cost_payload||'{"freight_amount":"1100000"}');raise exception 'changed payload accepted';exception when unique_violation then null;end;
 begin perform public.transport_cost_command(org,gen_random_uuid(),'transport_cost.review',jsonb_build_object('id',cost_id,'decision','approved','note','Revisión propia'));raise exception 'self approval accepted';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub',reviewer::text,true);
 begin perform public.transport_cost_command(org,gen_random_uuid(),'transport_cost.review',jsonb_build_object('id',cost_id,'decision','approved','note','Costo insuficiente'));raise exception 'below minimum approved';exception when sqlstate '22023' then if sqlerrm<>'amount below reviewed efficient cost' then raise;end if;end;
 perform public.transport_cost_command(org,gen_random_uuid(),'transport_cost.review',jsonb_build_object('id',cost_id,'decision','rejected','note','Diferencia documentada'));
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 begin perform public.transport_cost_command(org,gen_random_uuid(),'transport_cost.prepare',cost_payload||'{"loading_wait_minutes":"121"}');raise exception 'invalid waiting accepted';exception when check_violation then null;end;
 cost_payload:=cost_payload||'{"freight_amount":"1200000.00","vehicle_payment":"1050000.00"}';
 cost_result:=public.transport_cost_command(org,gen_random_uuid(),'transport_cost.prepare',cost_payload);cost_id:=(cost_result->>'id')::uuid;
 perform set_config('request.jwt.claim.sub',reviewer::text,true);
 perform public.transport_cost_command(org,gen_random_uuid(),'transport_cost.review',jsonb_build_object('id',cost_id,'decision','approved','note','Soporte verificado'));
 if not exists(select 1 from public.transport_cost_status where id=cost_id and status='approved' and freight_margin=200000 and vehicle_margin=50000 and logistics_minutes=210 and waiting_minutes=45 and contract_comparison='not_linked') then raise exception 'cost projection mismatch';end if;
 if exists(select 1 from public.transport_contracts where dispatch_id=t1) then raise exception 'unexpected financial mutation';end if;
 perform set_config('request.jwt.claim.sub',outsider::text,true);
 if exists(select 1 from public.transport_cost_reviews where id=cost_id) then raise exception 'cross tenant visibility';end if;
 begin perform public.transport_cost_command(org,gen_random_uuid(),'transport_cost.supersede',jsonb_build_object('id',cost_id,'note','Intento externo'));raise exception 'cross tenant mutation';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 perform public.logistics_schedule_command(org,gen_random_uuid(),'schedule.reschedule',jsonb_build_object('id',t1,'revision',1,'scheduled_date',today+1,'reason','Cambio ficticio'));
 if not exists(select 1 from public.transport_cost_status where id=cost_id and source_status='changed') then raise exception 'reschedule not detected';end if;
 perform public.transport_cost_command(org,gen_random_uuid(),'transport_cost.supersede',jsonb_build_object('id',cost_id,'note','Referencia sustituida por cambio de viaje'));
 if not exists(select 1 from public.transport_cost_reviews where id=cost_id and status='superseded') then raise exception 'supersede missing';end if;

 perform public.logistics_schedule_command(org,gen_random_uuid(),'schedule.reschedule',jsonb_build_object('id',t1,'revision',2,'scheduled_date',today,'reason','Retorno de prueba'));
 perform public.transport_compliance_command(org,gen_random_uuid(),'rndc.supersede',jsonb_build_object('id',packet,'note','Reprogramación verificada'));
 r:=public.transport_compliance_command(org,gen_random_uuid(),'rndc.prepare',jsonb_build_object('dispatch_id',t1,'mapping',mapping));packet:=(r->>'id')::uuid;
 r:=public.finance_command(org,gen_random_uuid(),'transport.create',jsonb_build_object('dispatch_id',t1,'kind','freight','beneficiary_id',driver,'quantity_basis','shipped','rate_unit','trip','unit_rate','1200000'));contract_key:=(r->>'id')::uuid;
 perform set_config('request.jwt.claim.sub',reviewer::text,true);
 perform public.transport_compliance_command(org,gen_random_uuid(),'rndc.review',jsonb_build_object('id',packet,'decision','approved','note','Soporte revisado'));
 perform public.finance_command(org,gen_random_uuid(),'transport.authorize',jsonb_build_object('id',contract_key));
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 cost_payload:=cost_payload||jsonb_build_object('packet_id',packet,'contract_id',contract_key,'contract_basis','freight');
 r:=public.transport_cost_command(org,gen_random_uuid(),'transport_cost.prepare',cost_payload||'{"freight_amount":"1250000"}');cost_id:=(r->>'id')::uuid;
 perform set_config('request.jwt.claim.sub',reviewer::text,true);
 begin perform public.transport_cost_command(org,gen_random_uuid(),'transport_cost.review',jsonb_build_object('id',cost_id,'decision','approved','note','Importe diferente'));raise exception 'mismatched contract approved';exception when sqlstate '22023' then if sqlerrm<>'cost contract amount differs from reviewed value' then raise;end if;end;
 perform public.transport_cost_command(org,gen_random_uuid(),'transport_cost.review',jsonb_build_object('id',cost_id,'decision','rejected','note','Importe no coincide'));
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 r:=public.transport_cost_command(org,gen_random_uuid(),'transport_cost.prepare',cost_payload);cost_id:=(r->>'id')::uuid;
 perform set_config('request.jwt.claim.sub',reviewer::text,true);
 perform public.transport_cost_command(org,gen_random_uuid(),'transport_cost.review',jsonb_build_object('id',cost_id,'decision','approved','note','Flete conciliado'));
 if not exists(select 1 from public.transport_cost_status where id=cost_id and contract_comparison='matched') then raise exception 'planned contract mismatch';end if;
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 perform public.execute_operation(org,gen_random_uuid(),'dispatch.depart',jsonb_build_object('id',t1));
 select id into strict item_key from public.dispatch_items where dispatch_id=t1;
 perform public.execute_operation(org,gen_random_uuid(),'dispatch.deliver',jsonb_build_object('id',t1,'item_id',item_key,'accepted_qty','2','rejected_qty','0','missing_qty','0','receiver_name','Receptor ficticio','notes','Entrega completa'));
 begin perform public.transport_cost_command(org,gen_random_uuid(),'transport_cost.prepare',cost_payload||'{"phase":"actual"}');raise exception 'unsettled contract accepted';exception when sqlstate '22023' then if sqlerrm<>'settled contract required for actual comparison' then raise;end if;end;
 perform public.finance_command(org,gen_random_uuid(),'transport.calculate',jsonb_build_object('id',contract_key,'adjustments','[]'::jsonb));
 perform set_config('request.jwt.claim.sub',reviewer::text,true);
 perform public.finance_command(org,gen_random_uuid(),'transport.approve',jsonb_build_object('id',contract_key));
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 r:=public.transport_cost_command(org,gen_random_uuid(),'transport_cost.prepare',cost_payload||'{"phase":"actual","loading_minutes":"150","loading_wait_minutes":"50"}');cost_id:=(r->>'id')::uuid;
 perform set_config('request.jwt.claim.sub',reviewer::text,true);
 perform public.transport_cost_command(org,gen_random_uuid(),'transport_cost.review',jsonb_build_object('id',cost_id,'decision','approved','note','Ejecución verificada'));
 if not exists(select 1 from public.transport_cost_status where id=cost_id and phase='actual' and status='approved' and contract_comparison='matched' and logistics_minutes=240 and waiting_minutes=65) then raise exception 'actual cost mismatch';end if;
 if exists(select 1 from public.transport_cash_entries where contract_id=contract_key) then raise exception 'unexpected payment';end if;
 if not exists(select 1 from public.transport_cost_variances where actual_review_id=cost_id and total_logistics_change_minutes=30 and loading_wait_change_minutes=20 and freight_change=0) then raise exception 'variance mismatch';end if;
end $check$;
rollback;
