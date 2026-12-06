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
declare org uuid:='b1000000-0000-4000-8000-000000000001';owner_id uuid:='a1000000-0000-4000-8000-000000000001';logistics_id uuid:='a1000000-0000-4000-8000-000000000002';outsider uuid:='a1000000-0000-4000-8000-000000000003';branch uuid:='c1000000-0000-4000-8000-000000000001';product uuid:='f1000000-0000-4000-8000-000000000001';presentation uuid:='f2000000-0000-4000-8000-000000000001';customer uuid:='d1000000-0000-4000-8000-000000000002';supplier uuid:='d1000000-0000-4000-8000-000000000001';lot_key uuid;line_key uuid;trip_key uuid;d1 uuid;d2 uuid;rt uuid;copied uuid;r jsonb;p jsonb;req uuid;cargo record;
begin
 r:=public.execute_operation(org,gen_random_uuid(),'purchase.create',jsonb_build_object('branch_id',branch,'supplier_id',supplier,'modality','direct','pricing','fixed','business_date',current_date,'lines',jsonb_build_array(jsonb_build_object('product_id',product,'presentation_id',presentation,'quantity','20','unit_price','50000'))));line_key:=(r->'line_ids'->>0)::uuid;
 r:=public.execute_operation(org,gen_random_uuid(),'stock.receive',jsonb_build_object('purchase_line_id',line_key,'quantity','20','weight_kg','1000','lot_code','ROUTE-TEST'));lot_key:=(r->>'id')::uuid;
 p:=jsonb_build_object('customer_id',customer,'label','Bodega de prueba','destination','Dirección A','contact_name','Contacto actual','contact_phone','0001');
 req:=gen_random_uuid();r:=public.route_template_command(org,req,'destination.create',p);d1:=(r->>'id')::uuid;
 if public.route_template_command(org,req,'destination.create',p)<>r or public.command_receipt(org,req,'destination.create',p)->>'status'<>'confirmed' then raise exception 'destination idempotency failed';end if;
 begin perform public.route_template_command(org,gen_random_uuid(),'destination.create',p);raise exception 'duplicate active address accepted';exception when unique_violation then null;end;
 r:=public.route_template_command(org,gen_random_uuid(),'destination.create',p||'{"label":"Segunda bodega","destination":"Dirección B","contact_name":"Contacto B"}');d2:=(r->>'id')::uuid;
 r:=public.route_template_command(org,gen_random_uuid(),'route.create',jsonb_build_object('name','Ruta manual','branch_id',branch,'destinations',jsonb_build_array(d1,d2)));rt:=(r->>'id')::uuid;
 if not exists(select 1 from public.dispatch_route_status where id=rt and usable and stop_count=2) then raise exception 'route not usable';end if;
 perform public.route_template_command(org,gen_random_uuid(),'route.edit',jsonb_build_object('id',rt,'revision',1,'name','Ruta manual','branch_id',branch,'destinations',jsonb_build_array(d2,d1)));
 if not exists(select 1 from public.dispatch_route_stops where route_id=rt and sequence_no=1 and destination_id=d2) then raise exception 'reorder failed';end if;
 begin perform public.route_template_command(org,gen_random_uuid(),'route.archive',jsonb_build_object('id',rt,'revision',1));raise exception 'stale revision accepted';exception when sqlstate '22023' then null;end;
 r:=public.quick_dispatch(org,gen_random_uuid(),jsonb_build_object('branch_id',branch,'scheduled_date',current_date,'driver_id','d1000000-0000-4000-8000-000000000003','vehicle_id','e1000000-0000-4000-8000-000000000001','stops',jsonb_build_array(jsonb_build_object('customer_id',customer,'destination','Dirección A','contact_name','Contacto anterior','contact_phone','0000','mode','new','pricing','fixed','items',jsonb_build_array(jsonb_build_object('lot_id',lot_key,'quantity','2','weight_kg','100','unit_price','80000'))),jsonb_build_object('customer_id',customer,'destination','Dirección C','contact_name','Contacto C','contact_phone','0003','mode','new','pricing','fixed','items',jsonb_build_array(jsonb_build_object('lot_id',lot_key,'quantity','1','weight_kg','50','unit_price','80000'))))));trip_key:=(r->>'id')::uuid;
 if (select completed_visits_90d from public.dispatch_destination_usage where id=d1)<>0 then raise exception 'reserved trip counted as completed';end if;
 perform public.execute_operation(org,gen_random_uuid(),'dispatch.depart',jsonb_build_object('id',trip_key));
 for cargo in select id,quantity from public.dispatch_items where dispatch_id=trip_key loop
  perform public.execute_operation(org,gen_random_uuid(),'dispatch.deliver',jsonb_build_object('id',trip_key,'item_id',cargo.id,'accepted_qty',cargo.quantity::text,'rejected_qty','0','missing_qty','0','receiver_name','Receptor'));
 end loop;
 if not exists(select 1 from public.dispatch_destination_usage where id=d1 and completed_visits_90d=1 and last_completed_on=current_date) then raise exception 'completed trip frequency incorrect';end if;
 perform set_config('request.jwt.claim.sub',logistics_id::text,true);
 r:=public.route_template_command(org,gen_random_uuid(),'route.from_dispatch',jsonb_build_object('dispatch_id',trip_key,'name','Ruta histórica'));copied:=(r->>'id')::uuid;
 if not exists(select 1 from public.dispatch_route_stops where route_id=copied and sequence_no=1 and destination_id=d1) or (select contact_name from public.dispatch_destinations where id=d1)<>'Contacto actual' or not exists(select 1 from public.dispatch_route_status where id=copied and usable and stop_count=2) then raise exception 'historical route reuse failed';end if;
 if (select count(*) from public.dispatches where organization_id=org)<>1 or (select reserved_qty from public.stock_lots where id=lot_key)<>0 or (select on_hand_qty from public.stock_lots where id=lot_key)<>17 then raise exception 'template changed actual operations';end if;
 perform public.route_template_command(org,gen_random_uuid(),'destination.edit',p||jsonb_build_object('id',d1,'revision',1,'contact_name','Contacto actualizado'));
 if not exists(select 1 from public.dispatch_destination_status where id=d1 and contact_name='Contacto actualizado') or not exists(select 1 from public.dispatch_stops where dispatch_id=trip_key and sequence_no=1 and contact_name='Contacto anterior') then raise exception 'contact snapshot modified';end if;
 perform public.route_template_command(org,gen_random_uuid(),'destination.archive',jsonb_build_object('id',d1,'revision',2));
 if exists(select 1 from public.dispatch_route_status where id in (rt,copied) and usable) then raise exception 'route with archived destination still usable';end if;
 perform public.route_template_command(org,gen_random_uuid(),'route.archive',jsonb_build_object('id',rt,'revision',2));
 if exists(select 1 from public.dispatch_route_templates where id=rt and active) then raise exception 'archive failed';end if;
 perform set_config('request.jwt.claim.sub',outsider::text,true);
 if exists(select 1 from public.dispatch_route_status where organization_id=org) or exists(select 1 from public.dispatch_destination_status where organization_id=org) or exists(select 1 from public.dispatch_destination_usage where organization_id=org) then raise exception 'tenant leak';end if;
 begin perform public.route_template_command(org,gen_random_uuid(),'route.archive',jsonb_build_object('id',copied,'revision',1));raise exception 'unauthorized archive';exception when insufficient_privilege then null;end;
end $check$;
reset role;
select 'PASS: route composition, ordering, current contacts, archival, idempotency and tenant isolation' as result;
rollback;