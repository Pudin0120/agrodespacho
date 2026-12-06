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
 p jsonb; r jsonb; purchase uuid; pl uuid; lot uuid; sale uuid; sl uuid; trip uuid; item uuid; settlement uuid; price_id uuid; terms_id uuid; k uuid:=gen_random_uuid(); failed boolean; trace jsonb; mapping record; account_key uuid; voucher_key uuid; base_settlement uuid; source_rec record; rec_key uuid; cap_key uuid; correction_id uuid; addition_id uuid; direct_lot uuid; direct_item uuid; direct_trip uuid; freight_id uuid; other_item uuid; logistics_actor uuid:='a1000000-0000-4000-8000-000000000002';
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
 if exists(select 1 from public.ledger_monthly_management_summary where organization_id=org) or exists(select 1 from public.inventory_accounting_balances where organization_id=org) or exists(select 1 from public.commission_accounting_candidates where organization_id=org) or exists(select 1 from public.inventory_ledger_sources where organization_id=org) or exists(select 1 from public.inventory_accounting_candidates where organization_id=org) or exists(select 1 from public.lot_cost_reconciliation where organization_id=org) or exists(select 1 from public.profitability_by_dimension where organization_id=org) or exists(select 1 from public.lot_valuation where organization_id=org) then raise exception 'FAIL logistics cost visibility';end if;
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

 
 perform public.ledger_command(org,gen_random_uuid(),'ledger.period',jsonb_build_object('month_start',date_trunc('month',current_date)::date));
 for mapping in select * from (values ('customer_ar','asset','debit','1301'),('direct_sales','income','credit','4101'),('consignment_clearing','liability','credit','2301'),('purchase_clearing','asset','debit','1401'),('producer_ap','liability','credit','2201'),('inventory_asset','asset','debit','1402'),('cost_of_sales','cost','debit','6101'),('inventory_loss','expense','debit','5191'),('commission_income','income','credit','4102')) q(purpose,cls,side,code_value) loop
  r:=public.ledger_command(org,gen_random_uuid(),'ledger.account',jsonb_build_object('code',mapping.code_value,'name',mapping.purpose,'account_class',mapping.cls,'normal_side',mapping.side,'is_postable',true));account_key:=(r->>'id')::uuid;
  perform public.ledger_command(org,gen_random_uuid(),'ledger.rule',jsonb_build_object('purpose',mapping.purpose,'account_id',account_key));
 end loop;
 select s.id into strict base_settlement from public.producer_settlements s join public.producer_settlement_lines l on l.organization_id=s.organization_id and l.settlement_id=s.id where s.organization_id=org and l.lot_id=direct_lot and s.status='approved';
 if not exists(select 1 from public.inventory_accounting_candidates where source_id=direct_lot and readiness='producer_not_posted') then raise exception 'FAIL capitalization readiness';end if;
 failed:=false;begin perform public.ledger_command(org,gen_random_uuid(),'ledger.source',jsonb_build_object('source_kind','inventory_capital','source_id',direct_lot));exception when raise_exception then if sqlerrm like 'inventory source prerequisites not met:%' then failed:=true;else raise;end if;end;
 if not failed then raise exception 'FAIL premature capitalization';end if;
 for source_rec in select s.id from public.producer_settlements s where s.organization_id=org and s.status='approved' loop
  r:=public.ledger_command(org,gen_random_uuid(),'ledger.source',jsonb_build_object('source_kind','producer','source_id',source_rec.id));voucher_key:=(r->>'id')::uuid;
  perform set_config('request.jwt.claim.sub',accountant::text,true);
  perform public.ledger_command(org,gen_random_uuid(),'ledger.post',jsonb_build_object('id',voucher_key));
  perform set_config('request.jwt.claim.sub',owner_id::text,true);
 end loop;
 r:=public.ledger_command(org,gen_random_uuid(),'ledger.source',jsonb_build_object('source_kind','inventory_capital','source_id',direct_lot));cap_key:=(r->>'id')::uuid;
 perform set_config('request.jwt.claim.sub',accountant::text,true);
 perform public.ledger_command(org,gen_random_uuid(),'ledger.reject',jsonb_build_object('id',cap_key,'reason','Revisión de prueba'));
 r:=public.ledger_command(org,gen_random_uuid(),'ledger.source',jsonb_build_object('source_kind','inventory_capital','source_id',direct_lot));cap_key:=(r->>'id')::uuid;
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 perform public.ledger_command(org,gen_random_uuid(),'ledger.post',jsonb_build_object('id',cap_key));
 for source_rec in select c.source_kind,c.source_id from public.inventory_accounting_candidates c where c.organization_id=org and c.readiness='ready' order by c.source_kind,c.source_id loop
  r:=public.ledger_command(org,gen_random_uuid(),'ledger.source',jsonb_build_object('source_kind',source_rec.source_kind,'source_id',source_rec.source_id));voucher_key:=(r->>'id')::uuid;
  perform set_config('request.jwt.claim.sub',accountant::text,true);
  perform public.ledger_command(org,gen_random_uuid(),'ledger.post',jsonb_build_object('id',voucher_key));
  perform set_config('request.jwt.claim.sub',owner_id::text,true);
 end loop;
 if exists(select 1 from public.inventory_accounting_candidates where organization_id=org) then raise exception 'FAIL remaining inventory queue';end if;
 if (select net_debit from public.ledger_account_balances where organization_id=org and code='1402') is distinct from 5340000::numeric then raise exception 'FAIL inventory base balance';end if;
 if (select net_debit from public.ledger_account_balances where organization_id=org and code='6101') is distinct from 540000::numeric then raise exception 'FAIL cost of sales';end if;
 if (select net_debit from public.ledger_account_balances where organization_id=org and code='5191') is distinct from 120000::numeric then raise exception 'FAIL inventory loss expense';end if;
 if (select net_debit from public.ledger_account_balances where organization_id=org and code='1401') is distinct from 0::numeric then raise exception 'FAIL clearing';end if;
 failed:=false;begin perform public.ledger_command(org,gen_random_uuid(),'ledger.source',jsonb_build_object('source_kind','commission_income','source_id',settlement));exception when raise_exception then if sqlerrm='receivable vouchers required' then failed:=true;else raise;end if;end;
 if not failed then raise exception 'FAIL premature commission';end if;
 r:=public.treasury_command(org,gen_random_uuid(),'receivable.create',jsonb_build_object('dispatch_item_id',item,'business_date',current_date,'due_date',current_date));rec_key:=(r->>'id')::uuid;
 perform set_config('request.jwt.claim.sub',accountant::text,true);
 perform public.treasury_command(org,gen_random_uuid(),'receivable.approve',jsonb_build_object('id',rec_key));
 r:=public.ledger_command(org,gen_random_uuid(),'ledger.source',jsonb_build_object('source_kind','receivable','source_id',rec_key));voucher_key:=(r->>'id')::uuid;
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 perform public.ledger_command(org,gen_random_uuid(),'ledger.post',jsonb_build_object('id',voucher_key));
 r:=public.ledger_command(org,gen_random_uuid(),'ledger.source',jsonb_build_object('source_kind','commission_income','source_id',settlement));voucher_key:=(r->>'id')::uuid;
 perform set_config('request.jwt.claim.sub',accountant::text,true);
 perform public.ledger_command(org,gen_random_uuid(),'ledger.post',jsonb_build_object('id',voucher_key));
 if (select net_debit from public.ledger_account_balances where organization_id=org and code='4102') is distinct from -32000::numeric then raise exception 'FAIL commission income';end if;
 if (select net_debit from public.ledger_account_balances where organization_id=org and code='2301') is distinct from -10000::numeric then raise exception 'FAIL residual deduction clearing';end if;
 if (select sum(net_debit) from public.ledger_account_balances where organization_id=org) is distinct from 0::numeric then raise exception 'FAIL balance';end if;
 if not exists(select 1 from public.inventory_accounting_balances where lot_id=direct_lot and accounting_base_balance=5340000 and managerial_stock_value=5429000 and managerial_additions=100000 and pending_sources=0) then raise exception 'FAIL inventory reconciliation report';end if;
 if exists(select 1 from public.commission_accounting_candidates where source_id=settlement) then raise exception 'FAIL commission queue';end if;
 if not exists(select 1 from public.ledger_monthly_management_summary where organization_id=org and month_start=date_trunc('month',current_date)::date and trial_difference=0 and monthly_income=32000 and monthly_cost=540000 and monthly_expense=120000 and consignment_clearing_balance=10000 and assets-liabilities-equity-cumulative_result=0) then raise exception 'FAIL monthly reporting';end if;

 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 trace:=public.dispatch_trace(org,direct_trip);
 if jsonb_array_length(trace->'items')<>2 or jsonb_array_length(trace->'producer_settlements')<>1 or jsonb_array_length(trace->'transport_contracts')<>1 then raise exception 'FAIL direct trace cardinality: %',trace;end if;
 if not exists(select 1 from jsonb_array_elements(trace->'vouchers') v where v->>'source_kind'='inventory_capital' and v->>'status'='posted') then raise exception 'FAIL capital voucher trace';end if;
 trace:=public.dispatch_trace(org,trip);
 if jsonb_array_length(trace->'items')<>1 or jsonb_array_length(trace->'receivables')<>1 or jsonb_array_length(trace->'producer_settlements')<>1 then raise exception 'FAIL consignment trace cardinality';end if;
 if not exists(select 1 from jsonb_array_elements(trace->'vouchers') v where v->>'source_kind'='commission_income' and v->>'status'='posted') then raise exception 'FAIL commission voucher trace';end if;
 if not exists(select 1 from public.integration_finance_queue where organization_id=org and task_kind='document_create') then raise exception 'FAIL pending document source';end if;
 perform set_config('request.jwt.claim.sub',accountant::text,true);
 trace:=public.dispatch_trace(org,trip);
 if trace->'evidence_count'<>'null'::jsonb then raise exception 'FAIL restricted evidence count';end if;
 perform set_config('request.jwt.claim.sub',owner_id::text,true);

 -- Fractional-cent acquisition: total 0.01 across 3 bultos, each correction independently reviewed.
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 r:=public.execute_operation(org,gen_random_uuid(),'purchase.create',jsonb_build_object('branch_id',branch,'supplier_id',supplier,'modality','direct','pricing','fixed','business_date',current_date,'lines',jsonb_build_array(jsonb_build_object('product_id',product,'presentation_id',presentation,'quantity','3','unit_price','0.0033'))));
 purchase:=(r->>'id')::uuid;pl:=(r->'line_ids'->>0)::uuid;
 r:=public.execute_operation(org,gen_random_uuid(),'stock.receive',jsonb_build_object('purchase_line_id',pl,'quantity','3','weight_kg','150','lot_code','ROUNDING-TEST'));lot:=(r->>'id')::uuid;
 r:=public.producer_command(org,gen_random_uuid(),'producer.create',jsonb_build_object('purchase_id',purchase,'business_date',current_date,'sources',jsonb_build_array(jsonb_build_object('lot_id',lot))));settlement:=(r->>'id')::uuid;
 perform set_config('request.jwt.claim.sub',accountant::text,true);
 perform public.producer_command(org,gen_random_uuid(),'producer.approve',jsonb_build_object('id',settlement));
 r:=public.ledger_command(org,gen_random_uuid(),'ledger.source',jsonb_build_object('source_kind','producer','source_id',settlement));voucher_key:=(r->>'id')::uuid;
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 perform public.ledger_command(org,gen_random_uuid(),'ledger.post',jsonb_build_object('id',voucher_key));
 r:=public.ledger_command(org,gen_random_uuid(),'ledger.source',jsonb_build_object('source_kind','inventory_capital','source_id',lot));voucher_key:=(r->>'id')::uuid;
 perform set_config('request.jwt.claim.sub',accountant::text,true);
 perform public.ledger_command(org,gen_random_uuid(),'ledger.post',jsonb_build_object('id',voucher_key));
 for idx in 1..3 loop
  perform set_config('request.jwt.claim.sub',logistics_actor::text,true);
  r:=public.stock_cost_command(org,gen_random_uuid(),'correction.create',jsonb_build_object('lot_id',lot,'kind','warehouse_loss','quantity','1','weight_kg','50','reason','Merma de prueba centavos'));correction_id:=(r->>'id')::uuid;
  perform set_config('request.jwt.claim.sub',owner_id::text,true);
  perform public.stock_cost_command(org,gen_random_uuid(),'correction.approve',jsonb_build_object('id',correction_id));
  r:=public.ledger_command(org,gen_random_uuid(),'ledger.source',jsonb_build_object('source_kind','inventory_loss','source_id',correction_id));
  if coalesce((r->>'zero_cost')::boolean,false) is distinct from (idx<>2) then raise exception 'FAIL fractional-cent distribution';end if;
  if idx=2 then voucher_key:=(r->>'id')::uuid;perform set_config('request.jwt.claim.sub',accountant::text,true);perform public.ledger_command(org,gen_random_uuid(),'ledger.post',jsonb_build_object('id',voucher_key));end if;
 end loop;
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 if not exists(select 1 from public.inventory_accounting_balances where lot_id=lot and capitalized_amount=0.01 and consumed_amount=0.01 and accounting_base_balance=0 and consumed_qty=3 and pending_sources=0) then raise exception 'FAIL fractional-cent conservation';end if;


 perform set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000002',true);
 if exists(select 1 from public.inventory_ledger_sources where organization_id=org) or exists(select 1 from public.inventory_accounting_candidates where organization_id=org) or exists(select 1 from public.lot_cost_reconciliation where organization_id=org) or exists(select 1 from public.profitability_by_dimension where organization_id=org) or exists(select 1 from public.lot_valuation where organization_id=org) or exists(select 1 from public.dispatch_item_profitability where organization_id=org) or exists(select 1 from public.producer_eligible_sources where organization_id=org) or exists(select 1 from public.open_valuation_candidates where organization_id=org) or exists(select 1 from public.producer_terms_candidates where organization_id=org) or exists(select 1 from public.producer_balances where organization_id=org) then raise exception 'FAIL logistics finance visibility';end if;
 failed:=false;begin perform public.producer_command(org,gen_random_uuid(),'producer.approve',jsonb_build_object('id',settlement));exception when insufficient_privilege then failed:=true;end;
 if not failed then raise exception 'FAIL logistics finance write';end if;
 if exists(select 1 from public.integration_finance_queue where organization_id=org) then raise exception 'FAIL logistics queue access';end if;
 failed:=false;begin perform public.dispatch_trace(org,trip);exception when insufficient_privilege then failed:=true;end;if not failed then raise exception 'FAIL logistics trace access';end if;
 perform set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000003',true);
 if exists(select 1 from public.producer_balances where organization_id=org) then raise exception 'FAIL tenant visibility';end if;
 failed:=false;begin perform public.producer_command(org,gen_random_uuid(),'producer.create',p);exception when insufficient_privilege then failed:=true;end;
 if not failed then raise exception 'FAIL tenant command';end if;
 if exists(select 1 from public.integration_finance_queue where organization_id=org) then raise exception 'FAIL other tenant queue';end if;
 failed:=false;begin perform public.dispatch_trace(org,trip);exception when insufficient_privilege then failed:=true;end;if not failed then raise exception 'FAIL other tenant trace';end if;
end $$;
reset role;
select 'PASS: trace source deduplication, direct and consignment links, accounting vouchers, pending sources, role and tenant separation' as result;
rollback;
