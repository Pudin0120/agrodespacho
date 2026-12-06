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
declare org uuid:='b1000000-0000-4000-8000-000000000001';owner_id uuid:='a1000000-0000-4000-8000-000000000001';outsider uuid:='a1000000-0000-4000-8000-000000000003';branch uuid:='c1000000-0000-4000-8000-000000000001';product uuid:='f1000000-0000-4000-8000-000000000001';presentation uuid:='f2000000-0000-4000-8000-000000000001';customer uuid:='d1000000-0000-4000-8000-000000000002';supplier uuid:='d1000000-0000-4000-8000-000000000001';driver uuid:='d1000000-0000-4000-8000-000000000003';vehicle uuid:='e1000000-0000-4000-8000-000000000001';today date:=(now() at time zone 'America/Bogota')::date;lot_key uuid;line_key uuid;t1 uuid;t2 uuid;block_key uuid;r jsonb;p jsonb;req uuid;i record;
begin
 r:=public.execute_operation(org,gen_random_uuid(),'purchase.create',jsonb_build_object('branch_id',branch,'supplier_id',supplier,'modality','direct','pricing','fixed','business_date',today,'lines',jsonb_build_array(jsonb_build_object('product_id',product,'presentation_id',presentation,'quantity','20','unit_price','50000'))));line_key:=(r->'line_ids'->>0)::uuid;
 r:=public.execute_operation(org,gen_random_uuid(),'stock.receive',jsonb_build_object('purchase_line_id',line_key,'quantity','20','weight_kg','1000','lot_code','AGENDA-TEST'));lot_key:=(r->>'id')::uuid;
 p:=jsonb_build_object('branch_id',branch,'scheduled_date',today,'driver_id',driver,'vehicle_id',vehicle,'stops',jsonb_build_array(jsonb_build_object('customer_id',customer,'destination','Prueba','contact_name','Receptor','contact_phone','000','mode','new','pricing','fixed','items',jsonb_build_array(jsonb_build_object('lot_id',lot_key,'quantity','2','weight_kg','100','unit_price','80000')))));
 r:=public.quick_dispatch(org,gen_random_uuid(),p);t1:=(r->>'id')::uuid;
 if not exists(select 1 from public.logistics_availability(org,today) where resource_id=driver and availability='reserved') then raise exception 'availability mismatch';end if;
 begin perform public.quick_dispatch(org,gen_random_uuid(),p);raise exception 'same day conflict accepted';exception when sqlstate '22023' then if sqlerrm<>'dispatch resource schedule conflict' then raise;end if;end;
 r:=public.quick_dispatch(org,gen_random_uuid(),p||jsonb_build_object('scheduled_date',today+1));t2:=(r->>'id')::uuid;
 if (select reserved_qty from public.stock_lots where id=lot_key)<>4 then raise exception 'reservation count mismatch';end if;
 begin perform public.logistics_schedule_command(org,gen_random_uuid(),'schedule.block',jsonb_build_object('vehicle_id',vehicle,'start_date',today+1,'end_date',today+2,'reason','Mantenimiento previsto'));raise exception 'conflicting block accepted';exception when sqlstate '22023' then if sqlerrm<>'resource has scheduled dispatch' then raise;end if;end;
 r:=public.logistics_schedule_command(org,gen_random_uuid(),'schedule.block',jsonb_build_object('vehicle_id',vehicle,'start_date',today+2,'end_date',today+3,'reason','Mantenimiento previsto'));block_key:=(r->>'id')::uuid;
 if not exists(select 1 from public.logistics_availability(org,today+2) where resource_id=vehicle and availability='blocked') then raise exception 'block not visible';end if;
 begin perform public.logistics_schedule_command(org,gen_random_uuid(),'schedule.reschedule',jsonb_build_object('id',t2,'revision',1,'scheduled_date',today+2,'reason','Cambio de agenda'));raise exception 'blocked reschedule accepted';exception when sqlstate '22023' then if sqlerrm<>'dispatch resource blocked' then raise;end if;end;
 perform public.logistics_schedule_command(org,gen_random_uuid(),'schedule.release',jsonb_build_object('id',block_key,'revision',1,'reason','Mantenimiento terminado'));
 req:=gen_random_uuid();
 r:=public.logistics_schedule_command(org,req,'schedule.reschedule',jsonb_build_object('id',t2,'revision',1,'scheduled_date',today+2,'reason','Cambio de agenda'));
 if public.logistics_schedule_command(org,req,'schedule.reschedule',jsonb_build_object('id',t2,'revision',1,'scheduled_date',today+2,'reason','Cambio de agenda'))<>r or (select reserved_qty from public.stock_lots where id=lot_key)<>4 or (select count(*) from public.dispatch_schedule_events where dispatch_id=t2)<>1 then raise exception 'reschedule idempotency or stock failed';end if;
 begin perform public.logistics_schedule_command(org,gen_random_uuid(),'schedule.reschedule',jsonb_build_object('id',t2,'revision',1,'scheduled_date',today+1,'reason','Versión anterior'));raise exception 'stale revision accepted';exception when sqlstate '22023' then if sqlerrm<>'schedule revision changed' then raise;end if;end;
 begin perform public.execute_operation(org,gen_random_uuid(),'dispatch.depart',jsonb_build_object('id',t2));raise exception 'premature departure accepted';exception when sqlstate '22023' then if sqlerrm<>'dispatch departure before scheduled date' then raise;end if;end;
 perform public.execute_operation(org,gen_random_uuid(),'dispatch.depart',jsonb_build_object('id',t1));
 if not exists(select 1 from public.logistics_availability(org,today+1) where resource_id=vehicle and availability='conditional') then raise exception 'future transit condition not shown';end if;
 begin perform public.logistics_schedule_command(org,gen_random_uuid(),'schedule.reschedule',jsonb_build_object('id',t2,'revision',2,'scheduled_date',today,'reason','Conflicto en tránsito'));raise exception 'transit overlap accepted';exception when sqlstate '22023' then if sqlerrm<>'dispatch resource schedule conflict' then raise;end if;end;
 for i in select id,quantity from public.dispatch_items where dispatch_id=t1 loop
  perform public.execute_operation(org,gen_random_uuid(),'dispatch.deliver',jsonb_build_object('id',t1,'item_id',i.id,'accepted_qty',i.quantity::text,'rejected_qty','0','missing_qty','0','receiver_name','Receptor'));
 end loop;
 perform public.logistics_schedule_command(org,gen_random_uuid(),'schedule.reschedule',jsonb_build_object('id',t2,'revision',2,'scheduled_date',today,'reason','Recurso ya liberado'));
 perform public.execute_operation(org,gen_random_uuid(),'dispatch.depart',jsonb_build_object('id',t2));
 if (select on_hand_qty from public.stock_lots where id=lot_key)<>16 or (select reserved_qty from public.stock_lots where id=lot_key)<>0 then raise exception 'stock movement mismatch';end if;
 perform set_config('request.jwt.claim.sub',outsider::text,true);
 if exists(select 1 from public.logistics_dispatch_agenda where organization_id=org) or exists(select 1 from public.logistics_resource_blocks where organization_id=org) or exists(select 1 from public.dispatch_schedule_events where organization_id=org) then raise exception 'tenant leak';end if;
 begin perform public.logistics_availability(org,today);raise exception 'availability leak';exception when insufficient_privilege then null;end;
end $check$;
reset role;
select 'PASS: daily reservations, blocked resources, rescheduling, transit exclusivity, stock and tenant isolation' as result;
rollback;