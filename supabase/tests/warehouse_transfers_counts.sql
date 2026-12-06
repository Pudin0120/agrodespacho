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
insert into public.branches(id,organization_id,name) values ('c1000000-0000-4000-8000-000000000002','b1000000-0000-4000-8000-000000000001','Bodega destino');
set local role authenticated;
select set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000001',true);

do $check$
declare org uuid:='b1000000-0000-4000-8000-000000000001';owner_id uuid:='a1000000-0000-4000-8000-000000000001';logistics_id uuid:='a1000000-0000-4000-8000-000000000002';outsider uuid:='a1000000-0000-4000-8000-000000000003';branch uuid:='c1000000-0000-4000-8000-000000000001';dest uuid:='c1000000-0000-4000-8000-000000000002';product uuid:='f1000000-0000-4000-8000-000000000001';presentation uuid:='f2000000-0000-4000-8000-000000000001';customer uuid:='d1000000-0000-4000-8000-000000000002';supplier uuid:='d1000000-0000-4000-8000-000000000001';driver uuid:='d1000000-0000-4000-8000-000000000003';vehicle uuid:='e1000000-0000-4000-8000-000000000001';today date:=current_date;lot_key uuid;line_key uuid;transfer_key uuid;count_key uuid;trip_key uuid;r jsonb;p jsonb;req uuid;
begin
 r:=public.execute_operation(org,gen_random_uuid(),'purchase.create',jsonb_build_object('branch_id',branch,'supplier_id',supplier,'modality','direct','pricing','fixed','business_date',today,'lines',jsonb_build_array(jsonb_build_object('product_id',product,'presentation_id',presentation,'quantity','20','unit_price','50000'))));line_key:=(r->'line_ids'->>0)::uuid;
 r:=public.execute_operation(org,gen_random_uuid(),'stock.receive',jsonb_build_object('purchase_line_id',line_key,'quantity','20','weight_kg','1000','lot_code','WAREHOUSE-TEST'));lot_key:=(r->>'id')::uuid;
 p:=jsonb_build_object('lot_id',lot_key,'to_branch_id',dest,'note','Traslado de prueba');req:=gen_random_uuid();r:=public.warehouse_command(org,req,'warehouse.transfer_start',p);transfer_key:=(r->>'id')::uuid;
 if public.warehouse_command(org,req,'warehouse.transfer_start',p)<>r or public.command_receipt(org,req,'warehouse.transfer_start',p)->>'status'<>'confirmed' then raise exception 'transfer replay failed';end if;
 if exists(select 1 from public.stock_lot_operability where id=lot_key and operable) then raise exception 'transfer stock available';end if;
 begin perform public.warehouse_command(org,gen_random_uuid(),'warehouse.transfer_receive',jsonb_build_object('id',transfer_key,'revision',1,'note','Recepción del propio operador'));raise exception 'self reception accepted';exception when insufficient_privilege then null;end;
 p:=jsonb_build_object('branch_id',branch,'scheduled_date',today,'driver_id',driver,'vehicle_id',vehicle,'stops',jsonb_build_array(jsonb_build_object('customer_id',customer,'destination','Prueba','contact_name','Receptor','contact_phone','000','mode','new','pricing','fixed','items',jsonb_build_array(jsonb_build_object('lot_id',lot_key,'quantity','2','weight_kg','100','unit_price','80000')))));
 begin perform public.quick_dispatch(org,gen_random_uuid(),p);raise exception 'transfer reservation accepted';exception when sqlstate '22023' then if sqlerrm<>'lot has pending warehouse transfer' then raise;end if;end;
 if exists(select 1 from public.sale_orders where organization_id=org) then raise exception 'partial sale persisted';end if;
 perform set_config('request.jwt.claim.sub',logistics_id::text,true);
 perform public.warehouse_command(org,gen_random_uuid(),'warehouse.transfer_receive',jsonb_build_object('id',transfer_key,'revision',1,'note','Recepción física completa'));
 if not exists(select 1 from public.stock_lots where id=lot_key and branch_id=dest and received_qty=20 and on_hand_qty=20 and purchase_line_id=line_key) then raise exception 'relocation changed origin or quantity';end if;
 r:=public.warehouse_command(org,gen_random_uuid(),'warehouse.count_record',jsonb_build_object('lot_id',lot_key,'counted_qty','18','counted_kg','900','note','Conteo físico de prueba'));count_key:=(r->>'id')::uuid;
 if (select on_hand_qty from public.stock_lots where id=lot_key)<>20 then raise exception 'count mutated inventory';end if;
 begin perform public.warehouse_command(org,gen_random_uuid(),'warehouse.count_review',jsonb_build_object('id',count_key,'revision',1,'decision','apply_loss','note','Revisión no autorizada'));raise exception 'unauthorized review';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 perform public.warehouse_command(org,gen_random_uuid(),'warehouse.count_review',jsonb_build_object('id',count_key,'revision',1,'decision','apply_loss','note','Merma verificada físicamente'));
 if not exists(select 1 from public.warehouse_counts c join public.stock_corrections s on s.organization_id=c.organization_id and s.id=c.correction_id where c.id=count_key and c.status='loss_applied' and s.status='approved' and s.quantity=2 and s.weight_kg=100) then raise exception 'loss linkage missing';end if;
 if not exists(select 1 from public.stock_lots where id=lot_key and on_hand_qty=18 and on_hand_kg=900 and received_qty=20) then raise exception 'loss inventory mismatch';end if;
 perform set_config('request.jwt.claim.sub',logistics_id::text,true);
 r:=public.warehouse_command(org,gen_random_uuid(),'warehouse.count_record',jsonb_build_object('lot_id',lot_key,'counted_qty','18','counted_kg','900','note','Conteo antes de reserva'));count_key:=(r->>'id')::uuid;
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 r:=public.quick_dispatch(org,gen_random_uuid(),p||jsonb_build_object('branch_id',dest));trip_key:=(r->>'id')::uuid;
 begin perform public.warehouse_command(org,gen_random_uuid(),'warehouse.count_review',jsonb_build_object('id',count_key,'revision',1,'decision','reconcile','note','Conteo desactualizado'));raise exception 'stale count accepted';exception when sqlstate '22023' then if sqlerrm<>'count snapshot changed; recount required' then raise;end if;end;
 perform public.warehouse_command(org,gen_random_uuid(),'warehouse.count_review',jsonb_build_object('id',count_key,'revision',1,'decision','reject','note','Requiere nuevo conteo'));
 if exists(select 1 from public.integrity_findings where organization_id=org) then raise exception 'inventory integrity discrepancy';end if;
 perform set_config('request.jwt.claim.sub',outsider::text,true);
 if exists(select 1 from public.warehouse_transfers where organization_id=org) or exists(select 1 from public.warehouse_counts where organization_id=org) or exists(select 1 from public.warehouse_lot_status where organization_id=org) then raise exception 'tenant leak';end if;
end $check$;
reset role;
select 'PASS: whole-lot transfer, stock isolation, independent count loss, stale snapshot and tenant isolation' as result;
rollback;