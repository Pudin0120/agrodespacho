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
declare org uuid:='b1000000-0000-4000-8000-000000000001';owner_id uuid:='a1000000-0000-4000-8000-000000000001';logistics_id uuid:='a1000000-0000-4000-8000-000000000002';outsider uuid:='a1000000-0000-4000-8000-000000000003';branch uuid:='c1000000-0000-4000-8000-000000000001';product uuid:='f1000000-0000-4000-8000-000000000001';presentation uuid:='f2000000-0000-4000-8000-000000000001';customer uuid:='d1000000-0000-4000-8000-000000000002';supplier uuid:='d1000000-0000-4000-8000-000000000001';driver uuid:='d1000000-0000-4000-8000-000000000003';vehicle uuid:='e1000000-0000-4000-8000-000000000001';today date:=current_date;lot_key uuid;line_key uuid;trip_key uuid;inspect_key uuid;req uuid;r jsonb;p jsonb;q jsonb;
begin
 r:=public.execute_operation(org,gen_random_uuid(),'purchase.create',jsonb_build_object('branch_id',branch,'supplier_id',supplier,'modality','direct','pricing','fixed','business_date',today,'lines',jsonb_build_array(jsonb_build_object('product_id',product,'presentation_id',presentation,'quantity','20','unit_price','50000'))));line_key:=(r->'line_ids'->>0)::uuid;
 r:=public.execute_operation(org,gen_random_uuid(),'stock.receive',jsonb_build_object('purchase_line_id',line_key,'quantity','20','weight_kg','1000','lot_code','QUALITY-TEST'));lot_key:=(r->>'id')::uuid;
 if not exists(select 1 from public.stock_lot_operability where id=lot_key and operable and quality_state='unclassified') then raise exception 'legacy lot regression';end if;
 p:=jsonb_build_object('branch_id',branch,'scheduled_date',today,'driver_id',driver,'vehicle_id',vehicle,'stops',jsonb_build_array(jsonb_build_object('customer_id',customer,'destination','Prueba','contact_name','Receptor','contact_phone','000','mode','new','pricing','fixed','items',jsonb_build_array(jsonb_build_object('lot_id',lot_key,'quantity','2','weight_kg','100','unit_price','80000')))));
 r:=public.quick_dispatch(org,gen_random_uuid(),p);trip_key:=(r->>'id')::uuid;
 q:=jsonb_build_object('lot_id',lot_key,'grade','Primera','harvested_on',today-2,'review_due_on',today+2,'sample_kg','10','defect_percent','5.25','temperature_c','15.5','outcome','hold','note','Retención por hallazgo en muestra','expected_inspection_id',null);
 perform set_config('request.jwt.claim.sub',logistics_id::text,true);
 req:=gen_random_uuid();r:=public.lot_quality_command(org,req,'quality.inspect',q);inspect_key:=(r->>'id')::uuid;
 if public.lot_quality_command(org,req,'quality.inspect',q)<>r or public.command_receipt(org,req,'quality.inspect',q)->>'status'<>'confirmed' then raise exception 'inspection replay failed';end if;
 if exists(select 1 from public.stock_lot_operability where id=lot_key and operable) then raise exception 'held lot operable';end if;
 begin perform public.execute_operation(org,gen_random_uuid(),'dispatch.depart',jsonb_build_object('id',trip_key));raise exception 'held departure accepted';exception when sqlstate '22023' then if sqlerrm<>'lot quality hold or review overdue' then raise;end if;end;
 perform public.execute_operation(org,gen_random_uuid(),'dispatch.cancel',jsonb_build_object('id',trip_key,'reason','Cancelado por cuarentena'));
 if (select reserved_qty from public.stock_lots where id=lot_key)<>0 then raise exception 'quality hold prevented reservation release';end if;
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 begin perform public.quick_dispatch(org,gen_random_uuid(),p||jsonb_build_object('scheduled_date',today+1));raise exception 'held stock reserved';exception when sqlstate '22023' then if sqlerrm<>'lot quality hold or review overdue' then raise;end if;end;
 q:=q||jsonb_build_object('expected_inspection_id',inspect_key,'outcome','conforming','note','Revisión posterior conforme');
 r:=public.lot_quality_command(org,gen_random_uuid(),'quality.inspect',q);inspect_key:=(r->>'id')::uuid;
 if not exists(select 1 from public.lot_quality_status where lot_id=lot_key and quality_state='hold' and outcome='conforming') then raise exception 'inspection bypassed independent release';end if;
 begin perform public.lot_quality_command(org,gen_random_uuid(),'quality.release',jsonb_build_object('lot_id',lot_key,'inspection_id',inspect_key,'note','Liberación propia'));raise exception 'self release accepted';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000004',true);
 perform public.lot_quality_command(org,gen_random_uuid(),'quality.release',jsonb_build_object('lot_id',lot_key,'inspection_id',inspect_key,'note','Revisión independiente aprobada'));
 if not exists(select 1 from public.lot_quality_status where lot_id=lot_key and quality_state='ready' and release_id is not null) then raise exception 'release missing';end if;
 begin perform public.quick_dispatch(org,gen_random_uuid(),p||jsonb_build_object('scheduled_date',today+3));raise exception 'reservation after review deadline accepted';exception when sqlstate '22023' then if sqlerrm<>'lot quality hold or review overdue' then raise;end if;end;
 r:=public.quick_dispatch(org,gen_random_uuid(),p||jsonb_build_object('scheduled_date',today+1));trip_key:=(r->>'id')::uuid;
 begin perform public.logistics_schedule_command(org,gen_random_uuid(),'schedule.reschedule',jsonb_build_object('id',trip_key,'revision',1,'scheduled_date',today+3,'reason','Fecha después de revisión'));raise exception 'reschedule after review accepted';exception when sqlstate '22023' then if sqlerrm<>'lot quality hold or review overdue' then raise;end if;end;
 if not exists(select 1 from public.stock_lots where id=lot_key and on_hand_qty=20 and reserved_qty=2 and on_hand_kg=1000) then raise exception 'quality altered stock';end if;
 if exists(select 1 from public.integrity_findings where organization_id=org) then raise exception 'integrity mismatch';end if;
 perform set_config('request.jwt.claim.sub',outsider::text,true);
 if exists(select 1 from public.lot_quality_status where organization_id=org) or exists(select 1 from public.lot_quality_inspections where organization_id=org) or exists(select 1 from public.lot_quality_releases where organization_id=org) then raise exception 'tenant leak';end if;
 begin perform public.lot_quality_command(org,gen_random_uuid(),'quality.inspect',q);raise exception 'unauthorized inspection';exception when insufficient_privilege then null;end;
end $check$;
reset role;
select 'PASS: quality inspection, hold, cancellation, independent release, future review and tenant isolation' as result;
rollback;