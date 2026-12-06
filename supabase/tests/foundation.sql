-- Execute only in local or authorized test environment. Everything rolls back.
begin;
insert into auth.users(id,email) values ('a0000000-0000-4000-8000-000000000001','agro-test-a@example.invalid'),('a0000000-0000-4000-8000-000000000002','agro-test-b@example.invalid');
insert into public.organizations(id,name) values ('b0000000-0000-4000-8000-000000000001','Prueba A'),('b0000000-0000-4000-8000-000000000002','Prueba B');
insert into public.memberships(organization_id,user_id,role) values ('b0000000-0000-4000-8000-000000000001','a0000000-0000-4000-8000-000000000001','owner'),('b0000000-0000-4000-8000-000000000002','a0000000-0000-4000-8000-000000000002','owner');
insert into public.products(id,organization_id,sku,name,family) values ('c0000000-0000-4000-8000-000000000001','b0000000-0000-4000-8000-000000000001','A','Papa A','Tubérculos'),('c0000000-0000-4000-8000-000000000002','b0000000-0000-4000-8000-000000000002','B','Papa B','Tubérculos');
-- Verify composite FK with privileged fixture setup (the client now uses the catalog RPC).
do $$ begin
 begin
 insert into public.presentations(organization_id,product_id,name,unit) values ('b0000000-0000-4000-8000-000000000001','c0000000-0000-4000-8000-000000000002','Bulto','bag');
 raise exception 'cross tenant FK accepted'; exception when foreign_key_violation then null; end;
end $$;
set local role authenticated;
select set_config('request.jwt.claim.sub','a0000000-0000-4000-8000-000000000001',true);
do $$ declare pres uuid; begin
 if (select count(*) from public.products)<>1 then raise exception 'tenant isolation failed'; end if;
 if (select count(*) from public.organizations)<>1 then raise exception 'org isolation failed'; end if;
 begin
 insert into public.products(organization_id,sku,name,family) values ('b0000000-0000-4000-8000-000000000002','FORBIDDEN','Forbidden','test');
 raise exception 'cross tenant insert accepted'; exception when insufficient_privilege then null; end;
 begin
 insert into public.presentations(organization_id,product_id,name,unit) values ('b0000000-0000-4000-8000-000000000001','c0000000-0000-4000-8000-000000000001','Bulto','bag');
 raise exception 'direct presentation insert accepted'; exception when insufficient_privilege then null; end;
 pres:=(public.catalog_command('b0000000-0000-4000-8000-000000000001',gen_random_uuid(),'presentation.create','{"product_id":"c0000000-0000-4000-8000-000000000001","name":"Bulto","unit":"bag","nominal_kg":"50"}')->>'id')::uuid;
 begin
 insert into public.daily_prices(organization_id,product_id,presentation_id,market,price_date,price_type,amount,created_by) values ('b0000000-0000-4000-8000-000000000001','c0000000-0000-4000-8000-000000000001',pres,'Prueba',current_date,'sale',80000,'a0000000-0000-4000-8000-000000000002');
 raise exception 'direct price insert accepted'; exception when insufficient_privilege then null; end;
 perform public.price_record('b0000000-0000-4000-8000-000000000001',gen_random_uuid(),jsonb_build_object('product_id','c0000000-0000-4000-8000-000000000001','presentation_id',pres,'market','Prueba','price_date',current_date,'price_type','sale','amount','80000','source','Fuente sintética'));
 begin update public.products set active=false;raise exception 'direct product update accepted';exception when insufficient_privilege then null;end;
 begin insert into public.products(organization_id,sku,name,family) values ('b0000000-0000-4000-8000-000000000001','DIRECT','Directo','Test');raise exception 'direct product insert accepted';exception when insufficient_privilege then null;end;
 perform public.product_register('b0000000-0000-4000-8000-000000000001',gen_random_uuid(),'{"sku":"AUDIT-NEW","name":"Producto sintético","family":"Prueba"}');
 if not exists(select 1 from public.daily_prices where created_by=auth.uid()) then raise exception 'price actor failed'; end if;
 begin update public.daily_prices set amount=0; raise exception 'price update accepted'; exception when insufficient_privilege then null; end;
 if not exists(select 1 from public.audit_events where entity='daily_prices' and actor_id=auth.uid()) then raise exception 'audit failed'; end if;
end $$;
reset role;
select 'PASS: RLS, FK, immutable price, actor and audit' as result;
rollback;
