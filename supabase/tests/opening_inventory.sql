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
declare org uuid:='b1000000-0000-4000-8000-000000000001';owner_id uuid:='a1000000-0000-4000-8000-000000000001';admin_id uuid:='a1000000-0000-4000-8000-000000000004';branch uuid:='c1000000-0000-4000-8000-000000000001';product uuid:='f1000000-0000-4000-8000-000000000001';presentation uuid:='f2000000-0000-4000-8000-000000000001';customer uuid:='d1000000-0000-4000-8000-000000000002';driver uuid:='d1000000-0000-4000-8000-000000000003';vehicle uuid:='e1000000-0000-4000-8000-000000000001';cutoff date:=current_date-1;batch_key uuid;lot_key uuid;voucher_key uuid;sale_line uuid;trip uuid;item uuid;ar uuid;r jsonb;p jsonb;req uuid;m record;
begin
 perform public.company_setup_command(org,gen_random_uuid(),'setup.configure',jsonb_build_object('revision',0,'business_mode','mixed','migration_mode','legacy_import','intended_start',cutoff+1));
 perform public.ledger_command(org,gen_random_uuid(),'ledger.period',jsonb_build_object('month_start',date_trunc('month',cutoff)::date));
 if date_trunc('month',cutoff)<>date_trunc('month',current_date) then perform public.ledger_command(org,gen_random_uuid(),'ledger.period',jsonb_build_object('month_start',date_trunc('month',current_date)::date));end if;
 for m in select * from (values ('1401','Inventario','asset','debit','inventory_asset'),('3101','Apertura','equity','credit','opening_equity'),('6101','Costo venta','cost','debit','cost_of_sales'),('1301','Cartera','asset','debit','customer_ar'),('4101','Ventas','income','credit','direct_sales')) x(code,name,cls,side,purpose) loop
  r:=public.ledger_command(org,gen_random_uuid(),'ledger.account',jsonb_build_object('code',m.code,'name',m.name,'account_class',m.cls,'normal_side',m.side,'is_postable',true));
  perform public.ledger_command(org,gen_random_uuid(),'ledger.rule',jsonb_build_object('purpose',m.purpose,'account_id',r->>'id'));
 end loop;
 r:=public.opening_command(org,gen_random_uuid(),'opening.stage',jsonb_build_object('kind','inventory','cutoff_date',cutoff,'source_name','Conteo ficticio','declared_amount','100000','declared_kg','500','rows',jsonb_build_array(jsonb_build_object('reference','OLD-001','branch_id',branch,'presentation_id',presentation,'quantity','10','weight_kg','500','amount','100000'))));batch_key:=(r->>'id')::uuid;
 perform set_config('request.jwt.claim.sub',admin_id::text,true);
 perform public.opening_command(org,gen_random_uuid(),'opening.review',jsonb_build_object('id',batch_key,'revision',1,'decision','approve','note','Conteo físico conciliado'));
 req:=gen_random_uuid();p:=jsonb_build_object('id',batch_key,'revision',2,'note','Apertura física verificada');r:=public.opening_inventory_apply(org,req,p);
 if public.opening_inventory_apply(org,req,p)<>r then raise exception 'activation replay failed';end if;
 select lot_id,voucher_id into strict lot_key,voucher_key from public.opening_inventory_status where opening_batch_id=batch_key;
 if exists(select 1 from public.purchase_orders where organization_id=org) or not exists(select 1 from public.lot_valuation where lot_id=lot_key and stock_value=100000) then raise exception 'incorrect origin or valuation';end if;
 if exists(select 1 from public.stock_lot_operability where id=lot_key and operable) then raise exception 'unposted lot available';end if;
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 r:=public.execute_operation(org,gen_random_uuid(),'sale.create',jsonb_build_object('customer_id',customer,'pricing','fixed','business_date',current_date,'lines',jsonb_build_array(jsonb_build_object('product_id',product,'presentation_id',presentation,'quantity','3','unit_price','15000'))));sale_line:=(r->'line_ids'->>0)::uuid;
 p:=jsonb_build_object('branch_id',branch,'driver_id',driver,'vehicle_id',vehicle,'scheduled_date',current_date,'stops',jsonb_build_array(jsonb_build_object('customer_id',customer,'destination','Destino ficticio','contact_name','Test','contact_phone','000','items',jsonb_build_array(jsonb_build_object('sale_line_id',sale_line,'lot_id',lot_key,'quantity','3','weight_kg','150')))));
 begin perform public.execute_operation(org,gen_random_uuid(),'dispatch.create',p);raise exception 'unposted lot reserved';exception when sqlstate '22023' then if sqlerrm<>'opening inventory capitalization not posted' then raise;end if;end;
 perform public.ledger_command(org,gen_random_uuid(),'ledger.post',jsonb_build_object('id',voucher_key,'reason','Revisión independiente'));
 if not exists(select 1 from public.stock_lot_operability where id=lot_key and operable) then raise exception 'posted lot unavailable';end if;
 r:=public.execute_operation(org,gen_random_uuid(),'dispatch.create',p);trip:=(r->>'id')::uuid;
 perform public.execute_operation(org,gen_random_uuid(),'dispatch.depart',jsonb_build_object('id',trip));
 select id into strict item from public.dispatch_items where dispatch_id=trip;
 perform public.execute_operation(org,gen_random_uuid(),'dispatch.deliver',jsonb_build_object('id',trip,'item_id',item,'accepted_qty','3','rejected_qty','0','missing_qty','0','receiver_name','Test'));
 r:=public.ledger_command(org,gen_random_uuid(),'ledger.source',jsonb_build_object('source_kind','inventory_sale','source_id',item,'business_date',current_date));
 if not exists(select 1 from public.inventory_ledger_sources where dispatch_item_id=item and amount=30000) then raise exception 'incorrect cost of sales';end if;
 r:=public.treasury_command(org,gen_random_uuid(),'receivable.create',jsonb_build_object('dispatch_item_id',item,'business_date',current_date,'due_date',current_date));ar:=(r->>'id')::uuid;
 perform set_config('request.jwt.claim.sub',admin_id::text,true);
 perform public.treasury_command(org,gen_random_uuid(),'receivable.approve',jsonb_build_object('id',ar));
 perform public.ledger_command(org,gen_random_uuid(),'ledger.source',jsonb_build_object('source_kind','receivable','source_id',ar,'business_date',current_date));
 if not exists(select 1 from public.lot_valuation where lot_id=lot_key and on_hand_qty=7 and stock_value=70000) then raise exception 'remaining inventory incorrect';end if;
 if exists(select 1 from public.integrity_findings where organization_id=org) then raise exception 'integrity discrepancy';end if;
 r:=public.dispatch_integration_summary(org,trip);
 if r->'trace'->>'item_count'<>'1' or r->'trace'->>'trace_item_count'<>'1' or r->'trace'->'items'->0->>'lot_origin'<>'opening' or r->'trace'->'items'->0->>'lot_id'<>lot_key::text or r->'trace'->'items'->0->>'root_lot_id'<>lot_key::text or r->'trace'->'items'->0->>'opening_batch_id'<>batch_key::text or r->'trace'->'items'->0->>'purchase_id' is not null then raise exception 'opening/derived dispatch trace mismatch';end if;
 if jsonb_array_length(r->'trace'->'receivables')<1 then raise exception 'receivable omitted from trace';end if;
 perform set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000003',true);
 if exists(select 1 from public.opening_inventory_status where organization_id=org) or exists(select 1 from public.stock_lot_operability where organization_id=org) then raise exception 'tenant leak';end if;
end $check$;
reset role;
select 'PASS: opening stock, blocked reservation, capitalization, dispatch, cost and receivable accounting' as result;
rollback;