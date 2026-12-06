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
 p jsonb; r jsonb; purchase uuid; pl uuid; lot uuid; sale uuid; sl uuid; trip uuid; item uuid; settlement uuid; price_id uuid; terms_id uuid; k uuid:=gen_random_uuid(); failed boolean; period_id_value uuid; past_period uuid; ledger_bank uuid; ledger_cash uuid; acct uuid; equity uuid; exp uuid; manual_id uuid; reversal_id uuid; voucher_id_value uuid; src_row record; mapping_row record; amount_check numeric; bank uuid; cash uuid; ar uuid; adv uuid; ev uuid; mv uuid; st uuid; original_pay uuid; original_settlement uuid; x jsonb;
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
 r:=public.ledger_command(org,gen_random_uuid(),'ledger.period',jsonb_build_object('month_start',date_trunc('month',current_date)::date));period_id_value:=(r->>'id')::uuid;
 r:=public.ledger_command(org,gen_random_uuid(),'ledger.period',jsonb_build_object('month_start','2020-01-01'));past_period:=(r->>'id')::uuid;
 perform public.ledger_command(org,gen_random_uuid(),'ledger.close',jsonb_build_object('id',past_period,'reason','Cierre histórico de prueba'));
 if not exists(select 1 from public.ledger_close_snapshots where organization_id=org and period_id=past_period and debit_total=0 and credit_total=0 and assets=0 and voucher_count=0) then raise exception 'FAIL frozen historic period';end if;
 failed:=false;begin perform public.treasury_command(org,gen_random_uuid(),'cash.transfer',jsonb_build_object('account_id',bank,'target_account_id',cash,'amount','1','business_date','2020-01-15','external_reference','LOCK-TEST'));exception when raise_exception then if sqlerrm='accounting source date is locked' then failed:=true;else raise;end if;end;
 if not failed then raise exception 'FAIL closed source lock';end if;
 for mapping_row in select * from (values ('opening_equity','equity','credit','3001'),('customer_ar','asset','debit','1301'),('direct_sales','income','credit','4101'),('consignment_clearing','liability','credit','2301'),('purchase_clearing','asset','debit','1401'),('producer_ap','liability','credit','2201'),('producer_advance','asset','debit','1331'),('transport_ap','liability','credit','2202'),('transport_advance','asset','debit','1332'),('transport_expense','expense','debit','5101')) as q(purpose,cls,side,code_value) loop
  r:=public.ledger_command(org,gen_random_uuid(),'ledger.account',jsonb_build_object('code',mapping_row.code_value,'name',mapping_row.purpose,'account_class',mapping_row.cls,'normal_side',mapping_row.side,'is_postable',true));acct:=(r->>'id')::uuid;
  perform public.ledger_command(org,gen_random_uuid(),'ledger.rule',jsonb_build_object('purpose',mapping_row.purpose,'account_id',acct));
  if mapping_row.purpose='opening_equity' then equity:=acct;end if;
 end loop;
 r:=public.ledger_command(org,gen_random_uuid(),'ledger.account',jsonb_build_object('code','1101','name','Banco contable','account_class','asset','normal_side','debit','is_postable',true));ledger_bank:=(r->>'id')::uuid;
 r:=public.ledger_command(org,gen_random_uuid(),'ledger.account',jsonb_build_object('code','1102','name','Caja contable','account_class','asset','normal_side','debit','is_postable',true));ledger_cash:=(r->>'id')::uuid;
 perform public.ledger_command(org,gen_random_uuid(),'ledger.cash_map',jsonb_build_object('cash_account_id',bank,'account_id',ledger_bank));
 perform public.ledger_command(org,gen_random_uuid(),'ledger.cash_map',jsonb_build_object('cash_account_id',cash,'account_id',ledger_cash));
 r:=public.ledger_command(org,gen_random_uuid(),'ledger.account',jsonb_build_object('code','5199','name','Gasto ajuste','account_class','expense','normal_side','debit','is_postable',true));exp:=(r->>'id')::uuid;
 p:=jsonb_build_object('business_date',current_date,'description','Ajuste manual de prueba','lines',jsonb_build_array(jsonb_build_object('account_id',exp,'debit','100'),jsonb_build_object('account_id',equity,'credit','99')));
 failed:=false;begin perform public.ledger_command(org,gen_random_uuid(),'ledger.manual',p);exception when raise_exception then if sqlerrm='voucher is not balanced' then failed:=true;else raise;end if;end;
 if not failed then raise exception 'FAIL unbalanced voucher';end if;
 p:=p||jsonb_build_object('lines',jsonb_build_array(jsonb_build_object('account_id',exp,'debit','100'),jsonb_build_object('account_id',ledger_bank,'credit','100')));
 failed:=false;begin perform public.ledger_command(org,gen_random_uuid(),'ledger.manual',p);exception when raise_exception then if sqlerrm='manual posting to controlled account forbidden' then failed:=true;else raise;end if;end;
 if not failed then raise exception 'FAIL manual cash posting';end if;
 p:=p||jsonb_build_object('lines',jsonb_build_array(jsonb_build_object('account_id',exp,'debit','100'),jsonb_build_object('account_id',equity,'credit','100')));
 r:=public.ledger_command(org,gen_random_uuid(),'ledger.manual',p);manual_id:=(r->>'id')::uuid;
 failed:=false;begin perform public.ledger_command(org,gen_random_uuid(),'ledger.post',jsonb_build_object('id',manual_id));exception when insufficient_privilege then failed:=true;end;
 if not failed then raise exception 'FAIL self posting';end if;
 perform set_config('request.jwt.claim.sub',accountant::text,true);
 perform public.ledger_command(org,gen_random_uuid(),'ledger.post',jsonb_build_object('id',manual_id));
 r:=public.ledger_command(org,gen_random_uuid(),'ledger.reverse',jsonb_build_object('id',manual_id,'business_date',current_date,'description','Reversión ficticia'));reversal_id:=(r->>'id')::uuid;
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 perform public.ledger_command(org,gen_random_uuid(),'ledger.post',jsonb_build_object('id',reversal_id));
 if (select coalesce(sum(debit-credit),0) from public.ledger_journal where account_id=exp)<>0 then raise exception 'FAIL reversal';end if;
 if not exists(select 1 from public.ledger_pending_sources where source_kind='receivable' and source_id=ar) then raise exception 'FAIL pending source queue';end if;
 if not exists(select 1 from public.ledger_auxiliary_reconciliation where organization_id=org and account_id=ledger_bank and reconciliation_status='difference' and auxiliary_net_debit=1700000) then raise exception 'FAIL auxiliary difference before posting';end if;
 if not exists(select 1 from public.ledger_close_findings where organization_id=org and period_id=period_id_value and finding_kind='pending_source') then raise exception 'FAIL close readiness';end if;
 for src_row in
  select 'treasury' as k,id as sid from public.treasury_events where organization_id=org
  union all select 'receivable',id from public.customer_receivables where organization_id=org and status='approved' and gross_amount>0
  union all select 'producer',id from public.producer_settlements where organization_id=org and status='approved' and net_amount>0
  union all select 'advance_application',id from public.advance_allocations where organization_id=org and settlement_id is not null
 loop
  r:=public.ledger_command(org,gen_random_uuid(),'ledger.source',jsonb_build_object('source_kind',src_row.k,'source_id',src_row.sid));voucher_id_value:=(r->>'id')::uuid;
  perform set_config('request.jwt.claim.sub',accountant::text,true);
  perform public.ledger_command(org,gen_random_uuid(),'ledger.post',jsonb_build_object('id',voucher_id_value));
  perform set_config('request.jwt.claim.sub',owner_id::text,true);
 end loop;
 if exists(select 1 from public.ledger_pending_sources where organization_id=org) then raise exception 'FAIL source queue after posting';end if;
 if exists(select 1 from public.ledger_voucher_totals where organization_id=org and status='posted' and debit<>credit) then raise exception 'FAIL voucher projection';end if;
 if (select net_debit from public.ledger_account_balances where account_id=ledger_bank)<>1700000 then raise exception 'FAIL balance projection';end if;
 if exists(select 1 from public.ledger_journal where organization_id=org group by voucher_id having sum(debit)<>sum(credit)) then raise exception 'FAIL individual balances';end if;
 if (select sum(debit-credit) from public.ledger_trial_balance where organization_id=org)<>0 then raise exception 'FAIL trial balance';end if;
 if (select sum(debit-credit) from public.ledger_journal where account_id=ledger_bank)<>1700000 or (select sum(debit-credit) from public.ledger_journal where account_id=ledger_cash)<>300000 then raise exception 'FAIL ledger cash reconciliation';end if;
 failed:=false;begin perform public.ledger_command(org,gen_random_uuid(),'ledger.source',jsonb_build_object('source_kind','receivable','source_id',ar));exception when unique_violation then failed:=true;end;
 if not failed then raise exception 'FAIL duplicate accounting source';end if;
 failed:=false;begin update public.ledger_lines set debit=debit+1 where organization_id=org;exception when insufficient_privilege then failed:=true;end;
 if not failed then raise exception 'FAIL direct ledger modification';end if;
 if exists(select 1 from public.ledger_auxiliary_reconciliation where organization_id=org and reconciliation_status<>'matched') then raise exception 'FAIL auxiliary reconciliation after posting';end if;
 if not exists(select 1 from public.profitability_monthly_dimension where organization_id=org and dimension='product' and dimension_id=product and accepted_sales_value=640000) then raise exception 'FAIL monthly profitability';end if;
 if not exists(select 1 from public.ledger_close_snapshots where period_id=past_period and assets=0 and voucher_count=0) then raise exception 'FAIL historic snapshot changed';end if;

 perform set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000002',true);
 if exists(select 1 from public.ledger_auxiliary_reconciliation where organization_id=org) or exists(select 1 from public.ledger_close_snapshots where organization_id=org) or exists(select 1 from public.ledger_close_findings where organization_id=org) or exists(select 1 from public.profitability_monthly_dimension where organization_id=org) then raise exception 'FAIL new financial views leaked';end if;
 if exists(select 1 from public.ledger_pending_sources where organization_id=org) or exists(select 1 from public.ledger_account_balances where organization_id=org) or exists(select 1 from public.ledger_journal where organization_id=org) or exists(select 1 from public.ledger_trial_balance where organization_id=org) or exists(select 1 from public.cash_journal where organization_id=org) or exists(select 1 from public.bank_reconciliation_queue where organization_id=org) or exists(select 1 from public.receivable_candidates where organization_id=org) or exists(select 1 from public.unposted_financial_cash where organization_id=org) or exists(select 1 from public.cash_account_balances where organization_id=org) or exists(select 1 from public.customer_balances where organization_id=org) or exists(select 1 from public.producer_eligible_sources where organization_id=org) or exists(select 1 from public.open_valuation_candidates where organization_id=org) or exists(select 1 from public.producer_terms_candidates where organization_id=org) or exists(select 1 from public.producer_balances where organization_id=org) then raise exception 'FAIL logistics finance visibility';end if;
 failed:=false;begin perform public.producer_command(org,gen_random_uuid(),'producer.approve',jsonb_build_object('id',settlement));exception when insufficient_privilege then failed:=true;end;
 if not failed then raise exception 'FAIL logistics finance write';end if;
 perform set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000003',true);
 if exists(select 1 from public.producer_balances where organization_id=org) then raise exception 'FAIL tenant visibility';end if;
 failed:=false;begin perform public.producer_command(org,gen_random_uuid(),'producer.create',p);exception when insufficient_privilege then failed:=true;end;
 if not failed then raise exception 'FAIL tenant command';end if;
end $$;
reset role;
select 'PASS: ledger mappings, independent approval, balanced vouchers, manual reversal, source deduplication, cash reconciliation, period lock, read models and tenant isolation' as result;
rollback;
