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
set local role authenticated;
select set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000001',true);

do $$
declare org uuid:='b1000000-0000-4000-8000-000000000001'; other_org uuid:='b1000000-0000-4000-8000-000000000002';
 branch uuid:='c1000000-0000-4000-8000-000000000001'; supplier uuid:='d1000000-0000-4000-8000-000000000001';
 customer uuid:='d1000000-0000-4000-8000-000000000002'; driver uuid:='d1000000-0000-4000-8000-000000000003';
 vehicle uuid:='e1000000-0000-4000-8000-000000000001'; product uuid:='f1000000-0000-4000-8000-000000000001'; presentation uuid:='f2000000-0000-4000-8000-000000000001';
 accountant uuid:='a1000000-0000-4000-8000-000000000004'; owner_id uuid:='a1000000-0000-4000-8000-000000000001';
 p jsonb; r jsonb; purchase uuid; pl uuid; lot uuid; sale uuid; sl uuid; trip uuid; item uuid; settlement uuid; price_id uuid; terms_id uuid; k uuid:=gen_random_uuid(); failed boolean; report jsonb; correction_id uuid; addition_id uuid; direct_lot uuid; direct_item uuid; direct_trip uuid; freight_id uuid; other_item uuid; logistics_actor uuid:='a1000000-0000-4000-8000-000000000002';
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
 
 direct_lot:=lot;
 if not exists(select 1 from public.lot_valuation where lot_id=direct_lot and valuation_status='valued' and base_cost=6000000 and stock_value=6000000) then raise exception 'FAIL initial lot valuation';end if;
 p:=jsonb_build_object('lot_id',direct_lot,'concept','inbound_freight','amount','100000','external_reference','INBOUND-TEST','reason','Costo de adquisición ficticio');
 r:=public.stock_cost_command(org,gen_random_uuid(),'cost.create',p);addition_id:=(r->>'id')::uuid;
 failed:=false;begin perform public.stock_cost_command(org,gen_random_uuid(),'cost.approve',jsonb_build_object('id',addition_id));exception when insufficient_privilege then failed:=true;end;
 if not failed then raise exception 'FAIL self cost approval';end if;
 perform set_config('request.jwt.claim.sub',accountant::text,true);
 perform public.stock_cost_command(org,gen_random_uuid(),'cost.approve',jsonb_build_object('id',addition_id));
 if not exists(select 1 from public.lot_valuation where lot_id=direct_lot and total_cost=6100000 and unit_cost=61000) then raise exception 'FAIL landed cost';end if;
 perform set_config('request.jwt.claim.sub',logistics_actor::text,true);
 if exists(select 1 from public.bi_delivery_facts where organization_id=org) or exists(select 1 from public.bi_price_history where organization_id=org) or exists(select 1 from public.bi_stock_position where organization_id=org) or exists(select 1 from public.lot_cost_reconciliation where organization_id=org) or exists(select 1 from public.profitability_by_dimension where organization_id=org) or exists(select 1 from public.lot_valuation where organization_id=org) then raise exception 'FAIL logistics cost visibility';end if;
 p:=jsonb_build_object('lot_id',direct_lot,'kind','warehouse_loss','quantity','2','weight_kg','98','reason','Merma ficticia en bodega');
 r:=public.stock_cost_command(org,gen_random_uuid(),'correction.create',p);correction_id:=(r->>'id')::uuid;
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 perform public.stock_cost_command(org,gen_random_uuid(),'correction.approve',jsonb_build_object('id',correction_id));
 if not exists(select 1 from public.stock_lots where id=direct_lot and on_hand_qty=98 and on_hand_kg=4802) then raise exception 'FAIL warehouse loss';end if;
 r:=public.execute_operation(org,gen_random_uuid(),'sale.create',jsonb_build_object('customer_id',customer,'pricing','fixed','business_date',current_date,'lines',jsonb_build_array(jsonb_build_object('product_id',product,'presentation_id',presentation,'quantity','10','unit_price','80000'))));
 sale:=(r->>'id')::uuid;sl:=(r->'line_ids'->>0)::uuid;
 p:=jsonb_build_object('branch_id',branch,'driver_id',driver,'vehicle_id',vehicle,'scheduled_date',current_date,'stops',jsonb_build_array(
 jsonb_build_object('customer_id',customer,'destination','Destino A','contact_name','Test','contact_phone','000','items',jsonb_build_array(jsonb_build_object('sale_line_id',sl,'lot_id',direct_lot,'quantity','3','weight_kg','147'))),
 jsonb_build_object('customer_id',customer,'destination','Destino B','contact_name','Test','contact_phone','000','items',jsonb_build_array(jsonb_build_object('sale_line_id',sl,'lot_id',direct_lot,'quantity','7','weight_kg','343')))));
 r:=public.execute_operation(org,gen_random_uuid(),'dispatch.create',p);direct_trip:=(r->>'id')::uuid;
 perform public.execute_operation(org,gen_random_uuid(),'dispatch.depart',jsonb_build_object('id',direct_trip));
 select id into strict direct_item from public.dispatch_items where dispatch_id=direct_trip and quantity=3;
 select id into strict other_item from public.dispatch_items where dispatch_id=direct_trip and quantity=7;
 perform public.execute_operation(org,gen_random_uuid(),'dispatch.deliver',jsonb_build_object('id',direct_trip,'item_id',direct_item,'accepted_qty','2','rejected_qty','1','missing_qty','0','receiver_name','Test','notes','Rechazo ficticio'));
 perform public.execute_operation(org,gen_random_uuid(),'dispatch.deliver',jsonb_build_object('id',direct_trip,'item_id',other_item,'accepted_qty','7','rejected_qty','0','missing_qty','0','receiver_name','Test'));
 perform set_config('request.jwt.claim.sub',logistics_actor::text,true);
 r:=public.stock_cost_command(org,gen_random_uuid(),'correction.create',jsonb_build_object('kind','delivery_return','dispatch_item_id',direct_item,'quantity','1','weight_kg','49','reason','Retorno inspeccionado de prueba'));correction_id:=(r->>'id')::uuid;
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 perform public.stock_cost_command(org,gen_random_uuid(),'correction.approve',jsonb_build_object('id',correction_id));
 if not exists(select 1 from public.lot_valuation where lot_id=direct_lot and on_hand_qty=89 and stock_value=5429000) then raise exception 'FAIL returned lot value';end if;
 if not exists(select 1 from public.delivery_difference_balances where dispatch_item_id=direct_item and returned_qty=1 and unresolved_qty=0) then raise exception 'FAIL return resolution';end if;
 failed:=false;begin perform public.stock_cost_command(org,gen_random_uuid(),'correction.create',jsonb_build_object('kind','delivery_return','dispatch_item_id',direct_item,'quantity','1','weight_kg','49','reason','Segundo retorno inválido'));exception when raise_exception then if sqlerrm='return exceeds rejected quantity or lot capacity' then failed:=true;else raise;end if;end;
 if not failed then raise exception 'FAIL duplicate return';end if;
 r:=public.finance_command(org,gen_random_uuid(),'transport.create',jsonb_build_object('dispatch_id',direct_trip,'beneficiary_id',driver,'kind','freight','rate_unit','trip','quantity_basis','shipped','unit_rate','1.01'));freight_id:=(r->>'id')::uuid;
 perform set_config('request.jwt.claim.sub',accountant::text,true);
 perform public.finance_command(org,gen_random_uuid(),'transport.authorize',jsonb_build_object('id',freight_id));
 perform public.finance_command(org,gen_random_uuid(),'transport.calculate',jsonb_build_object('id',freight_id));
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 perform public.finance_command(org,gen_random_uuid(),'transport.approve',jsonb_build_object('id',freight_id));
 if (select sum(allocated_amount) from public.dispatch_cost_allocations where contract_id=freight_id) is distinct from 1.01::numeric then raise exception 'FAIL exact freight allocation';end if;
 if (select sum(provisional_contribution) from public.dispatch_item_profitability where dispatch_id=direct_trip) is distinct from 170998.99::numeric then raise exception 'FAIL direct contribution';end if;
 if not exists(select 1 from public.lot_cost_reconciliation where lot_id=direct_lot and quantity_difference=0 and warehouse_loss_cost=122000 and accepted_cost=549000) then raise exception 'FAIL lot reconciliation';end if;
 if not exists(select 1 from public.profitability_by_dimension where dimension='dispatch' and dimension_id=direct_trip and known_contribution=170998.99 and item_count=2 and incomplete_items=0) then raise exception 'FAIL dispatch rollup';end if;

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
 
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 if not exists(select 1 from public.lot_valuation where lot_id=lot and valuation_status='third_party' and stock_value is null) then raise exception 'FAIL third party stock valuation';end if;
 if not exists(select 1 from public.dispatch_item_profitability where dispatch_item_id=item and commission_amount=32000 and provisional_contribution=32000 and unresolved_qty=2) then raise exception 'FAIL commission margin';end if;
 perform set_config('request.jwt.claim.sub',logistics_actor::text,true);
 r:=public.stock_cost_command(org,gen_random_uuid(),'correction.create',jsonb_build_object('kind','delivery_loss','dispatch_item_id',item,'quantity','2','reason','Diferencias no recuperadas de prueba'));correction_id:=(r->>'id')::uuid;
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 perform public.stock_cost_command(org,gen_random_uuid(),'correction.approve',jsonb_build_object('id',correction_id));
 if not exists(select 1 from public.delivery_difference_balances where dispatch_item_id=item and loss_qty=2 and unresolved_qty=0) then raise exception 'FAIL loss resolution';end if;
 if not exists(select 1 from public.lot_cost_reconciliation where lot_id=lot and quantity_difference=0 and delivery_loss_qty=2 and stock_value is null) then raise exception 'FAIL consigned quantity reconciliation';end if;

 
 perform public.price_record(org,gen_random_uuid(),jsonb_build_object('product_id',product,'presentation_id',presentation,'market','Prueba','price_date',current_date,'price_type','purchase','amount','60000','source','Ficticio'));
 perform public.price_record(org,gen_random_uuid(),jsonb_build_object('product_id',product,'presentation_id',presentation,'market','Prueba','price_date',current_date,'price_type','purchase','amount','61000','source','Ficticio corregido'));
 perform public.price_record(org,gen_random_uuid(),jsonb_build_object('product_id',product,'presentation_id',presentation,'market','Prueba','price_date',current_date,'price_type','sale','amount','80000','source','Ficticio'));
 perform public.price_record(org,gen_random_uuid(),jsonb_build_object('product_id',product,'presentation_id',presentation,'market','Prueba','price_date',current_date,'price_type','reference','amount','75000','source','Referencia ficticia'));
 if not exists(select 1 from public.bi_price_history where organization_id=org and market='Prueba' and purchase_price=61000 and sale_price=80000 and reference_price=75000 and price_spread=19000 and markup_percent=31.15) then raise exception 'FAIL latest price and spread';end if;
 report:=public.bi_report(org,current_date,current_date,'dispatch',30);
 if (report->'overview'->>'items')::int<>3 or (report->'overview'->>'dispatches')::int<>2 or (report->'overview'->>'known_contribution')::numeric<>202998.99 or (report->'overview'->>'commissions')::numeric<>32000 or (report->'overview'->>'third_party_sales')::numeric<>640000 or (report->'overview'->>'incomplete_items')::int<>1 then raise exception 'FAIL analytics overview: %',report->'overview';end if;
 if (report->>'group_count')::int<>2 or not exists(select 1 from jsonb_array_elements(report->'groups') g where g->>'dimension_key'=direct_trip::text and (g->>'known_contribution')::numeric=170998.99) then raise exception 'FAIL grouped contribution';end if;
 report:=public.bi_report(org,current_date,current_date,'vehicle',7);
 if (report->>'group_count')::int<>1 or (report->'groups'->0->>'label')<>'TEST123' then raise exception 'FAIL vehicle dimension';end if;
 report:=public.bi_report(org,current_date-1,current_date-1,'product',30);
 if (report->'overview'->>'items')::int<>0 or jsonb_array_length(report->'groups')<>0 or report->'overview'->'known_contribution'<>'null'::jsonb then raise exception 'FAIL empty date window';end if;
 failed:=false;begin perform public.bi_report(org,current_date-400,current_date,'product',30);exception when invalid_parameter_value then failed:=true;end;if not failed then raise exception 'FAIL range limit';end if;

 perform set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000002',true);
 if exists(select 1 from public.lot_cost_reconciliation where organization_id=org) or exists(select 1 from public.profitability_by_dimension where organization_id=org) or exists(select 1 from public.lot_valuation where organization_id=org) or exists(select 1 from public.dispatch_item_profitability where organization_id=org) or exists(select 1 from public.producer_eligible_sources where organization_id=org) or exists(select 1 from public.open_valuation_candidates where organization_id=org) or exists(select 1 from public.producer_terms_candidates where organization_id=org) or exists(select 1 from public.producer_balances where organization_id=org) then raise exception 'FAIL logistics finance visibility';end if;
 failed:=false;begin perform public.producer_command(org,gen_random_uuid(),'producer.approve',jsonb_build_object('id',settlement));exception when insufficient_privilege then failed:=true;end;
 if not failed then raise exception 'FAIL logistics finance write';end if;
 failed:=false;begin perform public.bi_report(org,current_date,current_date,'product',30);exception when insufficient_privilege then failed:=true;end;if not failed then raise exception 'FAIL report role';end if;
 perform set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000003',true);
 if exists(select 1 from public.producer_balances where organization_id=org) then raise exception 'FAIL tenant visibility';end if;
 failed:=false;begin perform public.producer_command(org,gen_random_uuid(),'producer.create',p);exception when insufficient_privilege then failed:=true;end;
 if not failed then raise exception 'FAIL tenant command';end if;
 failed:=false;begin perform public.bi_report(org,current_date,current_date,'product',30);exception when insufficient_privilege then failed:=true;end;if not failed then raise exception 'FAIL report tenant';end if;
end $$;
reset role;
select 'PASS: management contribution, consignment separation, latest prices, dimension rollups, date bounds, stock visibility and tenant isolation' as result;
rollback;
