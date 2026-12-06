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

do $check$
declare org uuid:='b1000000-0000-4000-8000-000000000001';bank uuid;batch uuid;req uuid:=gen_random_uuid();p jsonb;r jsonb;rows_value jsonb;
begin
 r:=public.treasury_command(org,gen_random_uuid(),'cash.create','{"name":"Banco importación","account_kind":"bank"}');bank:=(r->>'id')::uuid;
 rows_value:=jsonb_build_array(jsonb_build_object('external_id','AB-001','business_date',current_date,'signed_amount','1200.25','description','Ingreso ficticio'),jsonb_build_object('external_id','AB-002','business_date',current_date,'signed_amount','-300.10','description','Egreso ficticio'));
 p:=jsonb_build_object('account_id',bank,'source_label','extracto-prueba.csv','rows',rows_value);
 begin perform public.bank_import_command(org,gen_random_uuid(),'bank.import',p||jsonb_build_object('rows',rows_value||jsonb_build_array(rows_value->0)));raise exception 'duplicate reference accepted';exception when sqlstate '22023' then if sqlerrm<>'duplicate bank import reference' then raise;end if;end;
 begin perform public.bank_import_command(org,gen_random_uuid(),'bank.import',p||jsonb_build_object('rows',rows_value||jsonb_build_array(jsonb_build_object('external_id','AB-003','business_date',current_date+1,'signed_amount','1','description','Fecha futura'))));raise exception 'future date accepted';exception when sqlstate '22023' then if sqlerrm<>'invalid bank import date or amount' then raise;end if;end;
 if exists(select 1 from public.bank_statement_lines where organization_id=org) or exists(select 1 from public.bank_import_batches where organization_id=org) then raise exception 'partial import persisted';end if;
 r:=public.bank_import_command(org,req,'bank.import',p);batch:=(r->>'id')::uuid;
 if public.bank_import_command(org,req,'bank.import',p)<>r or public.command_receipt(org,req,'bank.import',p)->>'status'<>'confirmed' then raise exception 'import replay failed';end if;
 if not exists(select 1 from public.bank_import_batches where id=batch and row_count=2 and total_in=1200.25 and total_out=300.10) or (select count(*) from public.bank_import_rows where batch_id=batch)<>2 then raise exception 'import totals incorrect';end if;
 begin perform public.bank_import_command(org,gen_random_uuid(),'bank.import',p);raise exception 'duplicate import accepted';exception when sqlstate '22023' then if sqlerrm<>'duplicate bank import reference' then raise;end if;end;
 if (select count(*) from public.bank_statement_lines where organization_id=org)<>2 or (select balance from public.cash_account_balances where account_id=bank)<>0 or exists(select 1 from public.treasury_events where organization_id=org) then raise exception 'import changed cash or duplicated extract';end if;
 perform set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000002',true);
 begin perform public.bank_import_command(org,gen_random_uuid(),'bank.import',p);raise exception 'logistics import accepted';exception when insufficient_privilege then null;end;
 if exists(select 1 from public.bank_import_batches where organization_id=org) then raise exception 'logistics leak';end if;
 perform set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000003',true);
 if exists(select 1 from public.bank_import_batches where organization_id=org) then raise exception 'tenant leak';end if;
end $check$;
reset role;
select 'PASS: atomic bank import, duplicate detection, exact totals, replay, unchanged cash and role isolation' as result;
rollback;