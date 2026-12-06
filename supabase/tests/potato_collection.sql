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
update public.products set variety='Pastusa' where id='f1000000-0000-4000-8000-000000000001';
update public.parties set document_type='CC',document_number='123456789',phone='3000000000' where id='d1000000-0000-4000-8000-000000000001';
set local role authenticated;
select set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000001',true);

do $$
declare org uuid:='b1000000-0000-4000-8000-000000000001'; other_org uuid:='b1000000-0000-4000-8000-000000000002';
 branch uuid:='c1000000-0000-4000-8000-000000000001'; supplier uuid:='d1000000-0000-4000-8000-000000000001';
 customer uuid:='d1000000-0000-4000-8000-000000000002'; driver uuid:='d1000000-0000-4000-8000-000000000003';
 vehicle uuid:='e1000000-0000-4000-8000-000000000001'; product uuid:='f1000000-0000-4000-8000-000000000001'; presentation uuid:='f2000000-0000-4000-8000-000000000001';
 accountant uuid:='a1000000-0000-4000-8000-000000000004'; owner_id uuid:='a1000000-0000-4000-8000-000000000001';
 past date:=(date_trunc('month',current_date)-interval '1 month')::date; due_day date:=date_trunc('month',current_date)::date+14; detail_key uuid; packet_key uuid; submit_key uuid; packet_req uuid:=gen_random_uuid(); p jsonb; r jsonb; purchase uuid; pl uuid; lot uuid; sale uuid; sl uuid; trip uuid; item uuid; settlement uuid; price_id uuid; terms_id uuid; k uuid:=gen_random_uuid(); failed boolean; authority_id uuid:='d1000000-0000-4000-8000-000000000099'; mapping_rec record; acct uuid; bank_ledger uuid; voucher_key uuid; fiscal_key uuid; levy_obligation uuid; assessment_rec record; remit_key uuid; fiscal_event uuid; profile_key uuid; rule_key uuid; levy_key uuid; assessment_key uuid; direct_settlement uuid; direct_line uuid; consignment_line uuid; unit_key uuid; subject_key uuid; template jsonb; rule_payload jsonb; test_year int:=extract(year from current_date)::int; bank uuid; cash uuid; ar uuid; adv uuid; ev uuid; mv uuid; st uuid; original_pay uuid; original_settlement uuid; x jsonb;
