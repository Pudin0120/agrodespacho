begin;
insert into auth.users(id,email) values ('aa000000-0000-4000-8000-000000000001','import-owner@example.invalid'),('aa000000-0000-4000-8000-000000000002','import-outsider@example.invalid');
insert into public.organizations(id,name) values ('ba000000-0000-4000-8000-000000000001','Import fixture A'),('ba000000-0000-4000-8000-000000000002','Import fixture B');
insert into public.memberships(organization_id,user_id,role) values ('ba000000-0000-4000-8000-000000000001','aa000000-0000-4000-8000-000000000001','owner'),('ba000000-0000-4000-8000-000000000002','aa000000-0000-4000-8000-000000000002','owner');
set local role authenticated;
select set_config('request.jwt.claim.sub','aa000000-0000-4000-8000-000000000001',true);
do $check$
declare org uuid:='ba000000-0000-4000-8000-000000000001';r jsonb;p jsonb;batch_key uuid;req uuid:=gen_random_uuid();k text;rows_value jsonb;v int;
begin
 p:='{"kind":"products","source_name":"invalid.csv","rows":[{"sku":" PAPA-TEST ","name":"Papa","family":"Tubérculo"},{"sku":"papa-test","name":"Duplicado","family":"Tubérculo"},{"sku":"MISSING","name":"Sin familia"}]}';
 r:=public.catalog_import_command(org,gen_random_uuid(),'import.stage',p);
 if r->>'status'<>'invalid' or (r->>'invalid_count')::int<>2 then raise exception 'invalid staging result: %',r;end if;
 if exists(select 1 from public.products where organization_id=org) then raise exception 'validation persisted products';end if;
 batch_key:=(r->>'id')::uuid;
 begin perform public.catalog_import_command(org,gen_random_uuid(),'import.commit',jsonb_build_object('id',batch_key,'revision',1));raise exception 'invalid batch committed';exception when sqlstate '22023' then null;end;
 perform public.catalog_import_command(org,gen_random_uuid(),'import.cancel',jsonb_build_object('id',batch_key,'revision',1));
 for k,rows_value in select * from (values
 ('products','[{"sku":"PAPA-TEST","name":"Papa","family":"Tubérculo"}]'::jsonb),
 ('presentations','[{"sku":"PAPA-TEST","name":"Bulto","unit":"bag","nominal_kg":"50"}]'::jsonb),
 ('parties','[{"display_name":"Conductor ficticio","person_type":"natural","document_type":"CC","document_number":"00001","roles":"driver|supplier","license_category":"C2","license_expires_on":"2030-12-31"}]'::jsonb),
 ('vehicles','[{"plate":"TST123","vehicle_type":"Camión","capacity_kg":"5000","model_year":"2020"}]'::jsonb)
 ) x(kind,data) loop
  p:=jsonb_build_object('kind',k,'source_name',k||'.csv','rows',rows_value);req:=gen_random_uuid();
  r:=public.catalog_import_command(org,req,'import.stage',p);batch_key:=(r->>'id')::uuid;
  if r->>'status'<>'validated' then raise exception 'valid row rejected for %: %',k,r;end if;
  if public.catalog_import_command(org,req,'import.stage',p)<>r then raise exception 'stage replay failed';end if;
  if public.command_receipt(org,req,'import.stage',p)->>'status'<>'confirmed' then raise exception 'digest receipt failed';end if;
  if public.command_receipt(org,req,'import.stage',p||'{"source_name":"changed"}')->>'status'<>'conflict' then raise exception 'receipt mismatch not detected';end if;
  req:=gen_random_uuid();p:=jsonb_build_object('id',batch_key,'revision',1);
  r:=public.catalog_import_command(org,req,'import.commit',p);
  if r->>'status'<>'committed' or public.catalog_import_command(org,req,'import.commit',p)<>r then raise exception 'commit replay failed';end if;
  if (select count(*) from public.catalog_import_rows where organization_id=org and import_id=batch_key and status='committed')<>1 then raise exception 'row result missing';end if;
 end loop;
 if not exists(select 1 from public.parties where organization_id=org and document_number='00001') then raise exception 'leading zeros lost';end if;
 p:='{"kind":"products","source_name":"race.csv","rows":[{"sku":"RACE-A","name":"A","family":"Prueba"},{"sku":"RACE-B","name":"B","family":"Prueba"}]}';
 r:=public.catalog_import_command(org,gen_random_uuid(),'import.stage',p);batch_key:=(r->>'id')::uuid;
 if r->>'status'<>'validated' then raise exception 'race fixture invalid';end if;
 perform public.product_register(org,gen_random_uuid(),'{"sku":"RACE-B","name":"Existing","family":"Prueba"}');
 begin perform public.catalog_import_command(org,gen_random_uuid(),'import.commit',jsonb_build_object('id',batch_key,'revision',1));raise exception 'stale batch committed';exception when sqlstate '22023' then null;end;
 if exists(select 1 from public.products where organization_id=org and sku='RACE-A') then raise exception 'partial commit';end if;
 if not exists(select 1 from public.catalog_imports where organization_id=org and id=batch_key and status='validated') then raise exception 'retry state lost';end if;
 perform set_config('request.jwt.claim.sub','aa000000-0000-4000-8000-000000000002',true);
 if exists(select 1 from public.catalog_imports where organization_id=org) or exists(select 1 from public.catalog_import_rows where organization_id=org) then raise exception 'tenant leak';end if;
 begin perform public.catalog_import_command(org,gen_random_uuid(),'import.cancel',jsonb_build_object('id',batch_key,'revision',1));raise exception 'unauthorized cancel';exception when insufficient_privilege then null;end;
end $check$;
reset role;
select 'PASS: four catalog types, duplicate detection, digest recovery, atomic rollback and tenant isolation' as result;
rollback;