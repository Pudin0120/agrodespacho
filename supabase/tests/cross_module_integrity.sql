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
declare org uuid:='b1000000-0000-4000-8000-000000000001';r jsonb;line_key uuid;lot_key uuid;
begin
 r:=public.execute_operation(org,gen_random_uuid(),'purchase.create',jsonb_build_object('branch_id','c1000000-0000-4000-8000-000000000001','supplier_id','d1000000-0000-4000-8000-000000000001','modality','direct','pricing','open','business_date',current_date,'lines',jsonb_build_array(jsonb_build_object('product_id','f1000000-0000-4000-8000-000000000001','presentation_id','f2000000-0000-4000-8000-000000000001','quantity','100'))));
 line_key:=(r->'line_ids'->>0)::uuid;
 r:=public.execute_operation(org,gen_random_uuid(),'stock.receive',jsonb_build_object('purchase_line_id',line_key,'quantity','100','weight_kg','4900','lot_code','INTEGRITY-FIXTURE'));
 lot_key:=(r->>'id')::uuid;
 if exists(select 1 from public.integrity_findings where organization_id=org) then raise exception 'valid receipt flagged';end if;
end $check$;
reset role;
update public.stock_lots set on_hand_qty=99 where lot_code='INTEGRITY-FIXTURE' and organization_id='b1000000-0000-4000-8000-000000000001';
set local role authenticated;
select set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000001',true);
do $check$
declare org uuid:='b1000000-0000-4000-8000-000000000001';f public.integrity_findings%rowtype;r jsonb;review_key uuid;req uuid:=gen_random_uuid();p jsonb;
begin
 select * into strict f from public.integrity_findings where organization_id=org and check_kind='lot_movement_mismatch';
 if f.recorded->>'on_hand_qty'::text is null or (f.recorded->>'on_hand_qty')::numeric<>99 or (f.expected->>'on_hand_qty')::numeric<>100 then raise exception 'incorrect comparison';end if;
 p:=jsonb_build_object('check_kind',f.check_kind,'source_id',f.source_id,'note','Diferencia sintética de inventario');
 r:=public.integrity_command(org,req,'integrity.open',p);review_key:=(r->>'id')::uuid;
 if public.integrity_command(org,req,'integrity.open',p)<>r then raise exception 'duplicate request';end if;
 perform public.integrity_command(org,gen_random_uuid(),'integrity.note',jsonb_build_object('id',review_key,'revision',1,'note','Investigación de origen'));
 perform set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000004',true);
 begin perform public.integrity_command(org,gen_random_uuid(),'integrity.resolve',jsonb_build_object('id',review_key,'revision',2,'note','Cierre prematuro'));raise exception 'persistent difference closed';exception when sqlstate '22023' then null;end;
 perform set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000003',true);
 if exists(select 1 from public.integrity_findings where organization_id=org) or exists(select 1 from public.integrity_reviews where organization_id=org) then raise exception 'tenant leak';end if;
end $check$;
reset role;
update public.stock_lots set on_hand_qty=100 where lot_code='INTEGRITY-FIXTURE' and organization_id='b1000000-0000-4000-8000-000000000001';
set local role authenticated;
select set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000001',true);
do $check$
declare org uuid:='b1000000-0000-4000-8000-000000000001';review_key uuid;
begin
 select id into strict review_key from public.integrity_reviews where organization_id=org;
 if exists(select 1 from public.integrity_findings where organization_id=org) then raise exception 'correction not recognized';end if;
 begin perform public.integrity_command(org,gen_random_uuid(),'integrity.resolve',jsonb_build_object('id',review_key,'revision',2,'note','Autoaprobación'));raise exception 'self approval accepted';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000004',true);
 perform public.integrity_command(org,gen_random_uuid(),'integrity.resolve',jsonb_build_object('id',review_key,'revision',2,'note','Corrección verificada'));
 if not exists(select 1 from public.integrity_reviews where id=review_key and status='resolved') or (select count(*) from public.integrity_review_events where review_id=review_key)<>3 then raise exception 'review history failed';end if;
end $check$;
reset role;
select 'PASS: valid stock receipt, detected discrepancy, independent resolution, idempotency and tenant isolation' as result;
rollback;