begin

 r:=public.execute_operation(org,gen_random_uuid(),'purchase.create',jsonb_build_object('branch_id',branch,'supplier_id',supplier,'modality','direct','pricing','fixed','business_date',past,'lines',jsonb_build_array(jsonb_build_object('product_id',product,'presentation_id',presentation,'quantity','100','unit_price','60000'))));
 purchase:=(r->>'id')::uuid;pl:=(r->'line_ids'->>0)::uuid;
 r:=public.execute_operation(org,gen_random_uuid(),'stock.receive',jsonb_build_object('purchase_line_id',pl,'quantity','100','weight_kg','4900','lot_code','PAPA-TEST'));lot:=(r->>'id')::uuid;
 r:=public.producer_command(org,gen_random_uuid(),'producer.create',jsonb_build_object('purchase_id',purchase,'business_date',past,'sources',jsonb_build_array(jsonb_build_object('lot_id',lot))));direct_settlement:=(r->>'id')::uuid;
 perform set_config('request.jwt.claim.sub',accountant::text,true);
 perform public.producer_command(org,gen_random_uuid(),'producer.approve',jsonb_build_object('id',direct_settlement));
 select id into strict direct_line from public.producer_settlement_lines where settlement_id=direct_settlement and not released;
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 template:=jsonb_build_object('valid_from',past,'valid_to',current_date+30,'regime','ordinary','vat_status','not_responsible','invoice_status','not_obligated','withholding_agent','yes','self_withholder','no','municipality_code','15001','responsibilities',jsonb_build_array('05'),'evidence_reference','RUT FICTICIO');
 foreach subject_key in array array[null::uuid,supplier] loop
  r:=public.tax_command(org,gen_random_uuid(),'tax.profile.create',template||jsonb_build_object('party_id',subject_key));profile_key:=(r->>'id')::uuid;
  perform set_config('request.jwt.claim.sub',accountant::text,true);
  perform public.tax_command(org,gen_random_uuid(),'tax.profile.approve',jsonb_build_object('id',profile_key));
  perform set_config('request.jwt.claim.sub',owner_id::text,true);
 end loop;
 r:=public.tax_command(org,gen_random_uuid(),'tax.rule.create',jsonb_build_object('code','TEST-PAPA','name','Cuota de fomento prueba','tax_kind','potato_levy','jurisdiction','CO','source_kind','producer_line','product_id',product,'valid_from',past,'valid_to',current_date+30,'base_kind','gross','rate_percent','1','threshold','0','threshold_unit','COP','threshold_mode','full','rounding_scale',2,'legal_reference','REGLA FICTICIA SOLO PRUEBA'));levy_key:=(r->>'id')::uuid;
 perform set_config('request.jwt.claim.sub',accountant::text,true);
 perform public.tax_command(org,gen_random_uuid(),'tax.rule.approve',jsonb_build_object('id',levy_key));
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 r:=public.tax_command(org,gen_random_uuid(),'tax.assess.create',jsonb_build_object('source_kind','producer_line','source_id',direct_line,'rule_id',levy_key,'decision','applicable','evidence_reference','EVIDENCIA FICTICIA','decision_reason','Origen y etapa revisados','origin_confirmed',true,'collection_stage_confirmed',true,'prior_collection_checked',true));assessment_key:=(r->>'id')::uuid;
 perform set_config('request.jwt.claim.sub',accountant::text,true);
 perform public.tax_command(org,gen_random_uuid(),'tax.assess.approve',jsonb_build_object('id',assessment_key));
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 perform public.ledger_command(org,gen_random_uuid(),'ledger.period',jsonb_build_object('month_start',past));
 perform public.ledger_command(org,gen_random_uuid(),'ledger.period',jsonb_build_object('month_start',date_trunc('month',current_date)::date));
 for mapping_rec in select * from (values ('purchase_clearing','asset','debit','1401'),('producer_ap','liability','credit','2201'),('potato_levy_ap','liability','credit','2362')) q(purpose,cls,side,code_value) loop
  r:=public.ledger_command(org,gen_random_uuid(),'ledger.account',jsonb_build_object('code',mapping_rec.code_value,'name',mapping_rec.purpose,'account_class',mapping_rec.cls,'normal_side',mapping_rec.side,'is_postable',true));acct:=(r->>'id')::uuid;
  perform public.ledger_command(org,gen_random_uuid(),'ledger.rule',jsonb_build_object('purpose',mapping_rec.purpose,'account_id',acct));
 end loop;
 r:=public.ledger_command(org,gen_random_uuid(),'ledger.source',jsonb_build_object('source_kind','producer','source_id',direct_settlement));voucher_key:=(r->>'id')::uuid;
 perform set_config('request.jwt.claim.sub',accountant::text,true);
 perform public.ledger_command(org,gen_random_uuid(),'ledger.post',jsonb_build_object('id',voucher_key));
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 r:=public.fiscal_execution_command(org,gen_random_uuid(),'fiscal.create',jsonb_build_object('assessment_id',assessment_key,'authority_party_id',authority_id,'business_date',past,'due_date',due_day,'evidence_reference','Vencimiento ficticio verificado'));levy_obligation:=(r->>'id')::uuid;
 perform set_config('request.jwt.claim.sub',accountant::text,true);
 perform public.fiscal_execution_command(org,gen_random_uuid(),'fiscal.approve',jsonb_build_object('id',levy_obligation));
 r:=public.ledger_command(org,gen_random_uuid(),'ledger.source',jsonb_build_object('source_kind','fiscal_obligation','source_id',levy_obligation));voucher_key:=(r->>'id')::uuid;
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 perform public.ledger_command(org,gen_random_uuid(),'ledger.post',jsonb_build_object('id',voucher_key));
 if not exists(select 1 from public.potato_collection_register where assessment_id=assessment_key and readiness='detail_pending' and quantity_kg=4900 and assessed_amount=60000) then raise exception 'register not ready for detail';end if;
 p:=jsonb_build_object('month_start',past,'due_date',due_day,'collector',jsonb_build_object('name','Recaudador ficticio','identification','900000000','municipality_code','15001','address','Dirección ficticia','phone','3000000000','calendar_reference','Calendario ficticio verificado'),'scope_note','Única compra directa ficticia','scope_confirmed',true);
 begin perform public.potato_collection_command(org,gen_random_uuid(),'potato.packet',p);raise exception 'incomplete packet accepted';exception when sqlstate '22023' then if sqlerrm<>'potato register contains unresolved assessments' then raise;end if;end;
 r:=public.potato_collection_command(org,gen_random_uuid(),'potato.detail',jsonb_build_object('assessment_id',assessment_key,'origin_municipality_code','15001','origin_municipality','Tunja','supplier_address','Dirección ficticia','evidence_reference','Soporte ficticio de origen'));detail_key:=(r->>'id')::uuid;
 begin perform public.potato_collection_command(org,gen_random_uuid(),'potato.detail_review',jsonb_build_object('id',detail_key,'decision','approved','note','Revisión propia'));raise exception 'self review accepted';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub',accountant::text,true);
 perform public.potato_collection_command(org,gen_random_uuid(),'potato.detail_review',jsonb_build_object('id',detail_key,'decision','approved','note','Origen comprobado'));
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 r:=public.potato_collection_command(org,packet_req,'potato.packet',p);packet_key:=(r->>'id')::uuid;
 if public.potato_collection_command(org,packet_req,'potato.packet',p)<>r then raise exception 'packet replay failed';end if;
 perform set_config('request.jwt.claim.sub',accountant::text,true);
 perform public.potato_collection_command(org,gen_random_uuid(),'potato.packet_review',jsonb_build_object('id',packet_key,'decision','approved','note','Expediente comprobado'));
 if not exists(select 1 from public.potato_packet_status where id=packet_key and levy_total=60000 and outstanding=60000 and purchase_value=6000000 and row_count=1 and payment_state='payment_pending') then raise exception 'packet totals mismatch';end if;
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 r:=public.treasury_command(org,gen_random_uuid(),'cash.create','{"name":"Banco prueba","account_kind":"bank"}');bank:=(r->>'id')::uuid;
 perform public.treasury_command(org,gen_random_uuid(),'cash.opening',jsonb_build_object('account_id',bank,'amount','100000','business_date',current_date,'external_reference','PAPA-OPEN','notes','Saldo ficticio'));
 r:=public.ledger_command(org,gen_random_uuid(),'ledger.account','{"code":"1101","name":"Banco prueba","account_class":"asset","normal_side":"debit","is_postable":true}');bank_ledger:=(r->>'id')::uuid;
 perform public.ledger_command(org,gen_random_uuid(),'ledger.cash_map',jsonb_build_object('cash_account_id',bank,'account_id',bank_ledger));
 r:=public.fiscal_execution_command(org,gen_random_uuid(),'fiscal.remit',jsonb_build_object('obligation_id',levy_obligation,'account_id',bank,'amount','30000','business_date',current_date,'external_reference','PAPA-PARTIAL','evidence_reference','Pago ficticio'));remit_key:=(r->>'id')::uuid;
 if not exists(select 1 from public.potato_packet_status where id=packet_key and remitted=30000 and outstanding=30000 and unposted_remittances=30000) then raise exception 'partial remittance mismatch';end if;
 select event_id into strict fiscal_event from public.fiscal_remittances where id=remit_key;
 r:=public.ledger_command(org,gen_random_uuid(),'ledger.source',jsonb_build_object('source_kind','treasury','source_id',fiscal_event));voucher_key:=(r->>'id')::uuid;
 perform set_config('request.jwt.claim.sub',accountant::text,true);
 perform public.ledger_command(org,gen_random_uuid(),'ledger.post',jsonb_build_object('id',voucher_key));
 if not exists(select 1 from public.potato_packet_status where id=packet_key and unposted_remittances=0 and outstanding=30000) then raise exception 'posted remittance mismatch';end if;
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 r:=public.potato_submission_command(org,gen_random_uuid(),'potato.submit_record',jsonb_build_object('packet_id',packet_key,'submitted_on',current_date,'external_reference','PAPA-FICTICIO-01','evidence_reference','Radicación ficticia','confirmed_external_submission',true));submit_key:=(r->>'id')::uuid;
 perform set_config('request.jwt.claim.sub',accountant::text,true);
 perform public.potato_submission_command(org,gen_random_uuid(),'potato.submit_review',jsonb_build_object('id',submit_key,'decision','approved','note','Soporte comprobado'));
 if not exists(select 1 from public.potato_packet_status where id=packet_key and submission_status='approved' and submitted_on=current_date) then raise exception 'submission not recorded';end if;
 if (select count(*) from public.fiscal_obligations where organization_id=org)<>1 or (select count(*) from public.fiscal_remittances where organization_id=org)<>1 then raise exception 'duplicate fiscal effects';end if;
 perform set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000003',true);
 if exists(select 1 from public.potato_collection_register where organization_id=org) or exists(select 1 from public.potato_packet_status where organization_id=org) then raise exception 'tenant leak';end if;
end $$;
reset role;
select 'PASS: potato collection traceability, reviewed monthly packet, partial remittance and filing evidence' result;
rollback;