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
declare org uuid:='b1000000-0000-4000-8000-000000000001';actor uuid:=auth.uid();reviewer uuid:='a1000000-0000-4000-8000-000000000004';
 past date:=(date_trunc('month',current_date)-interval '1 month')::date;period_id_value uuid;asset_key uuid;equity_key uuid;r jsonb;v uuid;req uuid:=gen_random_uuid();p jsonb;version1 uuid;version2 uuid;envelope jsonb;first_envelope jsonb;
begin
 r:=public.ledger_command(org,gen_random_uuid(),'ledger.period',jsonb_build_object('month_start',past));period_id_value:=(r->>'id')::uuid;
 r:=public.ledger_command(org,gen_random_uuid(),'ledger.account','{"code":"1501","name":"Activo de prueba","account_class":"asset","normal_side":"debit","is_postable":true}');asset_key:=(r->>'id')::uuid;
 r:=public.ledger_command(org,gen_random_uuid(),'ledger.account','{"code":"3101","name":"Capital de prueba","account_class":"equity","normal_side":"credit","is_postable":true}');equity_key:=(r->>'id')::uuid;
 r:=public.ledger_command(org,gen_random_uuid(),'ledger.manual',jsonb_build_object('business_date',past,'description','Capital de prueba','lines',jsonb_build_array(jsonb_build_object('account_id',asset_key,'debit','150.25'),jsonb_build_object('account_id',equity_key,'credit','150.25'))));v:=(r->>'id')::uuid;
 perform set_config('request.jwt.claim.sub',reviewer::text,true);
 perform public.ledger_command(org,gen_random_uuid(),'ledger.post',jsonb_build_object('id',v));
 perform set_config('request.jwt.claim.sub',actor::text,true);
 perform public.ledger_command(org,gen_random_uuid(),'ledger.close',jsonb_build_object('id',period_id_value,'reason','Cierre revisado'));
 p:=jsonb_build_object('period_id',period_id_value,'note','Clasificación inicial','mappings',jsonb_build_array(jsonb_build_object('account_id',asset_key,'bucket','cash'),jsonb_build_object('account_id',equity_key,'bucket','contributed_capital')));
 begin perform public.fi_classification_command(org,gen_random_uuid(),'fi.classification.create',p||jsonb_build_object('mappings','[]'::jsonb));raise exception 'accepted incomplete mapping';exception when invalid_parameter_value then null;end;
 begin perform public.fi_classification_command(org,gen_random_uuid(),'fi.classification.create',p||jsonb_build_object('mappings',jsonb_build_array(jsonb_build_object('account_id',asset_key,'bucket','trade_payables'))));raise exception 'accepted incorrect account class';exception when invalid_parameter_value then null;end;
 r:=public.fi_classification_command(org,req,'fi.classification.create',p);version1:=(r->>'id')::uuid;
 if r->>'revision'<>'1' or public.fi_classification_command(org,req,'fi.classification.create',p)<>r then raise exception 'revision or idempotency failure';end if;
 begin perform public.fi_classification_command(org,req,'fi.classification.create',p||'{"note":"Different note"}'::jsonb);raise exception 'accepted conflicting replay';exception when unique_violation then null;end;
 begin perform public.fi_classification_command(org,gen_random_uuid(),'fi.classification.review',jsonb_build_object('id',version1,'decision','approved','note','Self approval'));raise exception 'accepted self approval';exception when insufficient_privilege then null;end;
 begin update public.fi_classification_lines set bucket='inventory' where version_id=version1;raise exception 'direct change accepted';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub',reviewer::text,true);
 r:=public.fi_classification_command(org,gen_random_uuid(),'fi.classification.review',jsonb_build_object('id',version1,'decision','approved','note','Reviewed independently'));
 if r->>'status'<>'approved' then raise exception 'approval failed';end if;
 first_envelope:=public.fi_read_approved_baseline(org,period_id_value,version1);
 if first_envelope is null or first_envelope->'classification'->>'id'<>version1::text
 or first_envelope->'snapshot'->>'assets'<>'150.25' or jsonb_array_length(first_envelope->'accounts')<>2
 or exists(select 1 from jsonb_array_elements(first_envelope->'accounts') a where jsonb_typeof(a->'cumulative_debit')<>'string')
 then raise exception 'approved envelope incorrect';end if;
 if not exists(select 1 from public.fi_classification_lines where version_id=version1 and account_id=asset_key and cumulative_debit=150.25 and month_debit=150.25)
 then raise exception 'frozen account amounts missing';end if;
 if not exists(select 1 from public.fi_classification_status where id=version1 and status='approved' and reviewed_by=reviewer) then raise exception 'approved status missing';end if;
 perform set_config('request.jwt.claim.sub',actor::text,true);
 r:=public.fi_classification_command(org,gen_random_uuid(),'fi.classification.create',p||'{"note":"New classification"}'::jsonb);version2:=(r->>'id')::uuid;
 if r->>'revision'<>'2' or version2=version1 then raise exception 'version history overwritten';end if;
 if public.fi_read_approved_baseline(org,period_id_value,version2) is not null then raise exception 'unapproved version returned';end if;
 if public.fi_read_approved_baseline(org,period_id_value) is distinct from first_envelope then raise exception 'draft replaced approved baseline';end if;
 perform set_config('request.jwt.claim.sub',reviewer::text,true);
 perform public.fi_classification_command(org,gen_random_uuid(),'fi.classification.review',jsonb_build_object('id',version2,'decision','approved','note','Second independent review'));
 envelope:=public.fi_read_approved_baseline(org,period_id_value);
 if envelope->'classification'->>'id'<>version2::text then raise exception 'latest approved version not selected';end if;
 if public.fi_read_approved_baseline(org,period_id_value,version1) is distinct from first_envelope then raise exception 'approved history changed';end if;
 perform set_config('request.jwt.claim.sub',actor::text,true);
 perform public.ledger_command(org,gen_random_uuid(),'ledger.period',jsonb_build_object('month_start',date_trunc('month',current_date)::date));
 r:=public.ledger_command(org,gen_random_uuid(),'ledger.manual',jsonb_build_object('business_date',current_date,'description','Posterior al cierre','lines',jsonb_build_array(jsonb_build_object('account_id',asset_key,'debit','12.30'),jsonb_build_object('account_id',equity_key,'credit','12.30'))));v:=(r->>'id')::uuid;
 perform set_config('request.jwt.claim.sub',reviewer::text,true);
 perform public.ledger_command(org,gen_random_uuid(),'ledger.post',jsonb_build_object('id',v));
 if public.fi_read_approved_baseline(org,period_id_value,version1) is distinct from first_envelope then raise exception 'future posting affected approved baseline';end if;
 perform set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000002',true);
 if exists(select 1 from public.fi_classification_status where organization_id=org) then raise exception 'logistics role leak';end if;
 begin perform public.fi_classification_command(org,gen_random_uuid(),'fi.classification.create',p);raise exception 'unauthorized creation accepted';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000003',true);
 if exists(select 1 from public.fi_classification_lines where organization_id=org) then raise exception 'cross-tenant classification leak';end if;
 begin perform public.fi_read_approved_baseline(org,period_id_value,version1);raise exception 'cross tenant baseline accepted';exception when insufficient_privilege then null;end;
 begin perform public.fi_classification_command(org,gen_random_uuid(),'fi.classification.review',jsonb_build_object('id',version2,'decision','approved','note','Cross tenant review'));raise exception 'cross-tenant review accepted';exception when insufficient_privilege then null;end;
end $check$;
reset role;
rollback;
