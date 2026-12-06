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
insert into public.parties(id,organization_id,display_name,person_type) values('d1000000-0000-4000-8000-000000000099','b1000000-0000-4000-8000-000000000001','Recaudador ficticio','legal');
set local role authenticated;
select set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000001',true);

do $$
declare org uuid:='b1000000-0000-4000-8000-000000000001'; other_org uuid:='b1000000-0000-4000-8000-000000000002';
 branch uuid:='c1000000-0000-4000-8000-000000000001'; supplier uuid:='d1000000-0000-4000-8000-000000000001';
 customer uuid:='d1000000-0000-4000-8000-000000000002'; driver uuid:='d1000000-0000-4000-8000-000000000003';
 vehicle uuid:='e1000000-0000-4000-8000-000000000001'; product uuid:='f1000000-0000-4000-8000-000000000001'; presentation uuid:='f2000000-0000-4000-8000-000000000001';
 accountant uuid:='a1000000-0000-4000-8000-000000000004'; owner_id uuid:='a1000000-0000-4000-8000-000000000001';
 p jsonb; r jsonb; purchase uuid; pl uuid; lot uuid; sale uuid; sl uuid; trip uuid; item uuid; settlement uuid; price_id uuid; terms_id uuid; k uuid:=gen_random_uuid(); failed boolean; authority_id uuid:='d1000000-0000-4000-8000-000000000099'; mapping_rec record; acct uuid; bank_ledger uuid; voucher_key uuid; fiscal_key uuid; levy_obligation uuid; assessment_rec record; remit_key uuid; fiscal_event uuid; profile_key uuid; rule_key uuid; levy_key uuid; assessment_key uuid; direct_settlement uuid; direct_line uuid; consignment_line uuid; unit_key uuid; subject_key uuid; template jsonb; rule_payload jsonb; test_year int:=extract(year from current_date)::int; bank uuid; cash uuid; ar uuid; adv uuid; ev uuid; mv uuid; st uuid; original_pay uuid; original_settlement uuid; x jsonb;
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
 
 -- Continue on the approved consignment settlement from the producer suite.
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 r:=public.treasury_command(org,gen_random_uuid(),'cash.create',jsonb_build_object('name','Banco prueba','account_kind','bank'));bank:=(r->>'id')::uuid;
 r:=public.treasury_command(org,gen_random_uuid(),'cash.create',jsonb_build_object('name','Caja prueba','account_kind','cash'));cash:=(r->>'id')::uuid;
 perform public.treasury_command(org,gen_random_uuid(),'cash.opening',jsonb_build_object('account_id',bank,'amount','3000000','business_date',current_date,'external_reference','OPEN-TEST','notes','Saldo inicial ficticio'));
 p:=jsonb_build_object('account_id',bank,'target_account_id',cash,'amount','500000','business_date',current_date,'external_reference','TRANSFER-TEST');
 r:=public.treasury_command(org,gen_random_uuid(),'cash.transfer',p);ev:=(r->>'id')::uuid;
 if (select sum(balance) from public.cash_account_balances where organization_id=org)<>3000000 then raise exception 'FAIL transfer conservation';end if;
 if not exists(select 1 from public.cash_account_balances where account_id=cash and balance=500000) then raise exception 'FAIL transfer destination';end if;
 failed:=false;begin perform public.treasury_command(org,gen_random_uuid(),'cash.transfer',p||'{"amount":"3000001","external_reference":"OVER-TRANSFER"}');exception when raise_exception then if sqlerrm='insufficient cash account balance' then failed:=true;else raise;end if;end;
 if not failed then raise exception 'FAIL insufficient funds';end if;
 select id into strict mv from public.cash_movements where event_id=ev and account_id=bank;
 r:=public.treasury_command(org,gen_random_uuid(),'bank.add',jsonb_build_object('account_id',bank,'external_id','EXTRACT-01','business_date',current_date,'amount','500000','direction','out','description','Traslado ficticio'));st:=(r->>'id')::uuid;
 perform public.treasury_command(org,gen_random_uuid(),'bank.match',jsonb_build_object('statement_id',st,'movement_id',mv));
 if not exists(select 1 from public.bank_reconciliation_queue where statement_id=st and reconciled) or not exists(select 1 from public.cash_journal where movement_id=mv and reconciled) then raise exception 'FAIL reconciliation projection';end if;
 failed:=false;begin perform public.treasury_command(org,gen_random_uuid(),'bank.match',jsonb_build_object('statement_id',st,'movement_id',mv));exception when unique_violation then failed:=true;end;
 if not failed then raise exception 'FAIL duplicate match';end if;
 if not exists(select 1 from public.receivable_candidates where dispatch_item_id=item and gross_amount=640000) then raise exception 'FAIL receivable candidate projection';end if;
 p:=jsonb_build_object('dispatch_item_id',item,'business_date',current_date,'due_date',current_date+15);
 r:=public.treasury_command(org,gen_random_uuid(),'receivable.create',p);ar:=(r->>'id')::uuid;
 if exists(select 1 from public.receivable_candidates where dispatch_item_id=item) then raise exception 'FAIL allocated candidate visibility';end if;
 if not exists(select 1 from public.customer_receivables where id=ar and gross_amount=640000 and quantity=8) then raise exception 'FAIL receivable value';end if;
 failed:=false;begin perform public.treasury_command(org,gen_random_uuid(),'receivable.create',p);exception when unique_violation then failed:=true;end;
 if not failed then raise exception 'FAIL duplicate receivable';end if;
 failed:=false;begin perform public.treasury_command(org,gen_random_uuid(),'receivable.approve',jsonb_build_object('id',ar));exception when insufficient_privilege then failed:=true;end;
 if not failed then raise exception 'FAIL self approval';end if;
 perform set_config('request.jwt.claim.sub',accountant::text,true);
 perform public.treasury_command(org,gen_random_uuid(),'receivable.approve',jsonb_build_object('id',ar));
 p:=jsonb_build_object('account_id',bank,'customer_id',customer,'amount','200000','business_date',current_date,'external_reference','COLLECT-TEST','allocations',jsonb_build_array(jsonb_build_object('receivable_id',ar,'amount','200000')));
 k:=gen_random_uuid();r:=public.treasury_command(org,k,'customer.receive',p);
 if public.treasury_command(org,k,'customer.receive',p) is distinct from r then raise exception 'FAIL receipt idempotency';end if;
 if not exists(select 1 from public.customer_balances where receivable_id=ar and amount_due=440000 and paid=200000) then raise exception 'FAIL collection';end if;
 failed:=false;begin perform public.treasury_command(org,gen_random_uuid(),'customer.receive',p||'{"amount":"200001","external_reference":"BAD-ALLOCATION"}');exception when raise_exception then if sqlerrm='receipt allocations must equal received amount' then failed:=true;else raise;end if;end;
 if not failed or exists(select 1 from public.treasury_events where external_reference='BAD-ALLOCATION') then raise exception 'FAIL allocation rollback';end if;
 failed:=false;begin perform public.treasury_command(org,gen_random_uuid(),'customer.receive',p||jsonb_build_object('amount','440001','external_reference','OVER-COLLECTION','allocations',jsonb_build_array(jsonb_build_object('receivable_id',ar,'amount','440001'))));exception when raise_exception then if sqlerrm='collection exceeds receivable balance' then failed:=true;else raise;end if;end;
 if not failed then raise exception 'FAIL excessive collection';end if;
 r:=public.treasury_command(org,gen_random_uuid(),'advance.create',jsonb_build_object('account_id',cash,'purchase_id',purchase,'amount','300000','business_date',current_date,'external_reference','PROD-ADV-TEST','notes','Anticipo ficticio'));adv:=(r->>'id')::uuid;
 perform public.treasury_command(org,gen_random_uuid(),'advance.apply',jsonb_build_object('advance_id',adv,'settlement_id',settlement,'amount','200000'));
 if not exists(select 1 from public.producer_balances where settlement_id=settlement and amount_due=398000 and advances_applied=200000) then raise exception 'FAIL applied advance';end if;
 failed:=false;begin perform public.producer_command(org,gen_random_uuid(),'producer.pay',jsonb_build_object('id',settlement,'amount','398001','method','cash','external_reference','ADV-OVER-PAY','business_date',current_date));exception when raise_exception then if sqlerrm='payment exceeds approved balance' then failed:=true;else raise;end if;end;
 if not failed then raise exception 'FAIL legacy payment guard';end if;
 perform public.treasury_command(org,gen_random_uuid(),'advance.refund',jsonb_build_object('account_id',cash,'advance_id',adv,'amount','100000','business_date',current_date,'external_reference','ADV-REFUND'));
 if not exists(select 1 from public.producer_advance_balances where advance_id=adv and available=0 and refunded=100000) then raise exception 'FAIL advance refund';end if;
 select id into strict original_pay from public.producer_payments where organization_id=org and external_reference='PROD-001';
 if not exists(select 1 from public.unposted_financial_cash where source_id=original_pay and source_kind='producer') then raise exception 'FAIL unposted queue';end if;
 perform public.treasury_command(org,gen_random_uuid(),'cash.link_producer',jsonb_build_object('account_id',bank,'payment_id',original_pay));
 if exists(select 1 from public.unposted_financial_cash where source_id=original_pay and source_kind='producer') then raise exception 'FAIL posted queue';end if;
 failed:=false;begin perform public.treasury_command(org,gen_random_uuid(),'cash.link_producer',jsonb_build_object('account_id',bank,'payment_id',original_pay));exception when unique_violation then failed:=true;end;
 if not failed then raise exception 'FAIL duplicate subledger posting';end if;
 if not exists(select 1 from public.cash_account_balances where account_id=bank and balance=1700000) or not exists(select 1 from public.cash_account_balances where account_id=cash and balance=300000) then raise exception 'FAIL treasury end balances';end if;

 
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 select s.id,l.id into strict direct_settlement,direct_line from public.producer_settlements s join public.producer_settlement_lines l on l.organization_id=s.organization_id and l.settlement_id=s.id where s.organization_id=org and s.status='approved' and s.modality='direct';
 select id into strict consignment_line from public.producer_settlement_lines where organization_id=org and settlement_id=settlement;
 template:=jsonb_build_object('valid_from',make_date(test_year,1,1),'valid_to',make_date(test_year,12,31),'regime','ordinary','vat_status','not_responsible','invoice_status','not_obligated','withholding_agent','yes','self_withholder','no','municipality_code','15001','responsibilities',jsonb_build_array('05'),'evidence_reference','RUT FICTICIO');
 foreach subject_key in array array[null::uuid,supplier,customer] loop
  r:=public.tax_command(org,gen_random_uuid(),'tax.profile.create',template||jsonb_build_object('party_id',subject_key));profile_key:=(r->>'id')::uuid;
  failed:=false;begin perform public.tax_command(org,gen_random_uuid(),'tax.profile.approve',jsonb_build_object('id',profile_key));exception when insufficient_privilege then failed:=true;end;
  if not failed then raise exception 'FAIL profile self review';end if;
  perform set_config('request.jwt.claim.sub',accountant::text,true);
  perform public.tax_command(org,gen_random_uuid(),'tax.profile.approve',jsonb_build_object('id',profile_key));
  perform set_config('request.jwt.claim.sub',owner_id::text,true);
 end loop;
 r:=public.tax_command(org,gen_random_uuid(),'tax.profile.create',template||jsonb_build_object('party_id',supplier));profile_key:=(r->>'id')::uuid;
 perform set_config('request.jwt.claim.sub',accountant::text,true);
 failed:=false;begin perform public.tax_command(org,gen_random_uuid(),'tax.profile.approve',jsonb_build_object('id',profile_key));exception when raise_exception then if sqlerrm='overlapping approved fiscal profile' then failed:=true;else raise;end if;end;
 if not failed then raise exception 'FAIL overlapping profile';end if;
 perform public.tax_command(org,gen_random_uuid(),'tax.profile.reject',jsonb_build_object('id',profile_key,'reason','Perfil duplicado ficticio'));
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 r:=public.tax_command(org,gen_random_uuid(),'tax.unit.create',jsonb_build_object('tax_year',test_year,'amount_cop','50000','legal_reference','UVT FICTICIA SOLO PRUEBA'));unit_key:=(r->>'id')::uuid;
 rule_payload:=jsonb_build_object('code','TEST-WH','name','Retención ficticia','tax_kind','income_withholding','jurisdiction','CO','source_kind','producer','valid_from',make_date(test_year,1,1),'valid_to',make_date(test_year,12,31),'base_kind','gross','rate_percent','2.5','threshold','10','threshold_unit','UVT','threshold_mode','full','rounding_scale',2,'legal_reference','REGLA FICTICIA SOLO PRUEBA');
 r:=public.tax_command(org,gen_random_uuid(),'tax.rule.create',rule_payload);rule_key:=(r->>'id')::uuid;
 perform set_config('request.jwt.claim.sub',accountant::text,true);
 perform public.tax_command(org,gen_random_uuid(),'tax.rule.approve',jsonb_build_object('id',rule_key));
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 p:=jsonb_build_object('source_kind','producer','source_id',direct_settlement,'rule_id',rule_key,'decision','applicable','evidence_reference','SOPORTE FICTICIO','decision_reason','Base y condiciones verificadas en prueba');
 failed:=false;begin perform public.tax_command(org,gen_random_uuid(),'tax.assess.create',p);exception when no_data_found then failed:=true;end;
 if not failed then raise exception 'FAIL unapproved UVT';end if;
 perform set_config('request.jwt.claim.sub',accountant::text,true);
 perform public.tax_command(org,gen_random_uuid(),'tax.unit.approve',jsonb_build_object('id',unit_key));
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 k:=gen_random_uuid();r:=public.tax_command(org,k,'tax.assess.create',p);assessment_key:=(r->>'id')::uuid;
 if public.tax_command(org,k,'tax.assess.create',p) is distinct from r then raise exception 'FAIL tax idempotency';end if;
 if not exists(select 1 from public.tax_assessments where id=assessment_key and original_base=6000000 and threshold_cop=500000 and taxable_base=6000000 and amount=150000) then raise exception 'FAIL UVT threshold';end if;
 failed:=false;begin perform public.tax_command(org,gen_random_uuid(),'tax.assess.create',p);exception when unique_violation then failed:=true;end;
 if not failed then raise exception 'FAIL duplicate tax';end if;
 perform set_config('request.jwt.claim.sub',accountant::text,true);
 perform public.tax_command(org,gen_random_uuid(),'tax.assess.reject',jsonb_build_object('id',assessment_key,'reason','Revisión de prueba'));
 r:=public.tax_command(org,gen_random_uuid(),'tax.assess.create',p);assessment_key:=(r->>'id')::uuid;
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 perform public.tax_command(org,gen_random_uuid(),'tax.assess.approve',jsonb_build_object('id',assessment_key));
 r:=public.tax_command(org,gen_random_uuid(),'tax.rule.create',rule_payload||jsonb_build_object('code','TEST-WH-DUP'));profile_key:=(r->>'id')::uuid;
 perform set_config('request.jwt.claim.sub',accountant::text,true);
 failed:=false;begin perform public.tax_command(org,gen_random_uuid(),'tax.rule.approve',jsonb_build_object('id',profile_key));exception when raise_exception then if sqlerrm='overlapping approved fiscal rule' then failed:=true;else raise;end if;end;
 if not failed then raise exception 'FAIL overlapping rule';end if;
 perform public.tax_command(org,gen_random_uuid(),'tax.rule.reject',jsonb_build_object('id',profile_key,'reason','Regla duplicada'));
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 r:=public.tax_command(org,gen_random_uuid(),'tax.rule.create',rule_payload||jsonb_build_object('code','TEST-PAPA','name','Cuota de fomento prueba','tax_kind','potato_levy','source_kind','producer_line','product_id',product,'rate_percent','1','threshold','0','threshold_unit','COP'));levy_key:=(r->>'id')::uuid;
 perform set_config('request.jwt.claim.sub',accountant::text,true);
 perform public.tax_command(org,gen_random_uuid(),'tax.rule.approve',jsonb_build_object('id',levy_key));
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 p:=jsonb_build_object('source_kind','producer_line','source_id',direct_line,'rule_id',levy_key,'decision','applicable','evidence_reference','EVIDENCIA FICTICIA','decision_reason','Origen y etapa de recaudo de prueba');
 failed:=false;begin perform public.tax_command(org,gen_random_uuid(),'tax.assess.create',p);exception when raise_exception then if sqlerrm='potato levy requires origin, stage and prior collection review' then failed:=true;else raise;end if;end;
 if not failed then raise exception 'FAIL levy verification gate';end if;
 r:=public.tax_command(org,gen_random_uuid(),'tax.assess.create',p||'{"origin_confirmed":true,"collection_stage_confirmed":true,"prior_collection_checked":true}');assessment_key:=(r->>'id')::uuid;
 perform set_config('request.jwt.claim.sub',accountant::text,true);
 perform public.tax_command(org,gen_random_uuid(),'tax.assess.approve',jsonb_build_object('id',assessment_key));
 if not exists(select 1 from public.tax_assessments where id=assessment_key and amount=60000 and status='approved') then raise exception 'FAIL levy amount';end if;
 r:=public.tax_command(org,gen_random_uuid(),'tax.assess.create',p||jsonb_build_object('source_id',consignment_line,'decision','prior_collected','prior_collection_checked',true,'decision_reason','Recaudo anterior acreditado ficticio'));assessment_key:=(r->>'id')::uuid;
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 perform public.tax_command(org,gen_random_uuid(),'tax.assess.approve',jsonb_build_object('id',assessment_key));
 if not exists(select 1 from public.tax_assessments where id=assessment_key and amount=0 and decision='prior_collected') then raise exception 'FAIL prior collection';end if;
 if not exists(select 1 from public.tax_monthly_review where organization_id=org and tax_kind='potato_levy' and reviewed_amount=60000 and prior_collected_count=1 and approved_count=2) then raise exception 'FAIL fiscal monthly projection';end if;
 if not exists(select 1 from public.tax_document_review_queue where source_id=direct_settlement and document_route='review_support_document') then raise exception 'FAIL support route';end if;
 if not exists(select 1 from public.producer_balances where settlement_id=direct_settlement and amount_due=5000000) then raise exception 'FAIL fiscal review changed cash obligation';end if;

 
 perform public.ledger_command(org,gen_random_uuid(),'ledger.period',jsonb_build_object('month_start',date_trunc('month',current_date)::date));
 for mapping_rec in select * from (values ('purchase_clearing','asset','debit','1401'),('producer_ap','liability','credit','2201'),('income_withholding_ap','liability','credit','2361'),('potato_levy_ap','liability','credit','2362')) q(purpose,cls,side,code_value) loop
  r:=public.ledger_command(org,gen_random_uuid(),'ledger.account',jsonb_build_object('code',mapping_rec.code_value,'name',mapping_rec.purpose,'account_class',mapping_rec.cls,'normal_side',mapping_rec.side,'is_postable',true));acct:=(r->>'id')::uuid;
  perform public.ledger_command(org,gen_random_uuid(),'ledger.rule',jsonb_build_object('purpose',mapping_rec.purpose,'account_id',acct));
 end loop;
 r:=public.ledger_command(org,gen_random_uuid(),'ledger.account',jsonb_build_object('code','1101','name','Banco contable','account_class','asset','normal_side','debit','is_postable',true));bank_ledger:=(r->>'id')::uuid;
 perform public.ledger_command(org,gen_random_uuid(),'ledger.cash_map',jsonb_build_object('cash_account_id',bank,'account_id',bank_ledger));
 if (select count(*) from public.fiscal_deduction_candidates where organization_id=org and readiness='producer_not_posted')<>2 then raise exception 'FAIL prerequisites';end if;
 r:=public.ledger_command(org,gen_random_uuid(),'ledger.source',jsonb_build_object('source_kind','producer','source_id',direct_settlement));voucher_key:=(r->>'id')::uuid;
 perform set_config('request.jwt.claim.sub',accountant::text,true);
 perform public.ledger_command(org,gen_random_uuid(),'ledger.post',jsonb_build_object('id',voucher_key));
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 for assessment_rec in select c.assessment_id,c.tax_kind from public.fiscal_deduction_candidates c where c.organization_id=org and c.readiness='ready' loop
  p:=jsonb_build_object('assessment_id',assessment_rec.assessment_id,'authority_party_id',authority_id,'business_date',current_date,'due_date',current_date+30,'evidence_reference','Recaudador y vencimiento ficticios verificados');
  k:=gen_random_uuid();r:=public.fiscal_execution_command(org,k,'fiscal.create',p);fiscal_key:=(r->>'id')::uuid;
  if public.fiscal_execution_command(org,k,'fiscal.create',p) is distinct from r then raise exception 'FAIL fiscal idempotency';end if;
  failed:=false;begin perform public.fiscal_execution_command(org,gen_random_uuid(),'fiscal.approve',jsonb_build_object('id',fiscal_key));exception when insufficient_privilege then failed:=true;end;
  if not failed then raise exception 'FAIL fiscal self approval';end if;
  perform set_config('request.jwt.claim.sub',accountant::text,true);
  perform public.fiscal_execution_command(org,gen_random_uuid(),'fiscal.approve',jsonb_build_object('id',fiscal_key));
  failed:=false;begin perform public.fiscal_execution_command(org,gen_random_uuid(),'fiscal.remit',jsonb_build_object('obligation_id',fiscal_key));exception when raise_exception then if sqlerrm='fiscal obligation must be posted first' then failed:=true;else raise;end if;end;
  if not failed then raise exception 'FAIL premature remittance';end if;
  r:=public.ledger_command(org,gen_random_uuid(),'ledger.source',jsonb_build_object('source_kind','fiscal_obligation','source_id',fiscal_key));voucher_key:=(r->>'id')::uuid;
  perform set_config('request.jwt.claim.sub',owner_id::text,true);
  perform public.ledger_command(org,gen_random_uuid(),'ledger.post',jsonb_build_object('id',voucher_key));
  if assessment_rec.tax_kind='potato_levy' then levy_obligation:=fiscal_key;end if;
 end loop;
 if not exists(select 1 from public.producer_balances where settlement_id=direct_settlement and amount_due=4790000 and fiscal_withheld=210000 and cash_paid=1000000) then raise exception 'FAIL producer deduction';end if;
 if exists(select 1 from public.fiscal_deduction_candidates where organization_id=org) then raise exception 'FAIL duplicate candidate';end if;
 failed:=false;begin perform public.producer_command(org,gen_random_uuid(),'producer.pay',jsonb_build_object('id',direct_settlement,'amount','4790001','method','transfer','external_reference','FISCAL-OVERPAY','business_date',current_date));exception when raise_exception then if sqlerrm='payment exceeds approved balance' then failed:=true;else raise;end if;end;
 if not failed then raise exception 'FAIL producer overpay after fiscal deduction';end if;
 p:=jsonb_build_object('obligation_id',levy_obligation,'account_id',bank,'amount','30000','business_date',current_date,'external_reference','FISCAL-PARTIAL','evidence_reference','Pago parcial ficticio');
 r:=public.fiscal_execution_command(org,gen_random_uuid(),'fiscal.remit',p);remit_key:=(r->>'id')::uuid;
 if not exists(select 1 from public.fiscal_obligation_balances where obligation_id=levy_obligation and remitted=30000 and amount_due=30000 and posted) then raise exception 'FAIL partial remittance';end if;
 failed:=false;begin perform public.fiscal_execution_command(org,gen_random_uuid(),'fiscal.remit',p||'{"amount":"30001","external_reference":"FISCAL-EXCESS"}');exception when raise_exception then if sqlerrm='remittance exceeds fiscal balance' then failed:=true;else raise;end if;end;
 if not failed then raise exception 'FAIL excess remittance';end if;
 select event_id into strict fiscal_event from public.fiscal_remittances where id=remit_key;
 r:=public.ledger_command(org,gen_random_uuid(),'ledger.source',jsonb_build_object('source_kind','treasury','source_id',fiscal_event));voucher_key:=(r->>'id')::uuid;
 perform set_config('request.jwt.claim.sub',accountant::text,true);
 perform public.ledger_command(org,gen_random_uuid(),'ledger.post',jsonb_build_object('id',voucher_key));
 if (select net_debit from public.ledger_account_balances where organization_id=org and code='2361') is distinct from -150000::numeric or (select net_debit from public.ledger_account_balances where organization_id=org and code='2362') is distinct from -30000::numeric then raise exception 'FAIL fiscal ledger balances';end if;
 if (select net_debit from public.ledger_account_balances where account_id=bank_ledger) is distinct from -30000::numeric then raise exception 'FAIL fiscal cash posting';end if;
 if (select balance from public.cash_account_balances where account_id=bank) is distinct from 1670000::numeric then raise exception 'FAIL fiscal treasury balance';end if;
 if (select sum(net_debit) from public.ledger_account_balances where organization_id=org) is distinct from 0::numeric then raise exception 'FAIL fiscal balanced ledger';end if;
 if not exists(select 1 from public.fiscal_monthly_liabilities where organization_id=org and tax_kind='potato_levy' and recognized_amount=60000 and remitted_amount=30000 and outstanding_amount=30000 and unposted_count=0) then raise exception 'FAIL fiscal reporting';end if;
 if exists(select 1 from public.fiscal_posting_queue where organization_id=org) then raise exception 'FAIL posted queue';end if;

 perform set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000002',true);
 if exists(select 1 from public.fiscal_obligations where organization_id=org) or exists(select 1 from public.fiscal_remittances where organization_id=org) or exists(select 1 from public.fiscal_obligation_balances where organization_id=org) or exists(select 1 from public.tax_assessments where organization_id=org) or exists(select 1 from public.tax_source_documents where organization_id=org) or exists(select 1 from public.tax_document_review_queue where organization_id=org) or exists(select 1 from public.cash_journal where organization_id=org) or exists(select 1 from public.bank_reconciliation_queue where organization_id=org) or exists(select 1 from public.receivable_candidates where organization_id=org) or exists(select 1 from public.unposted_financial_cash where organization_id=org) or exists(select 1 from public.cash_account_balances where organization_id=org) or exists(select 1 from public.customer_balances where organization_id=org) or exists(select 1 from public.producer_eligible_sources where organization_id=org) or exists(select 1 from public.open_valuation_candidates where organization_id=org) or exists(select 1 from public.producer_terms_candidates where organization_id=org) or exists(select 1 from public.producer_balances where organization_id=org) then raise exception 'FAIL logistics finance visibility';end if;
 failed:=false;begin perform public.producer_command(org,gen_random_uuid(),'producer.approve',jsonb_build_object('id',settlement));exception when insufficient_privilege then failed:=true;end;
 if not failed then raise exception 'FAIL logistics finance write';end if;
 perform set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000003',true);
 if exists(select 1 from public.fiscal_obligations where organization_id=org) or exists(select 1 from public.fiscal_remittances where organization_id=org) or exists(select 1 from public.fiscal_obligation_balances where organization_id=org) or exists(select 1 from public.tax_assessments where organization_id=org) or exists(select 1 from public.tax_monthly_review where organization_id=org) or exists(select 1 from public.producer_balances where organization_id=org) then raise exception 'FAIL tenant visibility';end if;
 failed:=false;begin perform public.producer_command(org,gen_random_uuid(),'producer.create',p);exception when insufficient_privilege then failed:=true;end;
 if not failed then raise exception 'FAIL tenant command';end if;
end $$;
reset role;
select 'PASS: fiscal execution prerequisites, producer deduction, independent approval, partial remittance, overpayment prevention, treasury and ledger posting, reporting, tenant isolation' as result;
rollback;
