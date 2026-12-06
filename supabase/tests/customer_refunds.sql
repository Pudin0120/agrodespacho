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

do $$
declare org uuid:='b1000000-0000-4000-8000-000000000001'; other_org uuid:='b1000000-0000-4000-8000-000000000002';
 branch uuid:='c1000000-0000-4000-8000-000000000001'; supplier uuid:='d1000000-0000-4000-8000-000000000001';
 customer uuid:='d1000000-0000-4000-8000-000000000002'; driver uuid:='d1000000-0000-4000-8000-000000000003';
 vehicle uuid:='e1000000-0000-4000-8000-000000000001'; product uuid:='f1000000-0000-4000-8000-000000000001'; presentation uuid:='f2000000-0000-4000-8000-000000000001';
 accountant uuid:='a1000000-0000-4000-8000-000000000004'; owner_id uuid:='a1000000-0000-4000-8000-000000000001';
 p jsonb; r jsonb; purchase uuid; pl uuid; lot uuid; sale uuid; sl uuid; trip uuid; item uuid; settlement uuid; price_id uuid; terms_id uuid; k uuid:=gen_random_uuid(); failed boolean; queue_id uuid; sim_job uuid; sim_req uuid; sim jsonb; profile_key uuid; subject_key uuid; source_settlement uuid; sale_series uuid; supplier_series uuid; invoice_key uuid; other_invoice uuid; ar1 uuid; ar2 uuid; template jsonb; correction_id uuid; addition_id uuid; direct_lot uuid; direct_item uuid; direct_trip uuid; freight_id uuid; other_item uuid; logistics_actor uuid:='a1000000-0000-4000-8000-000000000002';
