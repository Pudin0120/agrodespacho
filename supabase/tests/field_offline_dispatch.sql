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
update public.driver_profiles set license_expires_on=current_date+365 where party_id='d1000000-0000-4000-8000-000000000003';
insert into public.dispatch_destinations(id,organization_id,customer_id,label,destination,contact_name,contact_phone,created_by,updated_by) values('e8000000-0000-4000-8000-000000000001','b1000000-0000-4000-8000-000000000001','d1000000-0000-4000-8000-000000000002','Mercado prueba','Dirección privada de prueba','Contacto privado','000','a1000000-0000-4000-8000-000000000001','a1000000-0000-4000-8000-000000000001');
set local role authenticated;
select set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000001',true);

do $check$
declare org uuid:='b1000000-0000-4000-8000-000000000001';owner_id uuid:=auth.uid();logistics_id uuid:='a1000000-0000-4000-8000-000000000002';branch uuid:='c1000000-0000-4000-8000-000000000001';product uuid:='f1000000-0000-4000-8000-000000000001';presentation uuid:='f2000000-0000-4000-8000-000000000001';customer uuid:='d1000000-0000-4000-8000-000000000002';supplier uuid:='d1000000-0000-4000-8000-000000000001';lot uuid;line uuid;r jsonb;c jsonb;p jsonb;req uuid:=gen_random_uuid();req2 uuid:=gen_random_uuid();
begin
 r:=public.execute_operation(org,gen_random_uuid(),'purchase.create',jsonb_build_object('branch_id',branch,'supplier_id',supplier,'modality','direct','pricing','fixed','business_date',current_date,'lines',jsonb_build_array(jsonb_build_object('product_id',product,'presentation_id',presentation,'quantity','20','unit_price','50000'))));line:=(r->'line_ids'->>0)::uuid;
 r:=public.execute_operation(org,gen_random_uuid(),'stock.receive',jsonb_build_object('purchase_line_id',line,'quantity','20','weight_kg','1000','lot_code','OFFLINE-DISPATCH'));lot:=(r->>'id')::uuid;
 c:=public.field_dispatch_context(org);
 if c->>'actor_id'<>owner_id::text or c->>'can_trade'<>'true' or c::text like '%Contacto privado%' or c::text like '%Dirección privada de prueba%' or c::text like '%TEST-003%' or c->'lots'->0->>'id'<>lot::text then raise exception 'offline projection invalid';end if;
 p:=jsonb_build_object('branch_id',branch,'driver_id',c->'drivers'->0->>'id','driver_revision',c->'drivers'->0->>'revision','party_revision',c->'drivers'->0->>'party_revision','vehicle_id',c->'vehicles'->0->>'id','vehicle_revision',c->'vehicles'->0->>'revision','destination_id',c->'destinations'->0->>'id','destination_revision',c->'destinations'->0->>'revision','scheduled_date',current_date,'mode','new','pricing','fixed','items',jsonb_build_array(jsonb_build_object('lot_id',lot,'quantity','2','weight_kg','100','unit_price','80000')));
 if public.field_dispatch_command(org,req,owner_id,p,true)->>'status'<>'unknown' then raise exception 'unknown receipt invalid';end if;
 begin perform public.field_dispatch_command(org,gen_random_uuid(),owner_id,p||'{"destination_revision":"999"}',false);raise exception 'stale destination accepted';exception when sqlstate '22023' then if sqlerrm<>'field dispatch catalog changed' then raise;end if;end;
 begin perform public.field_dispatch_command(org,gen_random_uuid(),owner_id,p||jsonb_build_object('items',jsonb_build_array(jsonb_build_object('lot_id',lot,'quantity','21','weight_kg','1050','unit_price','80000'))),false);raise exception 'oversold accepted';exception when raise_exception then if sqlerrm<>'insufficient available stock' then raise;end if;end;
 if exists(select 1 from public.sale_orders where organization_id=org) or exists(select 1 from public.dispatches where organization_id=org) then raise exception 'partial business operation persisted';end if;
 perform set_config('request.jwt.claim.sub',logistics_id::text,true);
 begin perform public.field_dispatch_command(org,gen_random_uuid(),logistics_id,p,false);raise exception 'logistics created sale';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 r:=public.field_dispatch_command(org,req,owner_id,p,false);
 if r->>'status'<>'committed' or public.field_dispatch_command(org,req,owner_id,p,false)<>r or public.field_dispatch_command(org,req,owner_id,p,true)<>r or public.command_receipt(org,req,'field.dispatch',p)->>'status'<>'confirmed' then raise exception 'replay mismatch';end if;
 if (select count(*) from public.sale_orders where organization_id=org)<>1 or (select count(*) from public.dispatches where organization_id=org)<>1 or (select reserved_qty from public.stock_lots where id=lot)<>2 then raise exception 'duplicate sale or allocation';end if;
 begin perform public.field_dispatch_command(org,req,owner_id,p||'{"destination_revision":"999"}',true);raise exception 'changed payload accepted';exception when unique_violation then null;end;
 r:=public.execute_operation(org,gen_random_uuid(),'sale.create',jsonb_build_object('customer_id',customer,'pricing','fixed','business_date',current_date,'lines',jsonb_build_array(jsonb_build_object('product_id',product,'presentation_id',presentation,'quantity','5','unit_price','80000'))));line:=(r->'line_ids'->>0)::uuid;
 perform set_config('request.jwt.claim.sub',logistics_id::text,true);
 c:=public.field_dispatch_context(org);
 if c->>'can_trade'<>'false' then raise exception 'role projection incorrect';end if;
 p:=p||jsonb_build_object('mode','existing','pricing',null,'scheduled_date',current_date+1,'items',jsonb_build_array(jsonb_build_object('lot_id',lot,'sale_line_id',line,'quantity','3','weight_kg','150')));
 r:=public.field_dispatch_command(org,req2,logistics_id,p,false);
 if exists(select 1 from public.sale_orders where organization_id=org) then raise exception 'logistics sale table leak';end if;
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 if r->>'status'<>'committed' or (select reserved_qty from public.stock_lots where id=lot)<>5 or (select count(*) from public.sale_orders where organization_id=org)<>2 then raise exception 'existing sale not reserved correctly';end if;
 perform set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000003',true);
 begin perform public.field_dispatch_context(org);raise exception 'tenant context leak';exception when insufficient_privilege then null;end;
 begin perform public.field_dispatch_command(org,req2,auth.uid(),p,true);raise exception 'tenant receipt leak';exception when insufficient_privilege then null;end;
end $check$;
reset role;
select 'PASS: offline commercial context, stale catalogs, atomic stock reservation, exact replay and tenant isolation' as result;
rollback;