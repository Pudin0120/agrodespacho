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
 k uuid:=gen_random_uuid(); p jsonb; r jsonb; purchase uuid; purchase_line uuid; lot uuid; sale uuid; sale_line uuid; trip uuid; item uuid; expected_failure boolean; freight uuid; unloading uuid; stop uuid; accountant uuid:='a1000000-0000-4000-8000-000000000004'; owner_id uuid:='a1000000-0000-4000-8000-000000000001'; payment_key uuid:=gen_random_uuid(); bank uuid; cash uuid; source_key uuid; source_rec record; ledger_bank uuid; ledger_cash uuid; ledger_expense uuid; ledger_ap uuid; ledger_advance uuid; ledger_acct uuid; ledger_voucher uuid; mapping_rec record; ledger_src record;
begin
 p:=jsonb_build_object('branch_id',branch,'supplier_id',supplier,'modality','direct','pricing','fixed','business_date',current_date,'lines',jsonb_build_array(jsonb_build_object('product_id',product,'presentation_id',presentation,'quantity','100','unit_price','60000')));
 r:=public.execute_operation(org,k,'purchase.create',p);
 purchase:=(r->>'id')::uuid; purchase_line:=(r->'line_ids'->>0)::uuid;
 if public.execute_operation(org,k,'purchase.create',p) is distinct from r then raise exception 'FAIL replay'; end if;
 expected_failure:=false;
 begin perform public.execute_operation(org,k,'purchase.create',p||'{"reference":"different"}'); exception when unique_violation then expected_failure:=true; end;
 if not expected_failure then raise exception 'FAIL changed replay'; end if;
 expected_failure:=false;
 begin perform public.execute_operation(other_org,gen_random_uuid(),'purchase.create',p); exception when insufficient_privilege then expected_failure:=true; end;
 if not expected_failure then raise exception 'FAIL cross tenant command'; end if;
 expected_failure:=false;
 begin insert into public.purchase_lines(organization_id,purchase_id,product_id,presentation_id,ordered_qty) values(org,purchase,product,presentation,1); exception when insufficient_privilege then expected_failure:=true; end;
 if not expected_failure then raise exception 'FAIL direct insert'; end if;
 r:=public.execute_operation(org,gen_random_uuid(),'stock.receive',jsonb_build_object('purchase_line_id',purchase_line,'quantity','100','weight_kg','4900','lot_code','TEST-LOT'));
 lot:=(r->>'id')::uuid;
 expected_failure:=false;
 begin perform public.execute_operation(org,gen_random_uuid(),'stock.receive',jsonb_build_object('purchase_line_id',purchase_line,'quantity','1','weight_kg','50','lot_code','TEST-OVER')); exception when raise_exception then if sqlerrm='receipt exceeds purchase' then expected_failure:=true; else raise; end if; end;
 if not expected_failure then raise exception 'FAIL over receipt'; end if;
 perform public.execute_operation(org,gen_random_uuid(),'purchase.close',jsonb_build_object('id',purchase));
 r:=public.execute_operation(org,gen_random_uuid(),'sale.create',jsonb_build_object('customer_id',customer,'pricing','fixed','business_date',current_date,'lines',jsonb_build_array(jsonb_build_object('product_id',product,'presentation_id',presentation,'quantity','100','unit_price','80000'))));
 sale:=(r->>'id')::uuid; sale_line:=(r->'line_ids'->>0)::uuid;
 perform set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000002',true);
 if (public.operation_context(org)->'pending_sales'->0->>'id') is distinct from sale_line::text or (public.operation_context(org)->'pending_sales'->0 ? 'unit_price') then raise exception 'FAIL price-free projection'; end if;
 if exists(select 1 from public.purchase_lines where organization_id=org) or exists(select 1 from public.sale_lines where organization_id=org) then raise exception 'FAIL logistics price visibility'; end if;
 expected_failure:=false;
 begin perform public.execute_operation(org,k,'purchase.create',p); exception when insufficient_privilege then expected_failure:=true; end;
 if not expected_failure then raise exception 'FAIL logistics purchase command'; end if;
 p:=jsonb_build_object('branch_id',branch,'driver_id',driver,'vehicle_id',vehicle,'scheduled_date',current_date,'stops',jsonb_build_array(jsonb_build_object('customer_id',customer,'destination','Bogotá test','contact_name','Receptor ficticio','contact_phone','000','unloading_rate','800','unloading_unit','bag','items',jsonb_build_array(jsonb_build_object('sale_line_id',sale_line,'lot_id',lot,'quantity','100','weight_kg','4900')))));
 r:=public.execute_operation(org,gen_random_uuid(),'dispatch.create',p);
 trip:=(r->>'id')::uuid;
 if not exists(select 1 from public.stock_lots where id=lot and reserved_qty=100 and reserved_kg=4900 and on_hand_qty=100) then raise exception 'FAIL reserve'; end if;
 expected_failure:=false;
 begin perform public.execute_operation(org,gen_random_uuid(),'dispatch.create',p); exception when unique_violation then expected_failure:=true; when sqlstate '22023' then if sqlerrm='dispatch resource schedule conflict' then expected_failure:=true;else raise;end if; end;
 if not expected_failure then raise exception 'FAIL active assignment'; end if;
 perform public.execute_operation(org,gen_random_uuid(),'dispatch.cancel',jsonb_build_object('id',trip,'reason','test cancellation'));
 if not exists(select 1 from public.stock_lots where id=lot and reserved_qty=0 and on_hand_qty=100) then raise exception 'FAIL release'; end if;
 r:=public.execute_operation(org,gen_random_uuid(),'dispatch.create',p); trip:=(r->>'id')::uuid;
 perform public.execute_operation(org,gen_random_uuid(),'dispatch.depart',jsonb_build_object('id',trip));
 if not exists(select 1 from public.stock_lots where id=lot and reserved_qty=0 and on_hand_qty=0 and on_hand_kg=0) then raise exception 'FAIL shipment'; end if;
 select id into strict item from public.dispatch_items where dispatch_id=trip;
 expected_failure:=false;
 begin perform public.execute_operation(org,gen_random_uuid(),'dispatch.deliver',jsonb_build_object('id',trip,'item_id',item,'accepted_qty','99','rejected_qty','0','missing_qty','0','receiver_name','Test')); exception when raise_exception then if sqlerrm='delivery quantities must reconcile' then expected_failure:=true; else raise; end if; end;
 if not expected_failure then raise exception 'FAIL invalid delivery'; end if;
 perform public.execute_operation(org,gen_random_uuid(),'dispatch.deliver',jsonb_build_object('id',trip,'item_id',item,'accepted_qty','98','rejected_qty','1','missing_qty','1','receiver_name','Test','notes','Diferencias ficticias'));
 if not exists(select 1 from public.dispatches where id=trip and status='delivered_with_exceptions') then raise exception 'FAIL exception status'; end if;
 if (select count(*) from public.stock_movements where lot_id=lot)<>5 then raise exception 'FAIL movement count'; end if;
 perform set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000001',true);
 expected_failure:=false;
 begin perform public.execute_operation(org,gen_random_uuid(),'sale.close',jsonb_build_object('id',sale)); exception when raise_exception then if sqlerrm='sale has undelivered or unresolved quantities' then expected_failure:=true; else raise; end if; end;
 if not expected_failure then raise exception 'FAIL sale closure'; end if;
 
 r:=public.finance_command(org,gen_random_uuid(),'transport.create',jsonb_build_object('dispatch_id',trip,'beneficiary_id',driver,'kind','freight','rate_unit','bag','quantity_basis','shipped','unit_rate','8000'));
 freight:=(r->>'id')::uuid;
 expected_failure:=false;
 begin perform public.finance_command(org,gen_random_uuid(),'transport.authorize',jsonb_build_object('id',freight)); exception when insufficient_privilege then expected_failure:=true; end;
 if not expected_failure then raise exception 'FAIL self authorization'; end if;
 perform set_config('request.jwt.claim.sub',accountant::text,true);
 perform public.finance_command(org,gen_random_uuid(),'transport.authorize',jsonb_build_object('id',freight));
 p:=jsonb_build_object('id',freight,'amount','300000','method','transfer','external_reference','ADV-001','business_date',current_date);
 r:=public.finance_command(org,payment_key,'transport.advance',p);
 if public.finance_command(org,payment_key,'transport.advance',p) is distinct from r then raise exception 'FAIL advance replay'; end if;
 expected_failure:=false;
 begin perform public.finance_command(org,gen_random_uuid(),'transport.advance',p||'{"amount":"600000","external_reference":"ADV-OVER"}'); exception when raise_exception then if sqlerrm='advance exceeds authorized balance' then expected_failure:=true; else raise; end if; end;
 if not expected_failure then raise exception 'FAIL excessive advance'; end if;
 perform public.finance_command(org,gen_random_uuid(),'transport.calculate',jsonb_build_object('id',freight,'adjustments',jsonb_build_array(jsonb_build_object('concept','toll','amount','100000','reason','Peajes ficticios'),jsonb_build_object('concept','discount','amount','-20000','reason','Descuento ficticio'))));
 expected_failure:=false;
 begin perform public.finance_command(org,gen_random_uuid(),'transport.approve',jsonb_build_object('id',freight)); exception when insufficient_privilege then expected_failure:=true; end;
 if not expected_failure then raise exception 'FAIL self approval'; end if;
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 perform public.finance_command(org,gen_random_uuid(),'transport.approve',jsonb_build_object('id',freight));
 if not exists(select 1 from public.transport_balances where contract_id=freight and final_amount=880000 and amount_due=580000 and advances=300000) then raise exception 'FAIL freight balances'; end if;
 p:=jsonb_build_object('id',freight,'amount','580001','method','transfer','external_reference','PAY-OVER','business_date',current_date);
 expected_failure:=false;
 begin perform public.finance_command(org,gen_random_uuid(),'transport.pay',p); exception when raise_exception then if sqlerrm='payment exceeds approved balance' then expected_failure:=true; else raise; end if; end;
 if not expected_failure then raise exception 'FAIL overpayment'; end if;
 perform public.finance_command(org,gen_random_uuid(),'transport.pay',p||'{"amount":"580000","external_reference":"PAY-001"}');
 if not exists(select 1 from public.transport_balances where contract_id=freight and amount_due=0 and amount_recoverable=0) then raise exception 'FAIL settled balance'; end if;
 select id into strict stop from public.dispatch_stops where dispatch_id=trip;
 r:=public.finance_command(org,gen_random_uuid(),'transport.create',jsonb_build_object('dispatch_id',trip,'stop_id',stop,'beneficiary_id',driver,'kind','unloading','quantity_basis','accepted'));
 unloading:=(r->>'id')::uuid;
 perform set_config('request.jwt.claim.sub',accountant::text,true);
 perform public.finance_command(org,gen_random_uuid(),'transport.authorize',jsonb_build_object('id',unloading));
 perform public.finance_command(org,gen_random_uuid(),'transport.advance',jsonb_build_object('id',unloading,'amount','80000','method','cash','external_reference','ADV-002','business_date',current_date));
 perform public.finance_command(org,gen_random_uuid(),'transport.calculate',jsonb_build_object('id',unloading));
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 perform public.finance_command(org,gen_random_uuid(),'transport.approve',jsonb_build_object('id',unloading));
 if not exists(select 1 from public.transport_balances where contract_id=unloading and final_amount=78400 and amount_recoverable=1600 and amount_due=0) then raise exception 'FAIL unloading accepted basis'; end if;
 perform public.finance_command(org,gen_random_uuid(),'transport.refund',jsonb_build_object('id',unloading,'amount','1600','method','cash','external_reference','REF-001','business_date',current_date));
 if not exists(select 1 from public.transport_balances where contract_id=unloading and amount_recoverable=0 and net_paid=78400) then raise exception 'FAIL refund'; end if;
 perform set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000002',true);
 if exists(select 1 from public.transport_balances where organization_id=org) then raise exception 'FAIL logistics financial visibility'; end if;
 expected_failure:=false;
 begin perform public.finance_command(org,gen_random_uuid(),'transport.approve',jsonb_build_object('id',freight)); exception when insufficient_privilege then expected_failure:=true; end;
 if not expected_failure then raise exception 'FAIL logistics finance command'; end if;

 
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 r:=public.treasury_command(org,gen_random_uuid(),'cash.create',jsonb_build_object('name','Banco transporte prueba','account_kind','bank'));bank:=(r->>'id')::uuid;
 r:=public.treasury_command(org,gen_random_uuid(),'cash.create',jsonb_build_object('name','Caja transporte prueba','account_kind','cash'));cash:=(r->>'id')::uuid;
 perform public.treasury_command(org,gen_random_uuid(),'cash.opening',jsonb_build_object('account_id',bank,'amount','1000000','business_date',current_date,'external_reference','OPEN-BANK','notes','Saldo inicial ficticio'));
 perform public.treasury_command(org,gen_random_uuid(),'cash.opening',jsonb_build_object('account_id',cash,'amount','100000','business_date',current_date,'external_reference','OPEN-CASH','notes','Saldo inicial ficticio'));
 if (select count(*) from public.unposted_financial_cash where organization_id=org and source_kind='transport')<>4 then raise exception 'FAIL transport pending postings';end if;
 select id into strict source_key from public.transport_cash_entries where external_reference='ADV-001';
 expected_failure:=false;begin perform public.treasury_command(org,gen_random_uuid(),'cash.link_transport',jsonb_build_object('account_id',cash,'transport_cash_id',source_key));exception when raise_exception then if sqlerrm='payment account mismatch' then expected_failure:=true;else raise;end if;end;
 if not expected_failure then raise exception 'FAIL transport account mismatch';end if;
 for source_rec in select q.source_id as sid,q.method from public.unposted_financial_cash q where q.organization_id=org and q.source_kind='transport' order by case when q.direction='out' then 0 else 1 end loop
  perform public.treasury_command(org,gen_random_uuid(),'cash.link_transport',jsonb_build_object('account_id',case when source_rec.method='cash' then cash else bank end,'transport_cash_id',source_rec.sid));
 end loop;
 if exists(select 1 from public.unposted_financial_cash where organization_id=org and source_kind='transport') then raise exception 'FAIL transport postings queue';end if;
 if not exists(select 1 from public.cash_account_balances where account_id=bank and balance=120000) or not exists(select 1 from public.cash_account_balances where account_id=cash and balance=21600) then raise exception 'FAIL transport posting balances';end if;
 select id into strict source_key from public.transport_cash_entries where external_reference='REF-001';
 expected_failure:=false;begin perform public.treasury_command(org,gen_random_uuid(),'cash.link_transport',jsonb_build_object('account_id',cash,'transport_cash_id',source_key));exception when unique_violation then expected_failure:=true;end;
 if not expected_failure then raise exception 'FAIL transport duplicate posting';end if;
 
 perform public.ledger_command(org,gen_random_uuid(),'ledger.period',jsonb_build_object('month_start',date_trunc('month',current_date)::date));
 for mapping_rec in select * from (values ('opening_equity','equity','credit','3001'),('transport_ap','liability','credit','2202'),('transport_advance','asset','debit','1332'),('transport_expense','expense','debit','5101')) as q(purpose,cls,side,code_value) loop
  r:=public.ledger_command(org,gen_random_uuid(),'ledger.account',jsonb_build_object('code',mapping_rec.code_value,'name',mapping_rec.purpose,'account_class',mapping_rec.cls,'normal_side',mapping_rec.side,'is_postable',true));ledger_acct:=(r->>'id')::uuid;
  perform public.ledger_command(org,gen_random_uuid(),'ledger.rule',jsonb_build_object('purpose',mapping_rec.purpose,'account_id',ledger_acct));
  if mapping_rec.purpose='transport_ap' then ledger_ap:=ledger_acct;elsif mapping_rec.purpose='transport_advance' then ledger_advance:=ledger_acct;elsif mapping_rec.purpose='transport_expense' then ledger_expense:=ledger_acct;end if;
 end loop;
 r:=public.ledger_command(org,gen_random_uuid(),'ledger.account',jsonb_build_object('code','1101','name','Banco contable','account_class','asset','normal_side','debit','is_postable',true));ledger_bank:=(r->>'id')::uuid;
 r:=public.ledger_command(org,gen_random_uuid(),'ledger.account',jsonb_build_object('code','1102','name','Caja contable','account_class','asset','normal_side','debit','is_postable',true));ledger_cash:=(r->>'id')::uuid;
 perform public.ledger_command(org,gen_random_uuid(),'ledger.cash_map',jsonb_build_object('cash_account_id',bank,'account_id',ledger_bank));
 perform public.ledger_command(org,gen_random_uuid(),'ledger.cash_map',jsonb_build_object('cash_account_id',cash,'account_id',ledger_cash));
 for ledger_src in select q.source_kind,q.source_id from public.ledger_pending_sources q where q.organization_id=org and q.source_kind in ('treasury','transport') loop
  r:=public.ledger_command(org,gen_random_uuid(),'ledger.source',jsonb_build_object('source_kind',ledger_src.source_kind,'source_id',ledger_src.source_id));ledger_voucher:=(r->>'id')::uuid;
  perform set_config('request.jwt.claim.sub',accountant::text,true);
  perform public.ledger_command(org,gen_random_uuid(),'ledger.post',jsonb_build_object('id',ledger_voucher));
  perform set_config('request.jwt.claim.sub',owner_id::text,true);
 end loop;
 if (select net_debit from public.ledger_account_balances where account_id=ledger_expense) is distinct from 958400::numeric then raise exception 'FAIL transport expense recognition';end if;
 if (select net_debit from public.ledger_account_balances where account_id=ledger_ap) is distinct from 0::numeric then raise exception 'FAIL transport payable balance';end if;
 if (select net_debit from public.ledger_account_balances where account_id=ledger_advance) is distinct from 0::numeric then raise exception 'FAIL transport advance balance';end if;
 if (select net_debit from public.ledger_account_balances where account_id=ledger_bank) is distinct from 120000::numeric or (select net_debit from public.ledger_account_balances where account_id=ledger_cash) is distinct from 21600::numeric then raise exception 'FAIL transport ledger cash balance';end if;
 if (select sum(net_debit) from public.ledger_account_balances where organization_id=org) is distinct from 0::numeric then raise exception 'FAIL transport trial balance';end if;

 perform set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000003',true);
 expected_failure:=false;
 begin perform public.operation_context(org); exception when insufficient_privilege then expected_failure:=true; end;
 if not expected_failure then raise exception 'FAIL cross tenant projection'; end if;
 if exists(select 1 from public.dispatches where organization_id=org) or exists(select 1 from public.stock_lots where organization_id=org) or exists(select 1 from public.transport_balances where organization_id=org) then raise exception 'FAIL cross tenant read'; end if;
end $$;
reset role;
select 'PASS: transport expense, payable, advances, refund, cash reconciliation and balanced ledger' as result;
rollback;
