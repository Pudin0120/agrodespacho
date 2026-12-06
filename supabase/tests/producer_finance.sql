-- Run only against development/test. All fixtures rolled back.
begin;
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
set local role authenticated;
select set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000001',true);

do $$
declare org uuid:='b1000000-0000-4000-8000-000000000001'; other_org uuid:='b1000000-0000-4000-8000-000000000002';
 branch uuid:='c1000000-0000-4000-8000-000000000001'; supplier uuid:='d1000000-0000-4000-8000-000000000001';
 customer uuid:='d1000000-0000-4000-8000-000000000002'; driver uuid:='d1000000-0000-4000-8000-000000000003';
 vehicle uuid:='e1000000-0000-4000-8000-000000000001'; product uuid:='f1000000-0000-4000-8000-000000000001'; presentation uuid:='f2000000-0000-4000-8000-000000000001';
 accountant uuid:='a1000000-0000-4000-8000-000000000004'; owner_id uuid:='a1000000-0000-4000-8000-000000000001';
 p jsonb; r jsonb; purchase uuid; pl uuid; lot uuid; sale uuid; sl uuid; trip uuid; item uuid; settlement uuid; price_id uuid; terms_id uuid; k uuid:=gen_random_uuid(); failed boolean;
begin
 -- Direct purchase with open price: cannot settle before independently approved valuation.
 r:=public.execute_operation(org,gen_random_uuid(),'purchase.create',jsonb_build_object('branch_id',branch,'supplier_id',supplier,'modality','direct','pricing','open','business_date',current_date,'lines',jsonb_build_array(jsonb_build_object('product_id',product,'presentation_id',presentation,'quantity','100'))));
 purchase:=(r->>'id')::uuid;pl:=(r->'line_ids'->>0)::uuid;
 r:=public.execute_operation(org,gen_random_uuid(),'stock.receive',jsonb_build_object('purchase_line_id',pl,'quantity','100','weight_kg','4900','lot_code','PRODUCER-DIRECT'));lot:=(r->>'id')::uuid;
 p:=jsonb_build_object('purchase_id',purchase,'business_date',current_date,'sources',jsonb_build_array(jsonb_build_object('lot_id',lot)));
 failed:=false;begin perform public.producer_command(org,gen_random_uuid(),'producer.create',p);exception when no_data_found then failed:=true;end;
 if not failed then raise exception 'FAIL unvalued purchase';end if;
 if not exists(select 1 from public.open_valuation_candidates where line_id=pl) then raise exception 'FAIL valuation candidate';end if;
 r:=public.producer_command(org,gen_random_uuid(),'valuation.propose',jsonb_build_object('line_type','purchase','line_id',pl,'unit_price','60000','reason','Precio pactado de prueba'));price_id:=(r->>'id')::uuid;
 failed:=false;begin perform public.producer_command(org,gen_random_uuid(),'valuation.approve',jsonb_build_object('id',price_id));exception when insufficient_privilege then failed:=true;end;
 if not failed then raise exception 'FAIL self valuation approval';end if;
 perform set_config('request.jwt.claim.sub',accountant::text,true);
 perform public.producer_command(org,gen_random_uuid(),'valuation.approve',jsonb_build_object('id',price_id));
 if exists(select 1 from public.open_valuation_candidates where line_id=pl) or not exists(select 1 from public.producer_eligible_sources where source_id=lot and gross_amount=6000000) then raise exception 'FAIL eligible direct source';end if;
 r:=public.producer_command(org,gen_random_uuid(),'producer.create',p);settlement:=(r->>'id')::uuid;
 if not exists(select 1 from public.producer_settlements where id=settlement and gross_amount=6000000 and net_amount=6000000) then raise exception 'FAIL direct settlement';end if;
 failed:=false;begin perform public.producer_command(org,gen_random_uuid(),'producer.create',p);exception when unique_violation then failed:=true;end;
 if not failed then raise exception 'FAIL duplicate settlement';end if;
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 perform public.producer_command(org,gen_random_uuid(),'producer.reject',jsonb_build_object('id',settlement,'reason','Revisar soporte de prueba'));
 r:=public.producer_command(org,gen_random_uuid(),'producer.create',p);settlement:=(r->>'id')::uuid;
 failed:=false;begin perform public.producer_command(org,gen_random_uuid(),'producer.approve',jsonb_build_object('id',settlement));exception when insufficient_privilege then failed:=true;end;
 if not failed then raise exception 'FAIL self approval';end if;
 perform set_config('request.jwt.claim.sub',accountant::text,true);
 perform public.producer_command(org,gen_random_uuid(),'producer.approve',jsonb_build_object('id',settlement));
 p:=jsonb_build_object('id',settlement,'amount','1000000','method','transfer','external_reference','PROD-001','business_date',current_date);
 r:=public.producer_command(org,k,'producer.pay',p);
 if public.producer_command(org,k,'producer.pay',p) is distinct from r then raise exception 'FAIL payment replay';end if;
 if not exists(select 1 from public.producer_balances where settlement_id=settlement and paid=1000000 and amount_due=5000000) then raise exception 'FAIL producer balance';end if;
 failed:=false;begin perform public.producer_command(org,gen_random_uuid(),'producer.pay',p||'{"amount":"5000001","external_reference":"PROD-OVER"}');exception when raise_exception then if sqlerrm='payment exceeds approved balance' then failed:=true;else raise;end if;end;
 if not failed then raise exception 'FAIL producer overpayment';end if;
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 -- Consignment with open sale price and independently approved commission.
 r:=public.execute_operation(org,gen_random_uuid(),'purchase.create',jsonb_build_object('branch_id',branch,'supplier_id',supplier,'modality','consignment','pricing','open','business_date',current_date,'lines',jsonb_build_array(jsonb_build_object('product_id',product,'presentation_id',presentation,'quantity','10'))));
 purchase:=(r->>'id')::uuid;pl:=(r->'line_ids'->>0)::uuid;
 r:=public.execute_operation(org,gen_random_uuid(),'stock.receive',jsonb_build_object('purchase_line_id',pl,'quantity','10','weight_kg','500','lot_code','PRODUCER-CONSIGN'));lot:=(r->>'id')::uuid;
 r:=public.execute_operation(org,gen_random_uuid(),'sale.create',jsonb_build_object('customer_id',customer,'pricing','open','business_date',current_date,'lines',jsonb_build_array(jsonb_build_object('product_id',product,'presentation_id',presentation,'quantity','10'))));
 sale:=(r->>'id')::uuid;sl:=(r->'line_ids'->>0)::uuid;
 r:=public.producer_command(org,gen_random_uuid(),'valuation.propose',jsonb_build_object('line_type','sale','line_id',sl,'unit_price','80000','reason','Precio venta de prueba'));price_id:=(r->>'id')::uuid;
 if not exists(select 1 from public.producer_terms_candidates where purchase_id=purchase) then raise exception 'FAIL terms candidate';end if;
 r:=public.producer_command(org,gen_random_uuid(),'terms.propose',jsonb_build_object('purchase_id',purchase,'commission_kind','percent','commission_rate','5','reason','Comisión pactada ficticia'));terms_id:=(r->>'id')::uuid;
 perform set_config('request.jwt.claim.sub',accountant::text,true);
 perform public.producer_command(org,gen_random_uuid(),'valuation.approve',jsonb_build_object('id',price_id));
 perform public.producer_command(org,gen_random_uuid(),'terms.approve',jsonb_build_object('id',terms_id));
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 p:=jsonb_build_object('branch_id',branch,'driver_id',driver,'vehicle_id',vehicle,'scheduled_date',current_date,'stops',jsonb_build_array(jsonb_build_object('customer_id',customer,'destination','Prueba consignación','contact_name','Receptor ficticio','contact_phone','000','items',jsonb_build_array(jsonb_build_object('sale_line_id',sl,'lot_id',lot,'quantity','10','weight_kg','500')))));
 r:=public.execute_operation(org,gen_random_uuid(),'dispatch.create',p);trip:=(r->>'id')::uuid;
 perform public.execute_operation(org,gen_random_uuid(),'dispatch.depart',jsonb_build_object('id',trip));
 select id into strict item from public.dispatch_items where dispatch_id=trip;
 perform public.execute_operation(org,gen_random_uuid(),'dispatch.deliver',jsonb_build_object('id',trip,'item_id',item,'accepted_qty','8','rejected_qty','1','missing_qty','1','receiver_name','Test','notes','Dos unidades no aceptadas'));
 if not exists(select 1 from public.producer_eligible_sources where source_id=item and quantity=8 and gross_amount=640000 and commission_amount=32000) then raise exception 'FAIL eligible consignment projection';end if;
 p:=jsonb_build_object('purchase_id',purchase,'business_date',current_date,'sources',jsonb_build_array(jsonb_build_object('dispatch_item_id',item)),'adjustments',jsonb_build_array(jsonb_build_object('concept','agreed_expense','amount','-10000','reason','Gasto pactado de prueba')));
 r:=public.producer_command(org,gen_random_uuid(),'producer.create',p);settlement:=(r->>'id')::uuid;
 if not exists(select 1 from public.producer_settlements where id=settlement and gross_amount=640000 and commission_amount=32000 and net_amount=598000) then raise exception 'FAIL consignment calculation';end if;
 if not exists(select 1 from public.producer_settlement_lines where settlement_id=settlement and quantity=8 and valuation_id=price_id) then raise exception 'FAIL snapshot';end if;
 failed:=false;begin perform public.producer_command(org,gen_random_uuid(),'producer.create',p);exception when unique_violation then failed:=true;end;
 if not failed then raise exception 'FAIL duplicate delivery';end if;
 perform set_config('request.jwt.claim.sub',accountant::text,true);
 perform public.producer_command(org,gen_random_uuid(),'producer.approve',jsonb_build_object('id',settlement));
 perform set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000002',true);
 if exists(select 1 from public.producer_eligible_sources where organization_id=org) or exists(select 1 from public.open_valuation_candidates where organization_id=org) or exists(select 1 from public.producer_terms_candidates where organization_id=org) or exists(select 1 from public.producer_balances where organization_id=org) then raise exception 'FAIL logistics finance visibility';end if;
 failed:=false;begin perform public.producer_command(org,gen_random_uuid(),'producer.approve',jsonb_build_object('id',settlement));exception when insufficient_privilege then failed:=true;end;
 if not failed then raise exception 'FAIL logistics finance write';end if;
 perform set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000003',true);
 if exists(select 1 from public.producer_balances where organization_id=org) then raise exception 'FAIL tenant visibility';end if;
 failed:=false;begin perform public.producer_command(org,gen_random_uuid(),'producer.create',p);exception when insufficient_privilege then failed:=true;end;
 if not failed then raise exception 'FAIL tenant command';end if;
end $$;
reset role;
select 'PASS: producer open valuation, independent approval, duplicate prevention, rejection, payment, consignment commission, accepted quantities, read models and isolation' as result;
rollback;
