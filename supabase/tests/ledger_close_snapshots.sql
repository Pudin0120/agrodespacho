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
declare org uuid:='b1000000-0000-4000-8000-000000000001';actor uuid:=auth.uid();reviewer uuid:='a1000000-0000-4000-8000-000000000004';past date:=(date_trunc('month',current_date)-interval '1 month')::date;period_id_value uuid;asset_key uuid;equity_key uuid;r jsonb;v uuid;req uuid:=gen_random_uuid();p jsonb;
begin
 r:=public.ledger_command(org,gen_random_uuid(),'ledger.period',jsonb_build_object('month_start',past));period_id_value:=(r->>'id')::uuid;
 perform public.ledger_command(org,gen_random_uuid(),'ledger.period',jsonb_build_object('month_start',date_trunc('month',current_date)::date));
 r:=public.ledger_command(org,gen_random_uuid(),'ledger.account','{"code":"1501","name":"Activo de prueba","account_class":"asset","normal_side":"debit","is_postable":true}');asset_key:=(r->>'id')::uuid;
 r:=public.ledger_command(org,gen_random_uuid(),'ledger.account','{"code":"3101","name":"Capital de prueba","account_class":"equity","normal_side":"credit","is_postable":true}');equity_key:=(r->>'id')::uuid;
 p:=jsonb_build_object('business_date',past,'description','Capital de prueba','lines',jsonb_build_array(jsonb_build_object('account_id',asset_key,'debit','150.25'),jsonb_build_object('account_id',equity_key,'credit','150.25')));
 r:=public.ledger_command(org,gen_random_uuid(),'ledger.manual',p);v:=(r->>'id')::uuid;
 if not exists(select 1 from public.ledger_close_findings where organization_id=org and period_id=period_id_value and source_id=v and finding_kind='draft_voucher') then raise exception 'draft not flagged';end if;
 begin perform public.ledger_command(org,gen_random_uuid(),'ledger.close',jsonb_build_object('id',period_id_value,'reason','Cierre no permitido'));raise exception 'draft closure accepted';exception when raise_exception then if sqlerrm<>'period contains draft vouchers' then raise;end if;end;
 perform set_config('request.jwt.claim.sub',reviewer::text,true);
 perform public.ledger_command(org,gen_random_uuid(),'ledger.post',jsonb_build_object('id',v));
 perform set_config('request.jwt.claim.sub',actor::text,true);
 if exists(select 1 from public.ledger_close_findings where organization_id=org and period_id=period_id_value) then raise exception 'unexpected closure finding';end if;
 r:=public.ledger_command(org,req,'ledger.close',jsonb_build_object('id',period_id_value,'reason','Cierre revisado'));
 if public.ledger_command(org,req,'ledger.close',jsonb_build_object('id',period_id_value,'reason','Cierre revisado'))<>r then raise exception 'close replay failed';end if;
 if not exists(select 1 from public.ledger_close_snapshots where period_id=period_id_value and assets=150.25 and liabilities=0 and equity=150.25 and cumulative_result=0 and debit_total=150.25 and credit_total=150.25 and voucher_count=1) then raise exception 'snapshot values incorrect';end if;
 r:=public.ledger_command(org,gen_random_uuid(),'ledger.manual',p||jsonb_build_object('business_date',current_date));v:=(r->>'id')::uuid;
 perform set_config('request.jwt.claim.sub',reviewer::text,true);
 perform public.ledger_command(org,gen_random_uuid(),'ledger.post',jsonb_build_object('id',v));
 if not exists(select 1 from public.ledger_close_snapshots where period_id=period_id_value and assets=150.25 and voucher_count=1) then raise exception 'later posting changed closed snapshot';end if;
 begin update public.ledger_close_snapshots set assets=0 where period_id=period_id_value;raise exception 'direct snapshot update accepted';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000003',true);
 if exists(select 1 from public.ledger_close_snapshots where organization_id=org) then raise exception 'tenant snapshot leak';end if;
end $check$;
reset role;
select 'PASS: populated accounting close snapshot, draft blocker, exact totals, later posting isolation and immutable history' as result;
rollback;