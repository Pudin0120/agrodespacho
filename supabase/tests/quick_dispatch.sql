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
declare org uuid:='b1000000-0000-4000-8000-000000000001';owner_id uuid:='a1000000-0000-4000-8000-000000000001';logistics_id uuid:='a1000000-0000-4000-8000-000000000002';outsider uuid:='a1000000-0000-4000-8000-000000000003';branch uuid:='c1000000-0000-4000-8000-000000000001';product uuid:='f1000000-0000-4000-8000-000000000001';presentation uuid:='f2000000-0000-4000-8000-000000000001';customer uuid:='d1000000-0000-4000-8000-000000000002';supplier uuid:='d1000000-0000-4000-8000-000000000001';lot_key uuid;line_key uuid;trip_key uuid;r jsonb;p jsonb;req uuid;existing_payload jsonb;
begin
 r:=public.execute_operation(org,gen_random_uuid(),'purchase.create',jsonb_build_object('branch_id',branch,'supplier_id',supplier,'modality','direct','pricing','fixed','business_date',current_date,'lines',jsonb_build_array(jsonb_build_object('product_id',product,'presentation_id',presentation,'quantity','20','unit_price','50000'))));
 line_key:=(r->'line_ids'->>0)::uuid;
 r:=public.execute_operation(org,gen_random_uuid(),'stock.receive',jsonb_build_object('purchase_line_id',line_key,'quantity','20','weight_kg','1000','lot_code','QUICK-TEST'));lot_key:=(r->>'id')::uuid;
 p:=jsonb_build_object('branch_id',branch,'scheduled_date',current_date,'reference','QUICK-TEST','new_driver',jsonb_build_object('display_name','Nuevo conductor ficticio','document_type','CC','document_number','QUICK-DRIVER','license_category','C2','license_expires_on',current_date+365),'new_vehicle','{"plate":"QCK123","vehicle_type":"Camión","capacity_kg":"100"}'::jsonb,'stops',jsonb_build_array(jsonb_build_object('customer_id',customer,'destination','Prueba','contact_name','Receptor','contact_phone','000','mode','new','pricing','fixed','unloading_rate','500','unloading_unit','bag','items',jsonb_build_array(jsonb_build_object('lot_id',lot_key,'quantity','4','weight_kg','200','unit_price','80000')))));
 begin perform public.quick_dispatch(org,gen_random_uuid(),p);raise exception 'overcapacity accepted';exception when raise_exception then if sqlerrm<>'vehicle capacity exceeded' then raise;end if;end;
 if exists(select 1 from public.vehicles where organization_id=org and plate='QCK123') or exists(select 1 from public.parties where organization_id=org and document_number='QUICK-DRIVER') or exists(select 1 from public.sale_orders where organization_id=org) or exists(select 1 from public.dispatches where organization_id=org) or exists(select 1 from public.stock_lots where id=lot_key and reserved_qty<>0) then raise exception 'partial transaction';end if;
 p:=jsonb_set(p,'{new_vehicle,capacity_kg}','"500"');
 begin perform public.quick_dispatch(org,gen_random_uuid(),jsonb_set(p,'{stops,0,unloading_unit}','"crate"'));raise exception 'incompatible unloading unit accepted';exception when raise_exception then if sqlerrm<>'mixed presentation units require a weight or trip rate' then raise;end if;end;
 if exists(select 1 from public.vehicles where organization_id=org and plate='QCK123') or exists(select 1 from public.sale_orders where organization_id=org) then raise exception 'rate validation persisted data';end if;
 perform set_config('request.jwt.claim.sub',logistics_id::text,true);
 begin perform public.quick_dispatch(org,gen_random_uuid(),p);raise exception 'unauthorized sale creation';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 req:=gen_random_uuid();r:=public.quick_dispatch(org,req,p);trip_key:=(r->>'id')::uuid;
 if public.quick_dispatch(org,req,p)<>r or public.command_receipt(org,req,'dispatch.quick',p)->>'status'<>'confirmed' then raise exception 'receipt or replay failed';end if;
 if public.command_receipt(org,req,'dispatch.quick',p||'{"notes":"changed"}')->>'status'<>'conflict' then raise exception 'payload conflict undetected';end if;
 if not exists(select 1 from public.dispatches where id=trip_key and status='reserved') or not exists(select 1 from public.stock_lots where id=lot_key and reserved_qty=4) or (select count(*) from public.sale_orders where organization_id=org)<>1 then raise exception 'incorrect reservation';end if;
 if not exists(select 1 from public.dispatch_stops where dispatch_id=trip_key and unloading_rate=500 and unloading_unit='bag') then raise exception 'tariff missing';end if;
 r:=public.execute_operation(org,gen_random_uuid(),'sale.create',jsonb_build_object('customer_id',customer,'pricing','open','business_date',current_date,'lines',jsonb_build_array(jsonb_build_object('product_id',product,'presentation_id',presentation,'quantity','2'))));line_key:=(r->'line_ids'->>0)::uuid;
 existing_payload:=jsonb_build_object('branch_id',branch,'scheduled_date',current_date,'driver_id','d1000000-0000-4000-8000-000000000003','vehicle_id','e1000000-0000-4000-8000-000000000001','stops',jsonb_build_array(jsonb_build_object('customer_id',customer,'destination','Segundo destino','contact_name','Receptor','contact_phone','000','mode','existing','items',jsonb_build_array(jsonb_build_object('lot_id',lot_key,'sale_line_id',line_key,'quantity','2','weight_kg','100')))));
 perform set_config('request.jwt.claim.sub',logistics_id::text,true);
 r:=public.quick_dispatch(org,gen_random_uuid(),existing_payload);
 if not exists(select 1 from public.dispatches where id=(r->>'id')::uuid and status='reserved') or not exists(select 1 from public.stock_lots where id=lot_key and reserved_qty=6) then raise exception 'existing sale flow failed';end if;
 perform set_config('request.jwt.claim.sub',outsider::text,true);
 begin perform public.quick_dispatch(org,gen_random_uuid(),existing_payload);raise exception 'tenant leak';exception when insufficient_privilege then null;end;
end $check$;
reset role;
select 'PASS: quick dispatch atomic rollback, master data, sale permission, idempotency and existing order reservation' as result;
rollback;