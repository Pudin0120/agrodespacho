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
declare org uuid:='b1000000-0000-4000-8000-000000000001';owner_id uuid:=auth.uid();accountant uuid:='a1000000-0000-4000-8000-000000000004';bank uuid;cash uuid;ev uuid;m1 uuid;m2 uuid;s1 uuid;s2 uuid;g uuid;req uuid:=gen_random_uuid();p jsonb;r jsonb;
begin
 r:=public.treasury_command(org,gen_random_uuid(),'cash.create','{"name":"Banco grupo","account_kind":"bank"}');bank:=(r->>'id')::uuid;
 r:=public.treasury_command(org,gen_random_uuid(),'cash.create','{"name":"Caja grupo","account_kind":"cash"}');cash:=(r->>'id')::uuid;
 perform public.treasury_command(org,gen_random_uuid(),'cash.opening',jsonb_build_object('account_id',bank,'amount','1000','business_date',current_date,'external_reference','OPEN-G','notes','Saldo inicial ficticio'));
 r:=public.treasury_command(org,gen_random_uuid(),'cash.transfer',jsonb_build_object('account_id',bank,'target_account_id',cash,'amount','200','business_date',current_date,'external_reference','GROUP-1'));ev:=(r->>'id')::uuid;
 select id into strict m1 from public.cash_movements where organization_id=org and event_id=ev and account_id=bank;
 r:=public.treasury_command(org,gen_random_uuid(),'cash.transfer',jsonb_build_object('account_id',bank,'target_account_id',cash,'amount','300','business_date',current_date,'external_reference','GROUP-2'));ev:=(r->>'id')::uuid;
 select id into strict m2 from public.cash_movements where organization_id=org and event_id=ev and account_id=bank;
 r:=public.treasury_command(org,gen_random_uuid(),'bank.add',jsonb_build_object('account_id',bank,'external_id','EX-1','business_date',current_date,'amount','200','direction','out','description','Extracto uno'));s1:=(r->>'id')::uuid;
 r:=public.treasury_command(org,gen_random_uuid(),'bank.add',jsonb_build_object('account_id',bank,'external_id','EX-2','business_date',current_date,'amount','300','direction','out','description','Extracto dos'));s2:=(r->>'id')::uuid;
 p:=jsonb_build_object('account_id',bank,'statement_ids',jsonb_build_array(s1,s2),'movement_ids',jsonb_build_array(m1,m2),'note','Agrupación de pagos registrados');
 begin perform public.bank_group_command(org,gen_random_uuid(),'bank.group_create',p||jsonb_build_object('statement_ids',jsonb_build_array(s1)));raise exception 'unequal totals accepted';exception when sqlstate '22023' then if sqlerrm<>'reconciliation group totals or direction mismatch' then raise;end if;end;
 r:=public.bank_group_command(org,req,'bank.group_create',p);g:=(r->>'id')::uuid;
 if public.bank_group_command(org,req,'bank.group_create',p)<>r then raise exception 'replay failure';end if;
 if exists(select 1 from public.bank_group_available_lines where statement_id in(s1,s2)) or exists(select 1 from public.bank_reconciliation_queue where statement_id in(s1,s2) and reconciled) then raise exception 'draft availability incorrect';end if;
 begin perform public.treasury_command(org,gen_random_uuid(),'bank.match',jsonb_build_object('statement_id',s1,'movement_id',m1));raise exception 'double assignment accepted';exception when sqlstate '22023' then if sqlerrm<>'bank reconciliation already assigned' then raise;end if;end;
 begin perform public.bank_group_command(org,gen_random_uuid(),'bank.group_review',jsonb_build_object('id',g,'decision','approved','note','Autoaprobación'));raise exception 'self approval accepted';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub',accountant::text,true);
 perform public.bank_group_command(org,gen_random_uuid(),'bank.group_review',jsonb_build_object('id',g,'decision','rejected','note','Revisión rechazada'));
 if (select count(*) from public.bank_group_available_lines where statement_id in(s1,s2))<>2 then raise exception 'rejected lines not released';end if;
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 r:=public.bank_group_command(org,gen_random_uuid(),'bank.group_create',p);g:=(r->>'id')::uuid;
 perform set_config('request.jwt.claim.sub',accountant::text,true);
 perform public.bank_group_command(org,gen_random_uuid(),'bank.group_review',jsonb_build_object('id',g,'decision','approved','note','Importes comprobados'));
 if (select count(*) from public.bank_reconciliation_queue where statement_id in(s1,s2) and reconciled)<>2 or (select count(*) from public.cash_journal where movement_id in(m1,m2) and reconciled)<>2 then raise exception 'approved group not reconciled';end if;
 if (select balance from public.cash_account_balances where account_id=bank)<>500 or (select count(*) from public.treasury_events where organization_id=org)<>3 then raise exception 'reconciliation changed cash';end if;
 perform set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000003',true);
 if exists(select 1 from public.bank_groups where organization_id=org) then raise exception 'tenant leak';end if;
end $check$;
reset role;
select 'PASS: grouped reconciliation, exact totals, exclusive assignment, independent review, release and unchanged treasury' as result;
rollback;