refund_key uuid; refund_pay uuid; reject_pay uuid; refund_req uuid:=gen_random_uuid(); ledger_acct uuid; mapping_row record; voucher_key uuid; vat_voucher uuid; credit2_voucher uuid; cash_key uuid; cash_ledger_key uuid; event_key uuid; c1 uuid; c2 uuid; db_calc uuid; post_req uuid:=gen_random_uuid(); credit_series uuid; debit_series uuid; credit1 uuid; credit2 uuid; debit1 uuid; note_key uuid; note_calc uuid; original_vat numeric; rule_key uuid; second_rule uuid; calc uuid; req_calc uuid:=gen_random_uuid(); gross_before numeric; payload_before jsonb;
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
 if exists(select 1 from public.lot_cost_reconciliation where organization_id=org) or exists(select 1 from public.profitability_by_dimension where organization_id=org) or exists(select 1 from public.lot_valuation where organization_id=org) then raise exception 'FAIL logistics cost visibility';end if;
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

 
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 template:=jsonb_build_object('valid_from',date_trunc('year',current_date)::date,'valid_to',(date_trunc('year',current_date)+interval '1 year -1 day')::date,'regime','ordinary','vat_status','responsible','invoice_status','obligated','withholding_agent','yes','self_withholder','no','responsibilities',jsonb_build_array('05'),'evidence_reference','RUT FICTICIO');
 foreach subject_key in array array[null::uuid,supplier,customer] loop
  r:=public.tax_command(org,gen_random_uuid(),'tax.profile.create',template||jsonb_build_object('party_id',subject_key));profile_key:=(r->>'id')::uuid;
  perform set_config('request.jwt.claim.sub',accountant::text,true);
  perform public.tax_command(org,gen_random_uuid(),'tax.profile.approve',jsonb_build_object('id',profile_key));
  perform set_config('request.jwt.claim.sub',owner_id::text,true);
 end loop;
 select s.id into strict source_settlement from public.producer_settlements s join public.producer_settlement_lines l on l.organization_id=s.organization_id and l.settlement_id=s.id where s.organization_id=org and l.lot_id=direct_lot and s.status='approved';
 r:=public.document_command(org,gen_random_uuid(),'document.series.create',jsonb_build_object('document_kind','supplier_invoice','prefix','INT-PROV','first_number',1,'last_number',3,'valid_from',current_date,'valid_to',current_date+30));supplier_series:=(r->>'id')::uuid;
 r:=public.document_command(org,gen_random_uuid(),'document.series.create',jsonb_build_object('document_kind','sale_invoice','prefix','INT-VENTA','first_number',1,'last_number',1,'valid_from',current_date,'valid_to',current_date+30));sale_series:=(r->>'id')::uuid;
 perform set_config('request.jwt.claim.sub',accountant::text,true);
 perform public.document_command(org,gen_random_uuid(),'document.series.approve',jsonb_build_object('id',supplier_series));
 perform public.document_command(org,gen_random_uuid(),'document.series.approve',jsonb_build_object('id',sale_series));
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 r:=public.document_command(org,gen_random_uuid(),'document.create',jsonb_build_object('source_kind','producer','source_id',source_settlement,'document_date',current_date,'external_number','PROV-1','external_issue_date',current_date,'evidence_reference','Factura ficticia recibida'));invoice_key:=(r->>'id')::uuid;
 perform set_config('request.jwt.claim.sub',accountant::text,true);
 perform public.document_command(org,gen_random_uuid(),'document.prepare',jsonb_build_object('id',invoice_key,'series_id',supplier_series));
 if not exists(select 1 from public.business_documents where id=invoice_key and document_kind='supplier_invoice' and external_number='PROV-1' and base_amount=6000000 and status='prepared') then raise exception 'FAIL supplier document';end if;
 failed:=false;begin perform public.document_command(org,gen_random_uuid(),'document.queue',jsonb_build_object('id',invoice_key));exception when no_data_found then failed:=true;end;
 if not failed then raise exception 'FAIL received invoice outbound';end if;
 r:=public.treasury_command(org,gen_random_uuid(),'receivable.create',jsonb_build_object('dispatch_item_id',direct_item,'business_date',current_date,'due_date',current_date));ar1:=(r->>'id')::uuid;
 r:=public.treasury_command(org,gen_random_uuid(),'receivable.create',jsonb_build_object('dispatch_item_id',other_item,'business_date',current_date,'due_date',current_date));ar2:=(r->>'id')::uuid;
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 perform public.treasury_command(org,gen_random_uuid(),'receivable.approve',jsonb_build_object('id',ar1));
 perform public.treasury_command(org,gen_random_uuid(),'receivable.approve',jsonb_build_object('id',ar2));
 r:=public.document_command(org,gen_random_uuid(),'document.create',jsonb_build_object('source_kind','receivable','source_id',ar1,'document_date',current_date,'evidence_reference','Venta propia ficticia'));invoice_key:=(r->>'id')::uuid;
 r:=public.document_command(org,gen_random_uuid(),'document.create',jsonb_build_object('source_kind','receivable','source_id',ar2,'document_date',current_date,'evidence_reference','Venta propia ficticia segunda'));other_invoice:=(r->>'id')::uuid;
 perform set_config('request.jwt.claim.sub',accountant::text,true);
 perform public.document_command(org,gen_random_uuid(),'document.prepare',jsonb_build_object('id',invoice_key,'series_id',sale_series));
 if not exists(select 1 from public.business_documents where id=invoice_key and document_kind='sale_invoice' and base_amount=160000 and status='prepared') or not exists(select 1 from public.document_lines where document_id=invoice_key and quantity=2 and unit='bag' and unit_price=80000) then raise exception 'FAIL direct sale lines';end if;
 failed:=false;begin perform public.document_command(org,gen_random_uuid(),'document.prepare',jsonb_build_object('id',other_invoice,'series_id',sale_series));exception when raise_exception then if sqlerrm='document series exhausted' then failed:=true;else raise;end if;end;
 if not failed then raise exception 'FAIL exhaustion';end if;
 if not exists(select 1 from public.document_series_availability where id=sale_series and remaining=0 and availability='exhausted') then raise exception 'FAIL series projection';end if;
 if not exists(select 1 from public.business_documents where id=other_invoice and status='draft' and internal_number is null) then raise exception 'FAIL exhausted transaction rollback';end if;

 queue_id:=(public.document_command(org,gen_random_uuid(),'document.queue',jsonb_build_object('id',invoice_key))->>'id')::uuid;

 select amount_due into strict gross_before from public.customer_balances where organization_id=org and receivable_id=ar1;
 if not exists(select 1 from public.document_fiscal_readiness where document_id=invoice_key and readiness='missing_product_rule') then raise exception 'missing rule not detected';end if;
 begin perform public.product_fiscal_command(org,gen_random_uuid(),'fiscal_calc.create',jsonb_build_object('document_id',invoice_key,'tax_included',true));raise exception 'missing rule accepted';exception when sqlstate '22023' then if sqlerrm<>'approved product fiscal rule missing' then raise;end if;end;
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 p:=jsonb_build_object('product_id',product,'valid_from',current_date-1,'valid_to',current_date+30,'treatment','taxed','vat_rate','19','legal_reference','Regla ficticia para prueba, no constituye tratamiento legal');
 r:=public.product_fiscal_command(org,gen_random_uuid(),'product_tax.create',p);rule_key:=(r->>'id')::uuid;
 r:=public.product_fiscal_command(org,gen_random_uuid(),'product_tax.create',p||'{"treatment":"excluded","vat_rate":"0"}');second_rule:=(r->>'id')::uuid;
 begin perform public.product_fiscal_command(org,gen_random_uuid(),'product_tax.review',jsonb_build_object('id',rule_key,'decision','approved','note','Revisión propia'));raise exception 'self review accepted';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub',accountant::text,true);
 perform public.product_fiscal_command(org,gen_random_uuid(),'product_tax.review',jsonb_build_object('id',rule_key,'decision','approved','note','Regla de prueba comprobada'));
 begin perform public.product_fiscal_command(org,gen_random_uuid(),'product_tax.review',jsonb_build_object('id',second_rule,'decision','approved','note','Regla superpuesta'));raise exception 'overlap accepted';exception when sqlstate '22023' then if sqlerrm<>'overlapping approved fiscal rules' then raise;end if;end;
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 p:=jsonb_build_object('document_id',invoice_key,'tax_included',true);
 r:=public.product_fiscal_command(org,req_calc,'fiscal_calc.create',p);calc:=(r->>'id')::uuid;
 if public.product_fiscal_command(org,req_calc,'fiscal_calc.create',p)<>r then raise exception 'replay mismatch';end if;
 if not exists(select 1 from public.document_fiscal_calculations where id=calc and commercial_total=160000 and net_amount=round(160000::numeric*100/119,2) and vat_amount=round(160000::numeric*19/119,2) and payload->'external_transmission_allowed'='false'::jsonb) then raise exception 'calculation mismatch';end if;
 perform set_config('request.jwt.claim.sub',accountant::text,true);
 perform public.product_fiscal_command(org,gen_random_uuid(),'fiscal_calc.review',jsonb_build_object('id',calc,'decision','approved','note','Desglose verificado'));
 if not exists(select 1 from public.document_fiscal_readiness where document_id=invoice_key and readiness='tax_reviewed') then raise exception 'review not reflected';end if;
 if (select amount_due from public.customer_balances where receivable_id=ar1)<>gross_before then raise exception 'calculation changed receivable';end if;
 if not exists(select 1 from public.document_dispatch_queue where id=queue_id and status='awaiting_adapter' and payload->'not_a_fiscal_document'='true'::jsonb) then raise exception 'calculation changed queue';end if;

 select vat_amount into strict original_vat from public.document_fiscal_calculations where id=calc;
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 r:=public.document_command(org,gen_random_uuid(),'document.series.create',jsonb_build_object('document_kind','credit_note','prefix','INT-NC','first_number',1,'last_number',5,'valid_from',current_date,'valid_to',current_date+30));credit_series:=(r->>'id')::uuid;
 r:=public.document_command(org,gen_random_uuid(),'document.series.create',jsonb_build_object('document_kind','debit_note','prefix','INT-ND','first_number',1,'last_number',5,'valid_from',current_date,'valid_to',current_date+30));debit_series:=(r->>'id')::uuid;
 perform set_config('request.jwt.claim.sub',accountant::text,true);
 perform public.document_command(org,gen_random_uuid(),'document.series.approve',jsonb_build_object('id',credit_series));
 perform public.document_command(org,gen_random_uuid(),'document.series.approve',jsonb_build_object('id',debit_series));
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 p:=jsonb_build_object('original_id',invoice_key,'document_kind','credit_note','amount','53333.33','document_date',current_date,'reason','Ajuste ficticio uno','evidence_reference','Soporte ficticio');
 r:=public.document_command(org,gen_random_uuid(),'document.note',p);credit1:=(r->>'id')::uuid;
 r:=public.document_command(org,gen_random_uuid(),'document.note',p||'{"amount":"106666.67"}');credit2:=(r->>'id')::uuid;
 r:=public.document_command(org,gen_random_uuid(),'document.note',p||'{"document_kind":"debit_note","amount":"100.00"}');debit1:=(r->>'id')::uuid;
 perform set_config('request.jwt.claim.sub',accountant::text,true);
 perform public.document_command(org,gen_random_uuid(),'document.prepare',jsonb_build_object('id',credit1,'series_id',credit_series));
 perform public.document_command(org,gen_random_uuid(),'document.prepare',jsonb_build_object('id',credit2,'series_id',credit_series));
 perform public.document_command(org,gen_random_uuid(),'document.prepare',jsonb_build_object('id',debit1,'series_id',debit_series));
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 -- Calculate credits in reverse order; allocation depends on preparation, not calculation order.
 foreach note_key in array array[credit2,credit1,debit1] loop
  r:=public.product_fiscal_command(org,gen_random_uuid(),'fiscal_calc.create',jsonb_build_object('document_id',note_key,'tax_included',true));note_calc:=(r->>'id')::uuid;
  perform set_config('request.jwt.claim.sub',accountant::text,true);
  perform public.product_fiscal_command(org,gen_random_uuid(),'fiscal_calc.review',jsonb_build_object('id',note_calc,'decision','approved','note','Ajuste comprobado'));
  perform set_config('request.jwt.claim.sub',owner_id::text,true);
 end loop;
 if (select sum(vat_amount) from public.document_fiscal_calculations where document_id in(credit1,credit2) and status='approved')<>original_vat or (select sum(commercial_total) from public.document_fiscal_calculations where document_id in(credit1,credit2))<>160000 then raise exception 'cumulative note rounding mismatch';end if;
 if not exists(select 1 from public.document_fiscal_calculations where document_id=credit2 and payload->>'previous_credit_total'='53333.33' and payload->>'original_calculation_id'=calc::text and payload->'external_transmission_allowed'='false'::jsonb) then raise exception 'original note trace mismatch';end if;
 if not exists(select 1 from public.document_fiscal_calculations where document_id=debit1 and vat_amount=15.97 and status='approved') then raise exception 'debit note mismatch';end if;
 r:=public.document_command(org,gen_random_uuid(),'document.note',p||'{"amount":"0.01"}');note_key:=(r->>'id')::uuid;
 perform set_config('request.jwt.claim.sub',accountant::text,true);
 begin perform public.document_command(org,gen_random_uuid(),'document.prepare',jsonb_build_object('id',note_key,'series_id',credit_series));raise exception 'excess cumulative credit accepted';exception when raise_exception then if sqlerrm<>'cumulative notes exceed original base' then raise;end if;end;
 if (select amount_due from public.customer_balances where receivable_id=ar1)<>gross_before then raise exception 'note changed receivable';end if;

 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 perform public.ledger_command(org,gen_random_uuid(),'ledger.period',jsonb_build_object('month_start',date_trunc('month',current_date)::date));
 for mapping_row in select * from (values('customer_ar','1301','asset','debit'),('direct_sales','4101','income','credit'),('sales_vat_ap','2408','liability','credit'),('customer_refund_ap','2390','liability','credit'))x(purpose,code_value,cls,side) loop
  r:=public.ledger_command(org,gen_random_uuid(),'ledger.account',jsonb_build_object('code',mapping_row.code_value,'name',mapping_row.purpose,'account_class',mapping_row.cls,'normal_side',mapping_row.side,'is_postable',true));ledger_acct:=(r->>'id')::uuid;
  perform public.ledger_command(org,gen_random_uuid(),'ledger.rule',jsonb_build_object('purpose',mapping_row.purpose,'account_id',ledger_acct));
 end loop;
 r:=public.ledger_command(org,gen_random_uuid(),'ledger.account','{"code":"1101","name":"Banco prueba","account_class":"asset","normal_side":"debit","is_postable":true}');cash_ledger_key:=(r->>'id')::uuid;
 r:=public.treasury_command(org,gen_random_uuid(),'cash.create','{"name":"Banco prueba","account_kind":"bank"}');cash_key:=(r->>'id')::uuid;
 perform public.ledger_command(org,gen_random_uuid(),'ledger.cash_map',jsonb_build_object('cash_account_id',cash_key,'account_id',cash_ledger_key));
 r:=public.ledger_command(org,gen_random_uuid(),'ledger.source',jsonb_build_object('source_kind','receivable','source_id',ar1));voucher_key:=(r->>'id')::uuid;
 perform set_config('request.jwt.claim.sub',accountant::text,true);
 perform public.ledger_command(org,gen_random_uuid(),'ledger.post',jsonb_build_object('id',voucher_key));
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 p:=jsonb_build_object('calculation_id',calc,'evidence_reference','Soporte ficticio de prueba','reason','Reclasificación fiscal ficticia','confirmed_tax_effect',true);
 r:=public.sales_tax_posting_command(org,post_req,'sales_tax.prepare',p);vat_voucher:=(r->>'id')::uuid;
 if public.sales_tax_posting_command(org,post_req,'sales_tax.prepare',p)<>r then raise exception 'VAT replay failed';end if;
 if (select amount_due from public.customer_balances where receivable_id=ar1)<>160000 then raise exception 'draft VAT changed balance';end if;
 begin perform public.ledger_command(org,gen_random_uuid(),'ledger.post',jsonb_build_object('id',vat_voucher));raise exception 'self post accepted';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub',accountant::text,true);
 perform public.ledger_command(org,gen_random_uuid(),'ledger.post',jsonb_build_object('id',vat_voucher));
 if not exists(select 1 from public.sales_vat_monthly where organization_id=org and generated_vat_delta=original_vat and receivable_delta=0 and income_delta=-original_vat) then raise exception 'VAT reclassification mismatch';end if;
 select id into strict c1 from public.document_fiscal_calculations where document_id=credit1 and status='approved';
 select id into strict c2 from public.document_fiscal_calculations where document_id=credit2 and status='approved';
 select id into strict db_calc from public.document_fiscal_calculations where document_id=debit1 and status='approved';
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 begin perform public.sales_tax_posting_command(org,gen_random_uuid(),'sales_tax.prepare',p||jsonb_build_object('calculation_id',c2));raise exception 'out of order credit accepted';exception when sqlstate '22023' then if sqlerrm<>'post earlier credit adjustments first' then raise;end if;end;
 r:=public.sales_tax_posting_command(org,gen_random_uuid(),'sales_tax.prepare',p||jsonb_build_object('calculation_id',c1));voucher_key:=(r->>'id')::uuid;
 if (select amount_due from public.customer_balances where receivable_id=ar1)<>160000 then raise exception 'draft credit changed balance';end if;
 perform set_config('request.jwt.claim.sub',accountant::text,true);
 perform public.ledger_command(org,gen_random_uuid(),'ledger.post',jsonb_build_object('id',voucher_key));
 if (select amount_due from public.customer_balances where receivable_id=ar1)<>106666.67 then raise exception 'posted credit mismatch';end if;
 perform set_config('request.jwt.claim.sub',owner_id::text,true);

 r:=public.treasury_command(org,gen_random_uuid(),'customer.receive',jsonb_build_object('account_id',cash_key,'customer_id',customer,'amount','100000','business_date',current_date,'external_reference','REFUND-FIXTURE-RECEIPT','allocations',jsonb_build_array(jsonb_build_object('receivable_id',ar1,'amount','100000'))));event_key:=(r->>'id')::uuid;
 r:=public.ledger_command(org,gen_random_uuid(),'ledger.source',jsonb_build_object('source_kind','treasury','source_id',event_key));voucher_key:=(r->>'id')::uuid;
 perform set_config('request.jwt.claim.sub',accountant::text,true);
 perform public.ledger_command(org,gen_random_uuid(),'ledger.post',jsonb_build_object('id',voucher_key));
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 p:=p||jsonb_build_object('calculation_id',c2);
 begin perform public.sales_tax_posting_command(org,gen_random_uuid(),'sales_tax.prepare',p);raise exception 'implicit refund accepted';exception when sqlstate '22023' then if sqlerrm<>'credit exceeds unpaid balance; refund workflow required' then raise;end if;end;
 r:=public.sales_tax_posting_command(org,gen_random_uuid(),'sales_tax.prepare',p||'{"confirmed_refund_obligation":true}');credit2_voucher:=(r->>'id')::uuid;
 if (select amount_due from public.customer_balances where receivable_id=ar1)<>6666.67 or exists(select 1 from public.customer_refund_balances where organization_id=org) then raise exception 'draft refund changed obligations';end if;
 perform set_config('request.jwt.claim.sub',accountant::text,true);
 perform public.ledger_command(org,gen_random_uuid(),'ledger.post',jsonb_build_object('id',credit2_voucher));
 select posting_id into strict refund_key from public.customer_refund_balances where organization_id=org and amount_due=100000;
 if (select amount_due from public.customer_balances where receivable_id=ar1)<>0 then raise exception 'negative or incorrect AR';end if;
 if not exists(select 1 from public.finance_open_positions where source_kind='customer_refund' and source_id=refund_key and amount_due=100000) then raise exception 'refund missing liquidity';end if;
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 p:=jsonb_build_object('posting_id',refund_key,'account_id',cash_key,'amount','60000','business_date',current_date,'external_reference','REFUND-PARTIAL-1','evidence_reference','Soporte ficticio de devolución','payment_confirmed',true);
 r:=public.customer_refund_command(org,refund_req,'customer_refund.propose',p);refund_pay:=(r->>'id')::uuid;
 if public.customer_refund_command(org,refund_req,'customer_refund.propose',p)<>r then raise exception 'refund replay failed';end if;
 begin perform public.customer_refund_command(org,gen_random_uuid(),'customer_refund.propose',p||'{"external_reference":"REFUND-OVER","amount":"50000"}');raise exception 'over-reservation accepted';exception when sqlstate '22023' then if sqlerrm<>'invalid refund amount date or support' then raise;end if;end;
 begin perform public.customer_refund_command(org,gen_random_uuid(),'customer_refund.review',jsonb_build_object('id',refund_pay,'decision','approved','note','Revisión propia'));raise exception 'self refund approved';exception when insufficient_privilege then null;end;
 if (select balance from public.cash_account_balances where account_id=cash_key)<>100000 then raise exception 'draft altered cash';end if;
 if not exists(select 1 from public.ledger_close_findings where organization_id=org and finding_kind='customer_refund_pending' and source_id=refund_pay) then raise exception 'pending refund close finding absent';end if;
 perform set_config('request.jwt.claim.sub',accountant::text,true);
 perform public.customer_refund_command(org,gen_random_uuid(),'customer_refund.review',jsonb_build_object('id',refund_pay,'decision','approved','note','Pago real comprobado'));
 if not exists(select 1 from public.customer_refund_balances where posting_id=refund_key and paid=60000 and amount_due=40000 and pending_amount=0) then raise exception 'partial refund mismatch';end if;
 if (select balance from public.cash_account_balances where account_id=cash_key)<>40000 then raise exception 'cash refund mismatch';end if;
 if not exists(select 1 from public.ledger_auxiliary_reconciliation where organization_id=org and purposes='customer_refund_ap' and reconciliation_status='matched' and auxiliary_net_debit=-40000) then raise exception 'refund auxiliary mismatch';end if;
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 r:=public.customer_refund_command(org,gen_random_uuid(),'customer_refund.propose',p||'{"amount":"40000","external_reference":"REFUND-PARTIAL-2"}');reject_pay:=(r->>'id')::uuid;
 perform set_config('request.jwt.claim.sub',accountant::text,true);
 perform public.customer_refund_command(org,gen_random_uuid(),'customer_refund.review',jsonb_build_object('id',reject_pay,'decision','rejected','note','Soporte no comprobado'));
 if not exists(select 1 from public.customer_refund_balances where posting_id=refund_key and pending_amount=0 and amount_due=40000) then raise exception 'rejected payment did not release';end if;
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 r:=public.customer_refund_command(org,gen_random_uuid(),'customer_refund.propose',p||'{"amount":"40000","external_reference":"REFUND-PARTIAL-2"}');refund_pay:=(r->>'id')::uuid;
 perform set_config('request.jwt.claim.sub',accountant::text,true);
 perform public.customer_refund_command(org,gen_random_uuid(),'customer_refund.review',jsonb_build_object('id',refund_pay,'decision','approved','note','Segundo pago comprobado'));
 if (select amount_due from public.customer_refund_balances where posting_id=refund_key)<>0 or (select balance from public.cash_account_balances where account_id=cash_key)<>0 then raise exception 'final refund mismatch';end if;
 if exists(select 1 from public.finance_open_positions where source_id=refund_key and source_kind='customer_refund') then raise exception 'settled refund still open';end if;
 if (select count(*) from public.treasury_events where organization_id=org and kind='customer_refund')<>2 then raise exception 'duplicate refund cash';end if;
 if (select count(*) from public.customer_refund_payments where organization_id=org and status='approved' and voucher_id is not null)<>2 then raise exception 'missing posted vouchers';end if;
 perform set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000003',true);
 if exists(select 1 from public.customer_refund_balances where organization_id=org) or exists(select 1 from public.customer_refund_payments where organization_id=org) then raise exception 'tenant leak';end if;
end $$;
reset role;
select 'PASS: excess credit allocation, reviewed partial refunds, reservations, exact cash and ledger, tenant isolation' result;
rollback;