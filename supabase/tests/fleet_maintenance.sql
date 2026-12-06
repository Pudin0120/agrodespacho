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
declare org uuid:='b1000000-0000-4000-8000-000000000001';owner_id uuid:='a1000000-0000-4000-8000-000000000001';logistics_id uuid:='a1000000-0000-4000-8000-000000000002';outsider uuid:='a1000000-0000-4000-8000-000000000003';branch uuid:='c1000000-0000-4000-8000-000000000001';product uuid:='f1000000-0000-4000-8000-000000000001';presentation uuid:='f2000000-0000-4000-8000-000000000001';customer uuid:='d1000000-0000-4000-8000-000000000002';supplier uuid:='d1000000-0000-4000-8000-000000000001';driver uuid:='d1000000-0000-4000-8000-000000000003';vehicle uuid:='e1000000-0000-4000-8000-000000000001';today date:=(now() at time zone 'America/Bogota')::date;lot_key uuid;line_key uuid;trip uuid;work_key uuid;r jsonb;p jsonb;req uuid;inspect_payload jsonb;
begin
 if not exists(select 1 from public.fleet_vehicle_status where vehicle_id=vehicle and readiness='ready' and preventive_status='not_configured') then raise exception 'existing vehicle regression';end if;
 p:=jsonb_build_object('vehicle_id',vehicle,'revision',0,'interval_km','5000','interval_days','180','require_documents',true);
 perform public.fleet_command(org,gen_random_uuid(),'fleet.configure',p);
 if not exists(select 1 from public.fleet_vehicle_status where vehicle_id=vehicle and readiness='documents_unavailable') then raise exception 'missing docs guard failed';end if;
 perform set_config('request.jwt.claim.sub',logistics_id::text,true);
 begin perform public.fleet_command(org,gen_random_uuid(),'fleet.configure',p||'{"revision":1,"require_documents":false}');raise exception 'unauthorized policy edit';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 perform public.fleet_command(org,gen_random_uuid(),'fleet.configure',p||'{"revision":1,"require_documents":false}');
 p:=jsonb_build_object('vehicle_id',vehicle,'date',today,'odometer_km','10000','note','Lectura inicial de prueba');req:=gen_random_uuid();r:=public.fleet_command(org,req,'fleet.reading',p);
 if public.fleet_command(org,req,'fleet.reading',p)<>r or public.command_receipt(org,req,'fleet.reading',p)->>'status'<>'confirmed' then raise exception 'reading receipt failed';end if;
 begin perform public.fleet_command(org,gen_random_uuid(),'fleet.reading',p||'{"odometer_km":"9999"}');raise exception 'decreasing odometer accepted';exception when sqlstate '22023' then if sqlerrm<>'odometer reading decreases or predates latest' then raise;end if;end;
 r:=public.fleet_command(org,gen_random_uuid(),'fleet.work_open',jsonb_build_object('vehicle_id',vehicle,'date',today,'kind','preventive','note','Orden previa al despacho'));work_key:=(r->>'id')::uuid;
 begin perform public.catalog_maintain(org,gen_random_uuid(),'vehicle.edit',jsonb_build_object('id',vehicle,'expected_revision',(select revision from public.vehicles where id=vehicle),'active',false,'vehicle_type','Camión','capacity_kg','5000'));raise exception 'vehicle deactivation accepted';exception when sqlstate '22023' then if sqlerrm<>'vehicle has open maintenance order' then raise;end if;end;
 perform public.fleet_command(org,gen_random_uuid(),'fleet.work_cancel',jsonb_build_object('id',work_key,'revision',1,'date',today,'note','Reprogramación de mantenimiento'));
 if not exists(select 1 from public.audit_events where organization_id=org and entity='fleet_profiles' and record_key->>'vehicle_id'=vehicle::text) then raise exception 'configuration audit missing vehicle';end if;
 r:=public.execute_operation(org,gen_random_uuid(),'purchase.create',jsonb_build_object('branch_id',branch,'supplier_id',supplier,'modality','direct','pricing','fixed','business_date',today,'lines',jsonb_build_array(jsonb_build_object('product_id',product,'presentation_id',presentation,'quantity','20','unit_price','50000'))));line_key:=(r->'line_ids'->>0)::uuid;
 r:=public.execute_operation(org,gen_random_uuid(),'stock.receive',jsonb_build_object('purchase_line_id',line_key,'quantity','20','weight_kg','1000','lot_code','FLEET-TEST'));lot_key:=(r->>'id')::uuid;
 p:=jsonb_build_object('branch_id',branch,'scheduled_date',today,'driver_id',driver,'vehicle_id',vehicle,'stops',jsonb_build_array(jsonb_build_object('customer_id',customer,'destination','Prueba','contact_name','Receptor','contact_phone','000','mode','new','pricing','fixed','items',jsonb_build_array(jsonb_build_object('lot_id',lot_key,'quantity','2','weight_kg','100','unit_price','80000')))));
 r:=public.quick_dispatch(org,gen_random_uuid(),p);trip:=(r->>'id')::uuid;
 r:=public.fleet_command(org,gen_random_uuid(),'fleet.work_open',jsonb_build_object('vehicle_id',vehicle,'date',today,'kind','preventive','note','Mantenimiento programado'));work_key:=(r->>'id')::uuid;
 if not exists(select 1 from public.logistics_availability(org,today) where resource_id=vehicle and availability='blocked') then raise exception 'work not visible';end if;
 begin perform public.execute_operation(org,gen_random_uuid(),'dispatch.depart',jsonb_build_object('id',trip));raise exception 'maintenance departure accepted';exception when sqlstate '22023' then if sqlerrm<>'fleet vehicle technically unavailable' then raise;end if;end;
 begin perform public.quick_dispatch(org,gen_random_uuid(),p||jsonb_build_object('scheduled_date',today+1));raise exception 'maintenance reservation accepted';exception when sqlstate '22023' then if sqlerrm<>'fleet vehicle technically unavailable' then raise;end if;end;
 if (select reserved_qty from public.stock_lots where id=lot_key)<>2 or (select count(*) from public.sale_orders where organization_id=org)<>1 then raise exception 'partial transaction';end if;
 perform public.fleet_command(org,gen_random_uuid(),'fleet.work_complete',jsonb_build_object('id',work_key,'revision',1,'date',today,'odometer_km','10010','cost','150000','note','Mantenimiento realizado','provider_reference','TEST-01'));
 if not exists(select 1 from public.fleet_vehicle_status where vehicle_id=vehicle and readiness='ready' and next_service_km=15010 and next_service_on=today+180 and preventive_status='current' and recorded_maintenance_cost=150000) then raise exception 'preventive baseline or cost incorrect';end if;
 perform public.fleet_command(org,gen_random_uuid(),'fleet.reading',jsonb_build_object('vehicle_id',vehicle,'date',today,'odometer_km','15010','note','Lectura de umbral preventivo'));
 if not exists(select 1 from public.fleet_vehicle_status where vehicle_id=vehicle and preventive_status='due') then raise exception 'km trigger missing';end if;
 inspect_payload:=jsonb_build_object('vehicle_id',vehicle,'date',today,'note','Inspección física de prueba','brakes',false,'tires',true,'lights',true,'steering',true,'fluid_leaks_clear',true);
 perform public.fleet_command(org,gen_random_uuid(),'fleet.inspect',inspect_payload);
 if not exists(select 1 from public.fleet_vehicle_status where vehicle_id=vehicle and readiness='inspection_failed') then raise exception 'failed inspection ignored';end if;
 r:=public.fleet_command(org,gen_random_uuid(),'fleet.work_open',jsonb_build_object('vehicle_id',vehicle,'date',today,'kind','corrective','note','Reparación de frenos'));work_key:=(r->>'id')::uuid;
 begin perform public.fleet_command(org,gen_random_uuid(),'fleet.work_cancel',jsonb_build_object('id',work_key,'revision',1,'date',today,'note','Cancelar avería pendiente'));raise exception 'corrective cancellation accepted';exception when sqlstate '22023' then if sqlerrm<>'corrective work must be completed' then raise;end if;end;
 perform public.fleet_command(org,gen_random_uuid(),'fleet.work_complete',jsonb_build_object('id',work_key,'revision',1,'date',today,'odometer_km','15010','cost','50000','note','Reparación realizada'));
 if not exists(select 1 from public.fleet_vehicle_status where vehicle_id=vehicle and readiness='inspection_failed') then raise exception 'repair cleared failed inspection';end if;
 perform public.fleet_command(org,gen_random_uuid(),'fleet.inspect',inspect_payload||'{"brakes":true,"note":"Inspección posterior conforme"}');
 if not exists(select 1 from public.fleet_vehicle_status where vehicle_id=vehicle and readiness='ready' and recorded_maintenance_cost=200000 and preventive_status='due') then raise exception 'technical release or cost incorrect';end if;
 perform public.execute_operation(org,gen_random_uuid(),'dispatch.depart',jsonb_build_object('id',trip));
 begin perform public.fleet_command(org,gen_random_uuid(),'fleet.work_open',jsonb_build_object('vehicle_id',vehicle,'date',today,'kind','preventive','note','Orden en tránsito'));raise exception 'work opened in transit';exception when sqlstate '22023' then if sqlerrm<>'fleet vehicle in transit' then raise;end if;end;
 if exists(select 1 from public.treasury_events where organization_id=org) or exists(select 1 from public.ledger_vouchers where organization_id=org) then raise exception 'unexpected financial postings';end if;
 perform set_config('request.jwt.claim.sub',outsider::text,true);
 if exists(select 1 from public.fleet_vehicle_status where organization_id=org) or exists(select 1 from public.fleet_work_orders where organization_id=org) or exists(select 1 from public.fleet_odometer_readings where organization_id=org) or exists(select 1 from public.fleet_inspections where organization_id=org) then raise exception 'tenant leak';end if;
 begin perform public.fleet_command(org,gen_random_uuid(),'fleet.inspect',inspect_payload);raise exception 'unauthorized inspection';exception when insufficient_privilege then null;end;
end $check$;
reset role;
select 'PASS: fleet preventive baselines, maintenance blocks, inspections, mileage, costs and tenant isolation' as result;
rollback;